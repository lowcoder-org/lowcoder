import http from "http";
import { AddressInfo } from "net";
import { InvalidBase64Error, ServiceError } from "../../common/error";
import getI18nTranslator from "./i18n";
import run from "./run";

/** What the real SDK sends for an upload, against a local server that accepts every request. */
const BUCKET = "wire-bucket";
const PNG_HEADER = Buffer.from("89504e470d0a1a0a", "hex");

let server: http.Server;
let endpointUrl: string;
let received: { method?: string; url?: string; headers: http.IncomingHttpHeaders; body: Buffer }[];
let listAnswer: string | undefined;

beforeAll(async () => {
  server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => {
      received.push({ method: req.method, url: req.url, headers: req.headers, body: Buffer.concat(chunks) });
      if (listAnswer) {
        res.writeHead(200, { "content-type": "application/xml" });
        res.end(listAnswer);
        return;
      }
      res.writeHead(200, { etag: '"e"' });
      res.end();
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
});

const upload = (data: string) =>
  run(
    { actionName: "uploadData", bucket: BUCKET, fileName: "wire.png", data } as unknown as Parameters<typeof run>[0],
    { accessKey: "e2e-access", secretKey: "e2e-secret", endpointUrl, region: "us-east-1", specVersion: "" },
    getI18nTranslator(["en"])
  );

describe("S3 upload on the wire", () => {
  test("a data URL is sent as its decoded bytes", async () => {
    await upload(`data:image/png;base64,${PNG_HEADER.toString("base64")}`);
    expect(received).toHaveLength(1);
    expect(received[0].method).toBe("PUT");
    // the SDK may frame the body in chunks with a checksum; the file's bytes are in it as they are
    expect(received[0].body.includes(PNG_HEADER)).toBe(true);
    expect(received[0].body.includes("data:image")).toBe(false);
  });

  test("invalid base64 makes no request", async () => {
    await expect(upload("hello world, this is not base64!")).rejects.toBeInstanceOf(InvalidBase64Error);
    expect(received).toEqual([]);
  });
});

/** The headers the SDK adds by default since 3.729 and that S3-compatible servers older than them reject. */
const CHECKSUM_HEADER_PREFIX = "x-amz-checksum-";
const CHECKSUM_REQUEST_HEADERS = ["x-amz-checksum-mode", "x-amz-sdk-checksum-algorithm", "x-amz-trailer"];

describe("S3 requests keep the pre-upgrade shape: no checksum unless the service requires one", () => {
  const dataSource = () => ({ accessKey: "e2e-access", secretKey: "e2e-secret", endpointUrl, region: "us-east-1", specVersion: "" });
  const sentChecksumHeaders = () =>
    Object.keys(received[0].headers).filter((name) => name.startsWith(CHECKSUM_HEADER_PREFIX) || CHECKSUM_REQUEST_HEADERS.includes(name));

  test("an upload carries no checksum header", async () => {
    await run({ actionName: "uploadData", bucket: BUCKET, fileName: "c.txt", data: "QUJD" } as unknown as Parameters<typeof run>[0], dataSource(), getI18nTranslator(["en"]));
    console.log(`[s3 wire] upload ${received[0].method} ${received[0].url} headers=${Object.keys(received[0].headers).join(",")}`);
    expect(received[0].method).toBe("PUT");
    expect(sentChecksumHeaders()).toEqual([]);
  });

  test("a download asks for no checksum", async () => {
    await run({ actionName: "readFile", bucket: BUCKET, fileName: "c.txt", encoding: "text" } as unknown as Parameters<typeof run>[0], dataSource(), getI18nTranslator(["en"])).catch(() => undefined);
    console.log(`[s3 wire] download ${received[0].method} ${received[0].url} headers=${Object.keys(received[0].headers).join(",")}`);
    expect(received[0].method).toBe("GET");
    expect(sentChecksumHeaders()).toEqual([]);
  });
});

describe("S3 actions without a bucket on the wire", () => {
  const dataSource = { accessKey: "e2e-access", secretKey: "e2e-secret", endpointUrl: "", region: "us-east-1", specVersion: "" };
  const actions: Record<string, unknown>[] = [
    { actionName: "readFile", fileName: "x.txt" },
    { actionName: "uploadData", fileName: "x.txt", data: "QUJD" },
    { actionName: "deleteFile", fileName: "x.txt" },
  ];

  test.each(actions)("%j is refused with the bucket message and sends no request", async (action) => {
    const error = await run({ ...action, bucket: "" } as unknown as Parameters<typeof run>[0], { ...dataSource, endpointUrl }, getI18nTranslator(["en"])).catch(
      (e) => e
    );
    expect(error).toBeInstanceOf(ServiceError);
    expect(error.message).toBe("Bucket is required");
    expect(received).toEqual([]);
  });
});

describe("S3 file url on the wire", () => {
  const dataSource = () => ({ accessKey: "e2e-access", secretKey: "e2e-secret", endpointUrl, region: "us-east-1", specVersion: "" });
  const KEYS = ["dir/a b?c#d%e'(*)!.txt", "ünï/日本語.txt", "k.bin"];

  test.each(KEYS)("the url of an upload of %s is the path the SDK sent", async (key) => {
    const result: any = await run(
      { actionName: "uploadData", bucket: BUCKET, fileName: key, data: "QUJD" } as unknown as Parameters<typeof run>[0],
      dataSource(),
      getI18nTranslator(["en"])
    );
    const sentPath = (received[0].url as string).split("?")[0];
    const url = new URL(result.url);
    expect(url.pathname).toBe(sentPath);
    expect(url.search).toBe("");
    expect(url.hash).toBe("");
  });
});

describe("S3 listing with common prefixes on the wire", () => {
  test("the files and the folders of the answer", async () => {
    const xml =
      '<?xml version="1.0" encoding="UTF-8"?><ListBucketResult><Name>b</Name><Prefix></Prefix><Marker></Marker><MaxKeys>10</MaxKeys><Delimiter>/</Delimiter><IsTruncated>false</IsTruncated>' +
      "<Contents><Key>a.txt</Key><Size>1</Size></Contents><CommonPrefixes><Prefix>p/</Prefix></CommonPrefixes><CommonPrefixes><Prefix>q/</Prefix></CommonPrefixes></ListBucketResult>";
    listAnswer = xml;
    const result: any = await run(
      { actionName: "listObjects", bucket: BUCKET, delimiter: "/" } as unknown as Parameters<typeof run>[0],
      { accessKey: "e2e-access", secretKey: "e2e-secret", endpointUrl, region: "us-east-1", specVersion: "" },
      getI18nTranslator(["en"])
    );
    expect(result.map((entry: any) => entry.name)).toEqual(["a.txt", "p/", "q/"]);
    expect(result.slice(1)).toEqual([
      { name: "p/", isFolder: true },
      { name: "q/", isFolder: true },
    ]);
    listAnswer = undefined;
  });
});
