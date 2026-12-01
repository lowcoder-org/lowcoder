import http from "http";
import { AddressInfo } from "net";
import { InvalidBase64Error } from "../../common/error";
import getI18nTranslator from "./i18n";
import run from "./run";

/** What the real SDK sends for an upload, against a local server that accepts every request. */
const BUCKET = "wire-bucket";
const PNG_HEADER = Buffer.from("89504e470d0a1a0a", "hex");

let server: http.Server;
let endpointUrl: string;
let received: { method?: string; url?: string; body: Buffer }[];

beforeAll(async () => {
  server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => {
      received.push({ method: req.method, url: req.url, body: Buffer.concat(chunks) });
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
