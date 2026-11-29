import { AthenaClient } from "@aws-sdk/client-athena";
import { AppConfigClient } from "@aws-sdk/client-appconfig";
import { AppConfigDataClient } from "@aws-sdk/client-appconfigdata";
import { DynamoDBClient, ListTablesCommand } from "@aws-sdk/client-dynamodb";
import { LambdaClient } from "@aws-sdk/client-lambda";
import { ListBucketsCommand, S3Client } from "@aws-sdk/client-s3";
import "./logger";
import { runPluginQuery } from "../services/plugin";
import { AWS_SIGNER_HEADERS, OUTBOUND_HEADERS_MIDDLEWARE, withOutboundHeaders } from "./awsOutbound";
import { runWithOutbound } from "./outbound";

const CONFIG = { region: "eu-west-1", credentials: { accessKeyId: "AKIATEST", secretAccessKey: "secret" }, maxAttempts: 1 };
const STOP = "recorded";

/** A request handler that records the headers of the request and sends nothing. */
function recorder(into: Record<string, string>[]) {
  return {
    handle: async (request: { headers: Record<string, string> }) => {
      into.push({ ...request.headers });
      throw new Error(STOP);
    },
  };
}

async function sentBy(client: any, command: any, user?: Record<string, string>): Promise<void> {
  const send = async () => client.send(command);
  await expect(user ? runWithOutbound({ datasourceHeaders: user, queryHeaders: {} }, send) : send()).rejects.toThrow(STOP);
}

const signedNames = (authorization: string): string[] => /SignedHeaders=([^,]+)/.exec(authorization)![1].split(";");

describe("withOutboundHeaders", () => {
  test.each([
    ["DynamoDB", DynamoDBClient, () => new ListTablesCommand({})],
    ["S3", S3Client, () => new ListBucketsCommand({})],
  ])("%s: the user headers are sent and signed", async (_label, Client: any, command) => {
    const seen: Record<string, string>[] = [];
    const client = withOutboundHeaders(new Client({ ...CONFIG, requestHandler: recorder(seen) }));

    await sentBy(client, command(), { "X-E2E-Datasource": "d", "X-Amz-Meta-E2e": "m" });

    expect(seen[0]["X-E2E-Datasource"]).toBe("d");
    expect(seen[0]["X-Amz-Meta-E2e"]).toBe("m");
    expect(signedNames(seen[0].authorization)).toEqual(expect.arrayContaining(["x-e2e-datasource", "x-amz-meta-e2e"]));
  });

  test("a user header does not replace one of the signer's, of the SDK's or of the transport's", async () => {
    const seen: Record<string, string>[] = [];
    const client = withOutboundHeaders(new DynamoDBClient({ ...CONFIG, requestHandler: recorder(seen) }));
    const user = Object.fromEntries(
      [...AWS_SIGNER_HEADERS.names, "x-amz-target", "host", "content-length"].map((name) => [name, "user"])
    );

    await sentBy(client, new ListTablesCommand({}), user);

    expect(Object.entries(seen[0]).filter(([, value]) => value === "user")).toEqual([]);
  });

  test("outside a plugin call nothing is added", async () => {
    const seen: Record<string, string>[] = [];
    await sentBy(new DynamoDBClient({ ...CONFIG, requestHandler: recorder(seen) }), new ListTablesCommand({}));
    await sentBy(withOutboundHeaders(new DynamoDBClient({ ...CONFIG, requestHandler: recorder(seen) })), new ListTablesCommand({}));
    expect(Object.keys(seen[1]).sort()).toEqual(Object.keys(seen[0]).sort());
  });

  test.each([
    ["without a session token", undefined, ["authorization", "x-amz-content-sha256", "x-amz-date"]],
    ["with a session token", "token", ["authorization", "x-amz-content-sha256", "x-amz-date", "x-amz-security-token"]],
  ])("the reserved names are what the signer adds, %s", async (_label, sessionToken, expected) => {
    const before: Record<string, string>[] = [];
    const after: Record<string, string>[] = [];
    const client = new DynamoDBClient({ ...CONFIG, credentials: { ...CONFIG.credentials, sessionToken }, requestHandler: recorder(after) });
    client.middlewareStack.addRelativeTo(
      (next: any) => async (args: any) => {
        before.push({ ...args.request.headers });
        return next(args);
      },
      { relation: "before", toMiddleware: "httpSigningMiddleware", name: "testRecorder" }
    );

    await sentBy(client, new ListTablesCommand({}));

    const added = Object.keys(after[0]).filter((name) => !(name in before[0])).sort();
    expect(added).toEqual(expected);
    expect(AWS_SIGNER_HEADERS.names).toEqual(expect.arrayContaining(added));
  });
});

describe("every AWS plugin's client adds the user headers", () => {
  const dataSource = { accessKey: "AKIATEST", secretKey: "secret", region: "eu-west-1", endpointUrl: "" };
  afterEach(() => {
    jest.restoreAllMocks();
  });

  test.each([
    ["dynamodb", DynamoDBClient, { actionName: "ListTables", action: { params: "{}" } }],
    ["s3", S3Client, { actionName: "listBuckets", action: {} }],
    ["lambda", LambdaClient, { actionName: "ListFunctions", action: {} }],
    ["athena", AthenaClient, { actionName: "Query", action: { queryString: "select 1" } }],
    ["appconfig", AppConfigClient, { actionName: "ListApplications", action: {} }],
    ["appconfig", AppConfigDataClient, { actionName: "GetLatestConfiguration", action: {} }],
  ])("%s (%p)", async (pluginName, Client: any, dsl) => {
    const stacks: string[][] = [];
    jest.spyOn(Client.prototype, "send").mockImplementation(async function (this: any) {
      stacks.push(this.middlewareStack.identify());
      throw new Error(STOP);
    });
    await runPluginQuery(pluginName, dsl, [], { ...dataSource }, { languages: ["en"] }).catch(() => undefined);

    // identify() leaves out a middleware whose neighbour is missing, so this also shows the signing step exists
    expect(stacks[0]?.some((entry) => entry.startsWith(OUTBOUND_HEADERS_MIDDLEWARE))).toBe(true);
  });
});
