import { generateKeyPairSync } from "crypto";
import nock from "nock";
import { runPluginQuery, validatePluginDataSourceConfig } from "../../services/plugin";

/**
 * BigQuery over the wire: the requests the real SDK sends, intercepted by nock (run.test.ts mocks the SDK instead). Only the network is
 * replaced; every other host is blocked. The service-account key is generated here and signs locally. The OAuth token request goes to
 * the auth library's own fixed host and is not checked: no request interceptor of the SDK reaches it.
 *
 * Needs NODE_OPTIONS=--experimental-vm-modules (the `test` scripts of package.json set it): the SDK's HTTP stack loads node-fetch 3
 * with a dynamic import(), which jest refuses without it.
 */
const API_HOST = "https://bigquery.googleapis.com";
const TOKEN_HOST = "https://oauth2.googleapis.com";
const TOKEN_PATH = "/token";
const ACCESS_TOKEN = "fake-access-token";
const PROJECT = "e2e-project";
const JOB_ID = "e2e-job";
const CTX = { languages: ["en"] } as any;

const privateKey = JSON.stringify({
  type: "service_account",
  project_id: PROJECT,
  private_key: generateKeyPairSync("rsa", { modulusLength: 2048, privateKeyEncoding: { type: "pkcs8", format: "pem" }, publicKeyEncoding: { type: "spki", format: "pem" } }).privateKey,
  client_email: "e2e@e2e-project.iam.gserviceaccount.com",
});
const dataSource = () => ({ privateKey, region: "US", headers: [{ key: "X-E2E-Datasource", value: "from-datasource" }] });

/** nock reports a header as a string or as a list of strings. */
const joined = (headers: Record<string, any>): Record<string, any> =>
  Object.fromEntries(Object.entries(headers).map(([name, value]) => [name, [value].flat().join(",")]));

type Sent = { method: string; path: string; headers: Record<string, any> };
let sent: Sent[];
let tokenRequests: number;

const jobReference = { projectId: PROJECT, jobId: JOB_ID, location: "US" };
const queryAnswer = { jobReference, jobComplete: true, schema: { fields: [{ name: "one", type: "INTEGER" }] }, rows: [{ f: [{ v: "1" }] }], totalRows: "1" };

beforeAll(() => nock.disableNetConnect());

beforeEach(() => {
  sent = [];
  tokenRequests = 0;
  nock(TOKEN_HOST)
    .persist()
    .post(TOKEN_PATH)
    .reply(() => {
      tokenRequests += 1;
      return [200, { access_token: ACCESS_TOKEN, expires_in: 3600, token_type: "Bearer" }];
    });
  const record = (method: string) =>
    function (this: nock.ReplyFnContext, path: string): nock.ReplyFnResult {
      sent.push({ method, path, headers: joined(this.req.headers) });
      if (path.includes("/datasets")) return [200, { datasets: [] }];
      if (method === "post" && path.includes("/jobs")) return [200, { jobReference, status: { state: "DONE" }, configuration: { query: {} } }];
      return [200, queryAnswer];
    };
  const api = nock(API_HOST).persist();
  api.get(/.*/).reply(record("get"));
  api.post(/.*/).reply(record("post"));
});

afterEach(() => nock.cleanAll());
afterAll(() => nock.enableNetConnect());

function expectHeaders(fromQuery: boolean) {
  expect(tokenRequests).toBe(1);
  expect(sent.length).toBeGreaterThan(0);
  for (const request of sent) {
    const label = `${request.method} ${request.path}`;
    expect([label, request.headers["x-e2e-datasource"]]).toEqual([label, "from-datasource"]);
    if (fromQuery) expect([label, request.headers["x-e2e-query"]]).toEqual([label, "from-query"]);
    expect([label, String(request.headers.authorization)]).toEqual([label, `Bearer ${ACCESS_TOKEN}`]);
    expect(String(request.headers["user-agent"])).not.toContain("from-query");
    if (request.method === "post") expect(String(request.headers["content-type"])).toContain("application/json");
  }
}

test("a query sends the headers on the job insert and the result read; a user Content-Type does not replace the JSON one", async () => {
  await runPluginQuery(
    "bigQuery",
    {
      actionName: "Query",
      action: { googleSQL: "SELECT 1 AS one" },
      headers: [
        { key: "X-E2E-Query", value: "from-query" },
        { key: "Authorization", value: "Bearer from-query" },
        { key: "User-Agent", value: "from-query" },
        { key: "Content-Type", value: "application/x-user" },
      ],
    },
    [],
    dataSource(),
    CTX
  );
  expectHeaders(true);
  expect(sent.map((request) => request.method)).toContain("post");
});

test("the connection test sends the data source headers", async () => {
  await validatePluginDataSourceConfig("bigQuery", dataSource(), CTX);
  expectHeaders(false);
});
