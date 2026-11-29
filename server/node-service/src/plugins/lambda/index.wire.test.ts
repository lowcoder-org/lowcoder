import nock from "nock";
import { runPluginQuery, validatePluginDataSourceConfig } from "../../services/plugin";

/**
 * AWS Lambda over the wire: the request the AWS SDK really sends, intercepted by nock (no `send` is faked here, unlike index.test.ts).
 * Only the network is replaced; every other host is blocked. The keys are fake and sign locally.
 */
const REGION = "us-east-1";
const HOST = `https://lambda.${REGION}.amazonaws.com`;
const CTX = { languages: ["en"] } as any;
const CREDENTIALS = { accessKey: "AKIDEXAMPLE", secretKey: "secret", region: REGION };
const DATASOURCE_HEADERS = [{ key: "X-Datasource", value: "from-datasource" }];

type Headers = Record<string, string>;

/** Intercepts one request and answers `body`; returns the headers it carried, filled in when the request arrives. */
function intercept(method: "get" | "post", path: string | RegExp, body: object): Headers {
  const seen: Headers = {};
  nock(HOST)[method](path).query(true).reply(function () {
    Object.assign(seen, this.req.headers);
    return [200, body];
  });
  return seen;
}

/** The header names the SigV4 `authorization` header signs. */
const signedNames = (authorization: string): string[] => /SignedHeaders=([^,]+)/.exec(authorization)?.[1].split(";") ?? [];

beforeAll(() => nock.disableNetConnect());
afterEach(() => nock.cleanAll());
afterAll(() => nock.enableNetConnect());

test("a query sends the data source and query headers, signed, and a user x-amz-content-sha256 does not change the request", async () => {
  const seen = intercept("get", /\/functions\/?/, { Functions: [] });
  await runPluginQuery(
    "lambda",
    { actionName: "ListFunctions", action: { limit: "1" }, headers: [{ key: "X-Query", value: "from-query" }, { key: "x-amz-content-sha256", value: "from-query" }] },
    [],
    { ...CREDENTIALS, headers: DATASOURCE_HEADERS },
    CTX
  );
  expect(seen["x-datasource"]).toBe("from-datasource");
  expect(seen["x-query"]).toBe("from-query");
  expect(signedNames(seen.authorization)).toEqual(expect.arrayContaining(["x-datasource", "x-query"]));
  expect(seen["x-amz-content-sha256"]).not.toBe("from-query");
  expect(nock.isDone()).toBe(true);
});

test("the connection test sends the data source headers", async () => {
  const seen = intercept("get", /\/functions\/?/, { Functions: [] });
  await validatePluginDataSourceConfig("lambda", { ...CREDENTIALS, headers: DATASOURCE_HEADERS }, CTX);
  expect(seen["x-datasource"]).toBe("from-datasource");
  expect(signedNames(seen.authorization)).toContain("x-datasource");
  expect(nock.isDone()).toBe(true);
});
