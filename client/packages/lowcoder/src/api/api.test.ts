import type { AxiosRequestConfig } from "axios";
import { restoreProperty } from "test/teardown.test.helpers";

// `Api` (api/api.ts) sends every request through ONE lazily created axios instance. The module caches that instance, so each
// test loads a fresh copy of the module (isolateModules) with `axios.create` of that copy replaced by a fake instance that
// records the request configs and the interceptors registered on it.

const BASE_URL_OF_SDK = "https://lowcoder.example.org";
const URL_ = "/applications/list";
const QUERY = { page: 2 };
const BODY = { name: "app" };
const SERVER_RESPONSE = { data: { success: true }, status: 200 };

type Loaded = ReturnType<typeof load>;

const SERVER_HOST_OF_BUILD = "https://server.example";
// wire defaults written down here, not read back from the constants
const EXPECTED_TIMEOUT_MS = 20000;
const EXPECTED_HEADERS = { "Content-Type": "application/json" };

function load(sdkBaseUrl = "") {
  // the build's server host: a distinct, non-empty value with trailing slashes (jest's own default is empty)
  restoreProperty(globalThis, "REACT_APP_API_SERVICE_URL", Object.getOwnPropertyDescriptor(globalThis, "REACT_APP_API_SERVICE_URL"));
  Object.defineProperty(globalThis, "REACT_APP_API_SERVICE_URL", { configurable: true, writable: true, value: `${SERVER_HOST_OF_BUILD}///` });
  const instance = {
    request: jest.fn((_config: AxiosRequestConfig) => Promise.resolve(SERVER_RESPONSE)),
    interceptors: { request: { use: jest.fn() }, response: { use: jest.fn() } },
  };
  const loaded: any = { instance };
  jest.isolateModules(() => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const axios = require("axios").default;
    loaded.create = jest.spyOn(axios, "create").mockReturnValue(instance as any);
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    require("constants/sdkConfig").sdkConfig.baseURL = sdkBaseUrl;
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    loaded.constants = require("constants/apiConstants");
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    loaded.utils = require("api/apiUtils");
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    loaded.Api = require("api/api").default;
  });
  return loaded as {
    instance: typeof instance;
    create: jest.SpyInstance;
    constants: typeof import("constants/apiConstants");
    utils: typeof import("api/apiUtils");
    Api: typeof import("api/api").default;
  };
}

const sentConfig = (loaded: Loaded, call = 0) => loaded.instance.request.mock.calls[call][0];

describe("Api: the shared axios instance", () => {
  it("creates no instance before the first request", () => {
    const loaded = load();
    expect(loaded.create).not.toHaveBeenCalled();
  });

  it("creates the instance on the first request from the server host, with timeout, headers and credentials", async () => {
    const loaded = load();
    await loaded.Api.get(URL_);
    const [created] = loaded.create.mock.calls[0] as [AxiosRequestConfig];
    console.log("[api] axios.create config", JSON.stringify(created));
    expect(loaded.create).toHaveBeenCalledTimes(1);
    expect(loaded.constants.SERVER_HOST).toBe(`${SERVER_HOST_OF_BUILD}///`);
    expect(created.baseURL).toBe(`${SERVER_HOST_OF_BUILD}/api/`);
    expect(created.timeout).toBe(EXPECTED_TIMEOUT_MS);
    expect(created.headers).toEqual(EXPECTED_HEADERS);
    expect(created.withCredentials).toBe(true);
  });

  it("prefers the SDK base URL over the server host and trims its trailing slashes", async () => {
    const loaded = load(`${BASE_URL_OF_SDK}///`);
    await loaded.Api.get(URL_);
    expect((loaded.create.mock.calls[0][0] as AxiosRequestConfig).baseURL).toBe(`${BASE_URL_OF_SDK}/api/`);
  });

  it("registers the request interceptor and the success and failure response interceptors, once", async () => {
    const loaded = load();
    await loaded.Api.get(URL_);
    await loaded.Api.post(URL_);
    expect(loaded.instance.interceptors.request.use).toHaveBeenCalledTimes(1);
    expect(loaded.instance.interceptors.request.use).toHaveBeenCalledWith(loaded.utils.apiRequestInterceptor);
    expect(loaded.instance.interceptors.response.use).toHaveBeenCalledTimes(1);
    expect(loaded.instance.interceptors.response.use).toHaveBeenCalledWith(
      loaded.utils.apiSuccessResponseInterceptor,
      loaded.utils.apiFailureResponseInterceptor
    );
  });

  it("reuses the one instance for every verb", async () => {
    const loaded = load();
    await loaded.Api.get(URL_);
    await loaded.Api.post(URL_);
    await loaded.Api.put(URL_);
    await loaded.Api.patch(URL_);
    await loaded.Api.delete(URL_);
    expect(loaded.create).toHaveBeenCalledTimes(1);
    expect(loaded.instance.request).toHaveBeenCalledTimes(5);
  });
});

describe("Api: the request each verb sends", () => {
  it("GET sends the query as params and no body", async () => {
    const loaded = load();
    await loaded.Api.get(URL_, QUERY);
    expect(sentConfig(loaded)).toEqual({ url: URL_, method: "GET", params: QUERY });
  });

  it("POST sends the body as data and the third argument as params", async () => {
    const loaded = load();
    await loaded.Api.post(URL_, BODY, QUERY);
    expect(sentConfig(loaded)).toEqual({ url: URL_, method: "POST", data: BODY, params: QUERY });
  });

  it("PUT sends the body as data and the third argument as params", async () => {
    const loaded = load();
    await loaded.Api.put(URL_, BODY, QUERY);
    expect(sentConfig(loaded)).toEqual({ url: URL_, method: "PUT", data: BODY, params: QUERY });
  });

  it("PATCH sends the body as data and the third argument as params", async () => {
    const loaded = load();
    await loaded.Api.patch(URL_, BODY, QUERY);
    expect(sentConfig(loaded)).toEqual({ url: URL_, method: "PATCH", data: BODY, params: QUERY });
  });

  it("DELETE sends the query as params and no body", async () => {
    const loaded = load();
    await loaded.Api.delete(URL_, QUERY);
    expect(sentConfig(loaded)).toEqual({ url: URL_, method: "DELETE", params: QUERY });
  });

  // Each row passes its own config literal and states the request it expects as a separate literal, so the two cannot drift together.
  type Row = [string, (api: Loaded["Api"]) => unknown, AxiosRequestConfig];
  const OVERRIDE_ROWS: Row[] = [
    [
      "get",
      (api) => api.get("/own-get", { own: 1 }, { url: "/competing-get", method: "OPTIONS", params: { page: 91 }, timeout: 1231, baseURL: "/g/" }),
      { url: "/competing-get", method: "OPTIONS", params: { page: 91 }, timeout: 1231, baseURL: "/g/" },
    ],
    [
      "post",
      (api) => api.post("/own-post", { own: 2 }, { own: 2 }, { url: "/competing-post", method: "HEAD", params: { page: 92 }, data: "competing-post-data", timeout: 1232 }),
      { url: "/competing-post", method: "HEAD", params: { page: 92 }, data: "competing-post-data", timeout: 1232 },
    ],
    [
      "put",
      (api) => api.put("/own-put", { own: 3 }, { own: 3 }, { url: "/competing-put", method: "TRACE", params: { page: 93 }, data: "competing-put-data", timeout: 1233 }),
      { url: "/competing-put", method: "TRACE", params: { page: 93 }, data: "competing-put-data", timeout: 1233 },
    ],
    [
      "patch",
      (api) => api.patch("/own-patch", { own: 4 }, { own: 4 }, { url: "/competing-patch", method: "GET", params: { page: 94 }, data: "competing-patch-data", timeout: 1234 }),
      { url: "/competing-patch", method: "GET", params: { page: 94 }, data: "competing-patch-data", timeout: 1234 },
    ],
    [
      "delete",
      (api) => api.delete("/own-delete", { own: 5 }, { url: "/competing-delete", method: "POST", params: { page: 95 }, timeout: 1235, baseURL: "/d/" }),
      { url: "/competing-delete", method: "POST", params: { page: 95 }, timeout: 1235, baseURL: "/d/" },
    ],
  ];

  it.each(OVERRIDE_ROWS)("%s: a config argument wins over its own URL, method, query and body", async (_verb, call, expected) => {
    const loaded = load();
    await call(loaded.Api);
    expect(loaded.instance.request.mock.calls).toEqual([[expected]]);
  });

  it("returns what the instance resolves with, and passes its rejection on", async () => {
    const loaded = load();
    await expect(loaded.Api.get(URL_)).resolves.toBe(SERVER_RESPONSE);
    const failure = new Error("network down");
    loaded.instance.request.mockRejectedValueOnce(failure);
    await expect(loaded.Api.post(URL_, BODY)).rejects.toBe(failure);
  });
});
