import nock from "nock";
import { runPluginQuery } from "../../services/plugin";

/**
 * AWS Athena over the wire: the request the AWS SDK really sends, intercepted by nock (no `send` is faked here, unlike index.test.ts).
 * Only the network is replaced; every other host is blocked. The keys are fake and sign locally.
 */
const REGION = "us-east-1";
const HOST = `https://athena.${REGION}.amazonaws.com`;
const CTX = { languages: ["en"] } as any;
const CREDENTIALS = { accessKey: "AKIDEXAMPLE", secretKey: "secret", region: REGION, s3Location: "s3://bucket/out" };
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

test("a query sends the data source and query headers, signed, and a user x-amz-target does not change the request", async () => {
  // the SDK (3.1184) addresses Athena as REST-JSON: the operation is chosen by method and path, not by an x-amz-target header
  const seen = intercept("post", "/query-executions", { QueryExecutionId: "q1" });
  // the plugin goes on to poll the execution: the failed state ends the run at once, after the request under test
  nock(HOST).get("/query-executions/q1").reply(200, { QueryExecution: { Status: { State: "FAILED", StateChangeReason: "stop here" } } });
  await expect(
    runPluginQuery(
      "athena",
      { actionName: "Query", action: { queryString: "SELECT 1" }, headers: [{ key: "X-Query", value: "from-query" }, { key: "x-amz-target", value: "from-query" }] },
      [],
      { ...CREDENTIALS, headers: DATASOURCE_HEADERS },
      CTX
    )
  ).rejects.toThrow("stop here");
  expect(seen["x-datasource"]).toBe("from-datasource");
  expect(seen["x-query"]).toBe("from-query");
  expect(signedNames(seen.authorization)).toEqual(expect.arrayContaining(["x-datasource", "x-query"]));
  // the user's x-amz-target is only a signed header: the path matched above is what selects StartQueryExecution
  expect(seen["x-amz-target"]).toBe("from-query");
  expect(nock.isDone()).toBe(true);
});
