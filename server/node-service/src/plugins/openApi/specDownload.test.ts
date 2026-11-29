import http from "http";
import https from "https";
import nock from "nock";
import SwaggerParser from "@apidevtools/swagger-parser";
import "../../common/logger";
import { getDynamicConfigDef } from "../../services/plugin";
import { retrieveSpec } from "./parse";
import { isSameApiHost, SPEC_DOWNLOAD_TIMEOUT_MS, SPEC_MAX_REDIRECTS, specHttpResolver } from "./specDownload";

const API = "https://api.example";
const SPEC = { openapi: "3.0.0", info: { title: "t", version: "1" }, paths: {} };
const HEADERS = { "X-E2E": "ds" };

beforeAll(() => nock.disableNetConnect());
afterEach(() => {
  // a delayed answer that was never taken would keep its timer
  nock.abortPendingRequests();
  nock.cleanAll();
  jest.restoreAllMocks();
});
afterAll(() => nock.enableNetConnect());

describe("isSameApiHost", () => {
  test.each([
    ["identical", "https://api.example/spec", "https://api.example/v1", true],
    ["case and a trailing dot", "https://API.example./spec", "https://api.example", true],
    ["the default port written out", "https://api.example:443/spec", "https://api.example", true],
    ["an IDN and its punycode", "https://bücher.example/s", "https://xn--bcher-kva.example", true],
    ["userinfo", "https://u:p@api.example/s", "https://api.example", true],
    ["another port", "https://api.example:8443/s", "https://api.example", false],
    ["http file of an https API", "http://api.example/s", "https://api.example", false],
    ["https file of an http API", "https://api.example/s", "http://api.example", false],
    ["a subdomain", "https://docs.api.example/s", "https://api.example", false],
    ["the parent domain", "https://example/s", "https://api.example", false],
    ["an address for a name", "https://127.0.0.1/s", "https://localhost", false],
    ["unparsable", "not a url", "https://api.example", false],
    ["no server URL", "https://api.example/s", "", false],
    ["ftp on both sides", "ftp://api.example/s", "ftp://api.example", false],
  ])("%s", (_label, file, api, same) => {
    expect(isSameApiHost(file, api)).toBe(same);
  });
});

describe("specHttpResolver", () => {
  const resolver = specHttpResolver({ apiUrl: API, headers: { ...HEADERS, Authorization: "Bearer ds", "X-Empty": "" } });
  const read = (path = "/spec.json") => resolver.read({ url: `${API}${path}` });

  test("sends the headers, an empty one included, and gives the body", async () => {
    nock(API, { reqheaders: { "x-e2e": "ds", authorization: "Bearer ds", "x-empty": "" } }).get("/spec.json").reply(200, "body");
    await expect(read()).resolves.toEqual(Buffer.from("body"));
  });

  test("an empty answer is an empty buffer", async () => {
    nock(API).get("/spec.json").reply(200);
    await expect(read()).resolves.toEqual(Buffer.alloc(0));
  });

  test.each([
    ["an error status", 401, {}, /answered 401/],
    ["a redirect without a Location", 302, {}, /answered 302/],
    ["a redirect to another host", 302, { location: "https://other.example/spec.json" }, /away from the API's host/],
  ])("%s rejects, and nothing else is requested", async (_label, status, headers, message) => {
    const scope = nock(API).get("/spec.json").reply(status, "", headers);
    await expect(read()).rejects.toThrow(message);
    expect(scope.isDone()).toBe(true);
    expect(nock.activeMocks()).toEqual([]);
  });

  test("follows relative redirects on the API's host, up to its limit", async () => {
    const scope = nock(API)
      .get(/.*/)
      .times(SPEC_MAX_REDIRECTS + 1)
      .reply(302, "", { location: "/again" });
    await expect(read()).rejects.toThrow("too many redirects");
    expect(scope.isDone()).toBe(true);
  });

  test("a connection error rejects", async () => {
    nock(API).get("/spec.json").replyWithError("reset");
    await expect(read()).rejects.toThrow("reset");
  });

  test("a server that does not answer in time rejects", async () => {
    nock(API).get("/spec.json").delayConnection(SPEC_DOWNLOAD_TIMEOUT_MS + 1000).reply(200, "late");
    await expect(read()).rejects.toThrow("timed out");
  }, SPEC_DOWNLOAD_TIMEOUT_MS * 3);

  test("reads nothing outside the API's host", () => {
    const get = jest.spyOn(https, "get");
    const plain = jest.spyOn(http, "get");
    for (const url of ["https://other.example/s", "http://api.example/s", "file:///etc/hosts"]) {
      expect(resolver.canRead({ url })).toBe(false);
    }
    expect(resolver.canRead({ url: `${API}/s` })).toBe(true);
    expect(get).not.toHaveBeenCalled();
    expect(plain).not.toHaveBeenCalled();
  });
});

describe("retrieveSpec", () => {
  const bundleOptions = async (outbound?: { apiUrl?: string; headers: Record<string, string> }) => {
    const bundle = jest.spyOn(SwaggerParser, "bundle").mockResolvedValue(SPEC as any);
    await retrieveSpec(`${API}/spec.json`, outbound);
    return (bundle.mock.calls[0] as any[])[1];
  };

  test.each([
    ["without settings", undefined],
    ["without a server URL", { headers: HEADERS }],
    ["without headers", { apiUrl: API, headers: {} }],
  ])("%s the library downloads as configured before", async (_label, outbound) => {
    expect(await bundleOptions(outbound)).toEqual({ resolve: { file: false } });
  });

  test("with both, the resolver is added under its own name", async () => {
    expect((await bundleOptions({ apiUrl: API, headers: HEADERS })).resolve.apiHost.order).toBe(1);
  });

  test.each([
    ["a redirect without a Location", (scope: nock.Scope) => scope.get("/spec.json").reply(302)],
    ["a connection error", (scope: nock.Scope) => scope.get("/spec.json").replyWithError("reset")],
    ["no answer in time", (scope: nock.Scope) => scope.get("/spec.json").delayConnection(SPEC_DOWNLOAD_TIMEOUT_MS + 1000).reply(200, SPEC)],
    [
      "more redirects than the limit",
      (scope: nock.Scope) => scope.get("/spec.json").reply(302, "", { location: "/loop" }).get("/loop").times(SPEC_MAX_REDIRECTS).reply(302, "", { location: "/loop" }),
    ],
  ])(
    "after %s with the headers, the library downloads the file again without them",
    async (_label, failing) => {
      failing(nock(API, { reqheaders: { "x-e2e": "ds" } }) as any);
      const plain = nock(API, { badheaders: ["x-e2e"] }).get("/spec.json").reply(200, SPEC);

      await expect(retrieveSpec(`${API}/spec.json`, { apiUrl: API, headers: HEADERS })).resolves.toEqual({ spec: SPEC });

      expect(plain.isDone()).toBe(true);
    },
    SPEC_DOWNLOAD_TIMEOUT_MS * 3
  );

  test("a Host header of the data source does not reach the spec's server", async () => {
    let host: unknown;
    nock(API)
      .get("/spec.json")
      .reply(function () {
        host = this.req.headers.host;
        return [200, SPEC];
      });
    await getDynamicConfigDef(
      "openApi",
      "$.dataSourceConfig.extra",
      { url: `${API}/spec.json`, serverURL: API, headers: [{ key: "Host", value: "evil.example" }, { key: "X-E2E", value: "ds" }] },
      { languages: ["en"] }
    );
    expect([host].flat().join(",")).toBe("api.example");
  });

  test("a download refused with the headers ends with the library's own result", async () => {
    nock(API, { reqheaders: { "x-e2e": "ds" } }).get("/spec.json").reply(401, "no");
    const plain = nock(API, { badheaders: ["x-e2e"] }).get("/spec.json").reply(200, SPEC);
    await expect(retrieveSpec(`${API}/spec.json`, { apiUrl: API, headers: HEADERS })).resolves.toEqual({ spec: SPEC });
    expect(plain.isDone()).toBe(true);
  });
});
