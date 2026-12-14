import { runPluginQuery } from "../../services/plugin";

/**
 * aliyunOss with the REAL ali-oss client, which builds the request headers itself (run.test.ts fakes the whole client): only its HTTP
 * client is replaced by a recording stub, through ali-oss's own `urllib` option, and STS by a fixed temporary credential. Nothing
 * leaves the process.
 */
type Request = { url: string; headers: Record<string, string> };
const mockRequests: Request[] = [];
const LIST_XML = "<?xml version=\"1.0\" encoding=\"UTF-8\"?><ListBucketResult><Name>oss-bucket</Name><KeyCount>0</KeyCount><IsTruncated>false</IsTruncated></ListBucketResult>";
const mockStubUrllib = {
  request: async (url: string, params: { headers: Record<string, string>; stream?: NodeJS.ReadableStream }) => {
    mockRequests.push({ url, headers: { ...params.headers } });
    params.stream?.resume();
    const data = Buffer.from(url.includes("list-type") ? mockListXml() : "");
    return { status: 200, headers: {}, data, res: { status: 200, statusCode: 200, headers: {} } };
  },
};
function mockListXml() {
  return LIST_XML;
}

jest.mock("ali-oss", () => {
  const Real = jest.requireActual("ali-oss");
  function RecordingOSS(this: unknown, options: object) {
    return new Real({ ...options, urllib: mockStubUrllib });
  }
  class FakeSTS {
    async assumeRole() {
      return { credentials: { AccessKeyId: "sts-ak", AccessKeySecret: "sts-secret", SecurityToken: "sts-token", Expiration: new Date(Date.now() + 3600_000).toISOString() } };
    }
  }
  return Object.assign(RecordingOSS, { STS: FakeSTS });
});

const BUCKET = "oss-bucket";
const CTX = { languages: ["en"] } as any;
const userHeaders = [
  { key: "x-oss-meta-e2e", value: "query" },
  { key: "X-Query", value: "from-query" },
  { key: "User-Agent", value: "from-query" },
  { key: "x-oss-security-token", value: "from-query" },
];
const dataSource = () => ({
  accessKeyId: "LTAI-wire",
  accessKeySecret: "secret-wire",
  arn: "acs:ram::123456:role/lowcoder",
  endpointUrl: "",
  region: "oss-cn-hangzhou",
  headers: [{ key: "X-Datasource", value: "from-datasource" }],
});

/** ali-oss mixes the case of header names (its own and the caller's), so the recorded names are compared lower-cased. */
const lowered = (headers: Record<string, string>) => Object.fromEntries(Object.entries(headers).map(([name, value]) => [name.toLowerCase(), value]));

beforeEach(() => {
  mockRequests.length = 0;
});

test.each([
  ["listObjects", { bucket: BUCKET, prefix: "", delimiter: "", limit: "10" }],
  ["uploadData", { bucket: BUCKET, fileName: "file.txt", data: "aGVsbG8=" }],
])("%s sends the user's headers, and ali-oss keeps its own User-Agent and security token", async (actionName, action) => {
  await runPluginQuery("oss", { actionName, action, headers: userHeaders }, [], dataSource(), CTX);
  expect(mockRequests).toHaveLength(1);
  const sent = lowered(mockRequests[0].headers);
  expect(sent["x-datasource"]).toBe("from-datasource");
  expect(sent["x-query"]).toBe("from-query");
  expect(sent["x-oss-meta-e2e"]).toBe("query");
  expect(sent["user-agent"]).toContain("aliyun-sdk-");
  expect(sent["x-oss-security-token"]).toBe("sts-token");
});
