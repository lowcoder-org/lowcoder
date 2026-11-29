import { googleOutboundInterceptor } from "./googleOutbound";
import { runWithOutbound } from "./outbound";

const USER = {
  Authorization: "u", "USER-AGENT": "u", "x-goog-api-client": "u", "x-goog-user-project": "u", "Content-Type": "u",
  "Content-Range": "u", "X-Upload-Content-Type": "u", "X-Upload-Content-Length": "u", "x-goog-meta-e2e": "u", Host: "u",
};
const URI = "https://storage.googleapis.com/x";

/** The user header names the interceptor adds to these request options, sorted and in lower case. */
async function added(reqOpts: Record<string, unknown>, quotaProject = false): Promise<string[]> {
  const interceptor = googleOutboundInterceptor({ quotaProject });
  const result = await runWithOutbound({ datasourceHeaders: USER, queryHeaders: {} }, async () => interceptor.request(reqOpts));
  const own = Object.keys((reqOpts.headers as object) ?? {});
  return Object.keys(result.headers).filter((name) => !own.includes(name)).map((name) => name.toLowerCase()).sort();
}

const PLAIN = ["content-range", "content-type", "x-goog-meta-e2e", "x-goog-user-project", "x-upload-content-length", "x-upload-content-type"];
const without = (...names: string[]) => PLAIN.filter((name) => !names.includes(name));

describe("googleOutboundInterceptor", () => {
  test("the SDK's own names are never added, whatever their case; a request without a body takes the rest", async () => {
    expect(await added({ uri: URI })).toEqual(PLAIN);
  });

  test("the quota project header is the SDK's only when the key names a quota project", async () => {
    expect(await added({ uri: URI }, true)).toEqual(without("x-goog-user-project"));
  });

  test.each([
    ["a JSON body", { json: { a: 1 } }],
    ["a two-part multipart body", { multipart: [{}, {}] }],
  ])("%s gives the content type itself", async (_label, body) => {
    expect(await added({ uri: URI, ...body })).toEqual(without("content-type"));
  });

  test.each([
    ["json: true", { json: true }],
    ["a one-part multipart", { multipart: [{}] }],
    ["a three-part multipart", { multipart: [{}, {}, {}] }],
  ])("%s gives none", async (_label, body) => {
    expect(await added({ uri: URI, ...body })).toEqual(PLAIN);
  });

  test("the resumable upload's one call, with nothing, reserves what its requests set", async () => {
    expect(await added({})).toEqual(without("content-range", "content-type", "x-upload-content-type"));
  });

  test("the request's own header keeps its value", async () => {
    const interceptor = googleOutboundInterceptor({ quotaProject: false });
    const result = await runWithOutbound({ datasourceHeaders: { "X-A": "user", "X-B": "b" }, queryHeaders: {} }, async () =>
      interceptor.request({ uri: URI, headers: { "x-a": "own" } })
    );
    expect(result.headers).toEqual({ "x-a": "own", "X-B": "b" });
  });

  test("outside a plugin call the options are returned as given", () => {
    const reqOpts = { uri: URI };
    expect(googleOutboundInterceptor({ quotaProject: false }).request(reqOpts)).toBe(reqOpts);
  });
});
