import { createHash, generateKeyPairSync } from "crypto";
import { CRC32C } from "@google-cloud/storage";
import nock from "nock";
import { runPluginQuery, validatePluginDataSourceConfig } from "../../services/plugin";

/**
 * Google Cloud Storage over the wire: the requests the real SDK sends, intercepted by nock (run.test.ts mocks the SDK instead). Only the
 * network is replaced; every other host is blocked. The service-account key is generated here and signs locally. The OAuth token request
 * goes to the auth library's own fixed host and is not checked: no request interceptor of the SDK reaches it.
 */
const API_HOST = "https://storage.googleapis.com";
const TOKEN_HOST = "https://www.googleapis.com";
const TOKEN_PATH = "/oauth2/v4/token";
const ACCESS_TOKEN = "fake-access-token";
const BUCKET = "e2e-bucket";
const FILE = "file.txt";
const CONTENT = "hello";
const CTX = { languages: ["en"] } as any;

const privateKey = JSON.stringify({
  type: "service_account",
  project_id: "e2e-project",
  private_key: generateKeyPairSync("rsa", { modulusLength: 2048, privateKeyEncoding: { type: "pkcs8", format: "pem" }, publicKeyEncoding: { type: "spki", format: "pem" } }).privateKey,
  client_email: "e2e@e2e-project.iam.gserviceaccount.com",
});
const dataSource = () => ({
  privateKey,
  headers: [
    { key: "X-E2E-Datasource", value: "from-datasource" },
    { key: "x-goog-meta-e2e", value: "datasource" },
  ],
});
const queryHeaders = [
  { key: "X-E2E-Query", value: "from-query" },
  { key: "Authorization", value: "Bearer from-query" },
  { key: "User-Agent", value: "from-query" },
  { key: "Content-Type", value: "application/x-user" },
];

/** nock reports a header as a string or as a list of strings. */
const joined = (headers: Record<string, any>): Record<string, any> =>
  Object.fromEntries(Object.entries(headers).map(([name, value]) => [name, [value].flat().join(",")]));

type Sent = { method: string; path: string; headers: Record<string, any> };
let sent: Sent[];
let tokenRequests: number;

const objectMetadata = {
  name: FILE,
  bucket: BUCKET,
  size: String(CONTENT.length),
  contentType: "text/plain",
  generation: "1",
  md5Hash: createHash("md5").update(CONTENT).digest("base64"),
  crc32c: "",
};

beforeAll(async () => {
  const crc = new CRC32C();
  crc.update(Buffer.from(CONTENT));
  objectMetadata.crc32c = crc.toString();
  nock.disableNetConnect();
});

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
      if (method === "post" && path.startsWith("/upload/")) return [200, "", { location: `${API_HOST}/upload/session` }];
      if (method === "delete") return [204, ""];
      if (path.includes("alt=media")) return [200, CONTENT, { "x-goog-hash": `crc32c=${objectMetadata.crc32c},md5=${objectMetadata.md5Hash}` }];
      if (method === "put" || path.includes(`/o/${FILE}`)) return [200, objectMetadata];
      return [200, { items: [] }];
    };
  const api = nock(API_HOST).persist();
  api.get(/.*/).reply(record("get"));
  api.post(/.*/).reply(record("post"));
  api.put(/.*/).reply(record("put"));
  api.delete(/.*/).reply(record("delete"));
});

afterEach(() => nock.cleanAll());
afterAll(() => nock.enableNetConnect());

/** Every API request carries both lists and keeps the SDK's own authorization and user agent. */
function expectHeaders(fromQuery: boolean) {
  expect(tokenRequests).toBe(1);
  expect(sent.length).toBeGreaterThan(0);
  for (const request of sent) {
    const label = `${request.method} ${request.path}`;
    expect([label, request.headers["x-e2e-datasource"]]).toEqual([label, "from-datasource"]);
    expect([label, request.headers["x-goog-meta-e2e"]]).toEqual([label, "datasource"]);
    if (fromQuery) expect([label, request.headers["x-e2e-query"]]).toEqual([label, "from-query"]);
    expect([label, String(request.headers.authorization)]).toEqual([label, `Bearer ${ACCESS_TOKEN}`]);
    expect(String(request.headers["user-agent"])).not.toContain("from-query");
  }
}

const query = (actionName: string, action: Record<string, unknown>) =>
  runPluginQuery("googleCloudStorage", { actionName, action, headers: queryHeaders }, [], dataSource(), CTX);

test("listBuckets sends the headers, a user Content-Type included (the GET has none of its own)", async () => {
  await query("listBuckets", {});
  expectHeaders(true);
  expect(sent[0].headers["content-type"]).toBe("application/x-user");
});

test.each([
  ["listObjects", { bucket: BUCKET }],
  ["readFile", { bucket: BUCKET, fileName: FILE }],
  ["deleteFile", { bucket: BUCKET, fileName: FILE }],
])("%s sends the headers", async (actionName, action) => {
  await query(actionName, action);
  expectHeaders(true);
});

test("uploadData sends the headers on the initiation and on the data request, without the user's Content-Type", async () => {
  await query("uploadData", { bucket: BUCKET, fileName: FILE, data: CONTENT, encoding: "utf8", contentType: "text/plain" });
  expectHeaders(true);
  expect(sent.map((request) => request.method)).toEqual(["post", "put"]);
  for (const request of sent) expect(String(request.headers["content-type"])).not.toBe("application/x-user");
});

test("the connection test sends the data source headers", async () => {
  await validatePluginDataSourceConfig("googleCloudStorage", dataSource(), CTX);
  expectHeaders(false);
});
