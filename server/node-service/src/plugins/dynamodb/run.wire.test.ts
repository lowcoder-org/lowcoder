import http from "http";
import { AddressInfo } from "net";
import { InvalidTypedValueError } from "../../common/error";
import { ActionDataType } from "./queryConfig";
import { runDynamoDbQuery } from "./run";

/** What the real SDK puts on the wire and reads from it, against a local server that speaks DynamoDB's JSON protocol. */
const HELLO_BASE64 = "aGVsbG8=";
const TARGET_PREFIX = "DynamoDB_20120810.";

let server: http.Server;
let endpointUrl: string;
let received: { target: string; body: any }[];
let answer: unknown;

beforeAll(async () => {
  server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => {
      received.push({ target: String(req.headers["x-amz-target"]), body: JSON.parse(Buffer.concat(chunks).toString()) });
      res.writeHead(200, { "content-type": "application/x-amz-json-1.0" });
      res.end(JSON.stringify(answer));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  endpointUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});
beforeEach(() => {
  received = [];
  answer = {};
});

const query = (actionName: string, params: unknown) =>
  runDynamoDbQuery({ actionName, tableName: "t", params } as unknown as ActionDataType, {
    accessKey: "e2e-access",
    secretKey: "e2e-secret",
    endpointUrl,
    region: "us-east-2",
    specVersion: "",
  });

describe("DynamoDB on the wire", () => {
  test("arrays go as lists, typed values as their type, a typed binary encoded once", async () => {
    await query("PutItem", {
      Item: {
        id: "1",
        names: ["zeta", "alpha", "mid"],
        none: [],
        set: { SS: ["a"] },
        blob: { B: HELLO_BASE64 },
        url: { B: `data:text/plain;base64,${HELLO_BASE64}` },
      },
    });
    expect(received[0].target).toBe(`${TARGET_PREFIX}PutItem`);
    expect(received[0].body.Item).toEqual({
      id: { S: "1" },
      names: { L: [{ S: "zeta" }, { S: "alpha" }, { S: "mid" }] },
      none: { L: [] },
      set: { SS: ["a"] },
      blob: { B: HELLO_BASE64 },
      url: { B: HELLO_BASE64 },
    });
  });

  test("a typed binary in ExpressionAttributeValues is encoded once", async () => {
    await query("UpdateItem", {
      Key: { id: "1" },
      UpdateExpression: "set b = :b",
      ExpressionAttributeValues: { ":b": { B: HELLO_BASE64 } },
    });
    expect(received[0].body.ExpressionAttributeValues).toEqual({ ":b": { B: HELLO_BASE64 } });
  });

  test("a plain and a typed ExclusiveStartKey send the same body", async () => {
    await query("Scan", { ExclusiveStartKey: { id: 1 } });
    await query("Scan", { ExclusiveStartKey: { id: { N: "1" } } });
    expect(received).toHaveLength(2);
    expect(received[0].body.ExclusiveStartKey).toEqual({ id: { N: "1" } });
    expect(received[1].body.ExclusiveStartKey).toEqual(received[0].body.ExclusiveStartKey);
  });

  test("a typed binary start key is encoded once", async () => {
    await query("Scan", { ExclusiveStartKey: { id: { B: HELLO_BASE64 } } });
    expect(received[0].body.ExclusiveStartKey).toEqual({ id: { B: HELLO_BASE64 } });
  });

  test("an answer is read exactly: large numbers as text, binaries as base64, typed keys too", async () => {
    answer = {
      Items: [{ n: { N: "12345678901234567890" }, b: { B: HELLO_BASE64 }, bs: { BS: [HELLO_BASE64] }, m: { M: { l: { L: [{ N: "1" }] } } } }],
      LastEvaluatedKey: { id: { B: HELLO_BASE64 } },
      Count: 1,
    };
    const result = await query("Scan", {});
    expect(JSON.parse(JSON.stringify(result))).toEqual({
      Items: [{ n: "12345678901234567890", b: HELLO_BASE64, bs: [HELLO_BASE64], m: { l: [1] } }],
      LastEvaluatedKey: { id: { B: HELLO_BASE64 } },
      Count: 1,
    });
  });

  test("an invalid typed value sends nothing", async () => {
    await expect(query("PutItem", { Item: { b: { B: "not base64!" } } })).rejects.toBeInstanceOf(InvalidTypedValueError);
    expect(received).toEqual([]);
  });
});
