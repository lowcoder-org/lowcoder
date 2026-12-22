import axios from "axios";
import Api from "api/api";
import { API_STATUS_CODES } from "constants/apiConstants";
import {
  axiosError,
  failure,
  HttpMethod,
  rejection,
  stubApi,
  stubAxios,
} from "test/httpBoundary.test.helpers";
import { runTeardown } from "test/teardown.test.helpers";

const URL_OK = "/applications/list";
const URL_OTHER = "/applications/other";
const URL_DIRECT = "/api/plugins/enterprise/environments";
const URL_EXECUTE = "/query/execute";
const BODY = { name: "app" };
const PARAMS = { environmentId: "env-1" };
const ANSWER = { success: true, data: [1, 2] };
const SERVER_MESSAGE = "boom";
const BEARER = { Authorization: "Bearer key" };
const SHORT_TIMEOUT_MS = 1500;
/** A plain HTTP 500: the failure interceptor resolves it with the response. */
const INTERNAL_SERVER_ERROR_STATUS = 500;
const BAD_GATEWAY_STATUS = API_STATUS_CODES.SERVER_ERROR; // 502: the interceptor rejects it
const ALL_VERBS: HttpMethod[] = ["get", "head", "options", "post", "put", "patch", "delete"];

/** A unit under test that swallows every failure of its request, like many callers in the app do. */
async function loadSwallowingErrors(url: string) {
  try {
    return (await Api.get(url)).data;
  } catch {
    return "fallback";
  }
}

describe("stubApi", () => {
  it("answers by method and URL with the routed value and records the whole request", async () => {
    const api = stubApi({ post: { [URL_OK]: ANSWER } });
    const response = await Api.post(URL_OK, BODY, PARAMS, { timeout: SHORT_TIMEOUT_MS });
    expect(response.data).toEqual(ANSWER);
    const [call] = api.callsTo("post", URL_OK);
    expect(call).toMatchObject({ method: "post", url: URL_OK, body: BODY, params: PARAMS });
    expect(call.config?.timeout).toBe(SHORT_TIMEOUT_MS);
    expect(api.unexpected()).toEqual([]);
  });

  it("covers the five verbs of Api, GET and DELETE taking the query as their second argument", async () => {
    const verbs = ["get", "delete", "post", "put", "patch"] as const;
    const api = stubApi(Object.fromEntries(verbs.map((verb) => [verb, { [URL_OK]: verb }])));
    const answers = [
      (await Api.get(URL_OK, PARAMS)).data,
      (await Api.delete(URL_OK, PARAMS)).data,
      (await Api.post(URL_OK, BODY)).data,
      (await Api.put(URL_OK, BODY)).data,
      (await Api.patch(URL_OK, BODY)).data,
    ];
    expect(answers).toEqual(["get", "delete", "post", "put", "patch"]);
    expect(api.callsTo("get", URL_OK)[0].params).toEqual(PARAMS);
    expect(api.callsTo("delete", URL_OK)[0].params).toEqual(PARAMS);
    expect(api.callsTo("patch", URL_OK)[0].body).toEqual(BODY);
  });

  it("routes and records the FINAL request: a config that carries its own url, method or data overrides the arguments", async () => {
    const api = stubApi({ delete: { [URL_OTHER]: "overridden" } });
    const response = await Api.get(URL_OK, PARAMS, { url: URL_OTHER, method: "DELETE", data: BODY });
    expect(response.data).toBe("overridden");
    expect(api.calls().map((call) => `${call.method} ${call.url}`)).toEqual([`delete ${URL_OTHER}`]);
    expect(api.calls()[0].body).toEqual(BODY);
  });

  it("lets a function answer from the recorded request", async () => {
    stubApi({ post: { [URL_OK]: (request) => ({ echoed: request.body }) } });
    expect((await Api.post(URL_OK, BODY)).data).toEqual({ echoed: BODY });
  });

  it("records routed and unrouted calls in order, and callsTo filters by verb AND URL", async () => {
    const api = stubApi({ get: { [URL_OK]: ANSWER, [URL_OTHER]: ANSWER } });
    await Api.get(URL_OK);
    await Api.get(URL_OTHER);
    await Api.post(URL_OK, BODY).catch(() => undefined);
    expect(api.calls().map((call) => `${call.method} ${call.url}`)).toEqual([
      `get ${URL_OK}`,
      `get ${URL_OTHER}`,
      `post ${URL_OK}`,
    ]);
    expect(api.callsTo("get", URL_OK)).toHaveLength(1);
    expect(api.callsTo("post", URL_OK)).toHaveLength(1);
    expect(api.callsTo("put", URL_OK)).toHaveLength(0);
    expect(() => runTeardown()).toThrow(`POST ${URL_OK}`);
  });

  it("rejects an unknown URL with the method and URL, and records it as unexpected", async () => {
    const api = stubApi({ get: { [URL_OK]: ANSWER } });
    await expect(Api.get(URL_OTHER)).rejects.toThrow(`GET ${URL_OTHER}`);
    expect(api.unexpected().map((call) => call.url)).toEqual([URL_OTHER]);
    expect(() => runTeardown()).toThrow(`GET ${URL_OTHER}`);
  });

  it("rejects an omitted verb (PATCH would reach the real axios instance otherwise) and fails the test at teardown", async () => {
    const api = stubApi({ get: { [URL_OK]: ANSWER } });
    await expect(Api.patch(URL_OK, BODY)).rejects.toThrow(`PATCH ${URL_OK}`);
    expect(api.unexpected()).toHaveLength(1);
    expect(() => runTeardown()).toThrow(`PATCH ${URL_OK}`);
  });

  it("fails the test at teardown even when the unit under test catches the rejection", async () => {
    stubApi({ get: { [URL_OK]: ANSWER } });
    expect(await loadSwallowingErrors(URL_OTHER)).toBe("fallback");
    expect(() => runTeardown()).toThrow(`GET ${URL_OTHER}`);
  });

  it("assertNoUnexpectedCalls() throws at once, without running the teardown", async () => {
    const api = stubApi({ get: { [URL_OK]: ANSWER } });
    expect(() => api.assertNoUnexpectedCalls()).not.toThrow();
    await loadSwallowingErrors(URL_OTHER);
    expect(() => api.assertNoUnexpectedCalls()).toThrow(`GET ${URL_OTHER}`);
    expect(jest.isMockFunction(Api.get)).toBe(true);
    expect(() => runTeardown()).toThrow(`GET ${URL_OTHER}`);
    expect(jest.isMockFunction(Api.get)).toBe(false);
  });

  it("passes the teardown when every call was routed", async () => {
    stubApi({ get: { [URL_OK]: ANSWER } });
    expect(await loadSwallowingErrors(URL_OK)).toEqual(ANSWER);
    expect(() => runTeardown()).not.toThrow();
  });

  it("refuses to replace a verb the test already mocked, and leaves every other verb untouched", () => {
    const own = jest.spyOn(Api, "patch").mockImplementation(() => Promise.resolve({ data: "own" } as any));
    expect(() => stubApi({})).toThrow(/Api\.patch is already a jest mock/);
    expect(jest.isMockFunction(Api.get)).toBe(false);
    expect(jest.isMockFunction(Api.post)).toBe(false);
    own.mockRestore();
  });

  it("accepts undefined as a routed answer: a successful response without data", async () => {
    stubApi({ get: { [URL_OK]: undefined } });
    const response = await Api.get(URL_OK);
    expect(response.status).toBe(200);
    expect(response.data).toBeUndefined();
  });

  it("does not change the failure fixture it was given, so one fixture can serve several routes", async () => {
    const shared = failure(axiosError(INTERNAL_SERVER_ERROR_STATUS, { success: false }));
    stubApi({ post: { [URL_OK]: shared, [URL_EXECUTE]: shared } });
    const ordinary = await Api.post(URL_OK);
    const executed = await Api.post(URL_EXECUTE);
    expect(ordinary.data.runTime).toBeUndefined();
    expect(typeof executed.data.runTime).toBe("number");
  });

  it("rejection() hands over the reason as given, even when it is frozen", async () => {
    const error = Object.freeze(Object.assign(new Error("frozen"), { config: Object.freeze({ url: "/stubbed" }) }));
    stubApi({ get: { [URL_OK]: rejection(error) } });
    await expect(Api.get(URL_OK)).rejects.toBe(error);
  });

  it("failure() gives what the caller gets after the real interceptor: HTTP 500 with a body resolves with the response", async () => {
    stubApi({ get: { [URL_OK]: failure(axiosError(INTERNAL_SERVER_ERROR_STATUS, { success: false, message: SERVER_MESSAGE })) } });
    const response = await Api.get(URL_OK);
    console.log(`[httpBoundary] failure(500) resolved with status=${response.status} data=${JSON.stringify(response.data)}`);
    expect(response.status).toBe(INTERNAL_SERVER_ERROR_STATUS);
    expect(response.data.message).toBe(SERVER_MESSAGE);
  });

  it("failure() of an HTTP 502 rejects with the server error code, as the real interceptor does", async () => {
    stubApi({ get: { [URL_OK]: failure(axiosError(BAD_GATEWAY_STATUS, { success: false })) } });
    const rejected = await Api.get(URL_OK).then(
      () => null,
      (reason) => reason
    );
    console.log(`[httpBoundary] failure(502) rejected with code=${rejected?.code}`);
    expect(rejected?.code).toBe("SERVER_ERROR");
  });

  it("failure() carries the URL of the request, so the interceptor's query/execute branch adds the run time", async () => {
    stubApi({
      post: { [URL_EXECUTE]: failure(axiosError(INTERNAL_SERVER_ERROR_STATUS, { success: false })), [URL_OK]: failure(axiosError(INTERNAL_SERVER_ERROR_STATUS, { success: false })) },
    });
    const executed = await Api.post(URL_EXECUTE);
    const other = await Api.post(URL_OK);
    console.log(`[httpBoundary] runTime on ${URL_EXECUTE}: ${executed.data.runTime}; on ${URL_OK}: ${other.data.runTime}`);
    expect(typeof executed.data.runTime).toBe("number");
    expect(other.data.runTime).toBeUndefined();
  });

  it("rejection() rejects with the reason exactly, which the real interceptor would not do for a 500", async () => {
    const error = axiosError(INTERNAL_SERVER_ERROR_STATUS, { success: false, message: SERVER_MESSAGE });
    stubApi({ get: { [URL_OK]: rejection(error) } });
    await expect(Api.get(URL_OK)).rejects.toBe(error);
  });

  it("restores the verbs for the next test", () => {
    expect(jest.isMockFunction(Api.get)).toBe(false);
    expect(jest.isMockFunction(Api.patch)).toBe(false);
  });
});

describe("stubAxios", () => {
  it("answers a direct axios call and records its params, headers, timeout and body", async () => {
    const http = stubAxios({ put: { [URL_DIRECT]: ANSWER } });
    const response = await axios.put(URL_DIRECT, BODY, { params: PARAMS, headers: BEARER, timeout: SHORT_TIMEOUT_MS });
    expect(response.data).toEqual(ANSWER);
    const [call] = http.callsTo("put", URL_DIRECT);
    expect(JSON.parse(call.body as string)).toEqual(BODY);
    expect(call.params).toEqual(PARAMS);
    expect(call.config?.headers).toMatchObject(BEARER);
    expect(call.config?.timeout).toBe(SHORT_TIMEOUT_MS);
  });

  it("routes every verb, head and options included, and the request() form with its body, params and config", async () => {
    const routes = Object.fromEntries(ALL_VERBS.map((verb) => [verb, { [URL_OK]: verb }]));
    const http = stubAxios(routes);
    const answers = [
      (await axios.get(URL_OK)).data,
      (await axios.head(URL_OK)).data,
      (await axios.options(URL_OK)).data,
      (await axios.post(URL_OK, BODY)).data,
      (await axios.put(URL_OK, BODY)).data,
      (await axios.patch(URL_OK, BODY)).data,
      (await axios.delete(URL_OK)).data,
    ];
    expect(answers).toEqual(ALL_VERBS);
    const viaRequest = await axios.request({ url: URL_OK, method: "POST", data: BODY, params: PARAMS, timeout: SHORT_TIMEOUT_MS });
    expect(viaRequest.data).toBe("post");
    const last = http.calls()[http.calls().length - 1];
    expect(last).toMatchObject({ method: "post", url: URL_OK, params: PARAMS });
    expect(JSON.parse(last.body as string)).toEqual(BODY);
    expect(last.config?.timeout).toBe(SHORT_TIMEOUT_MS);
  });

  it("records the body of a DELETE that carries data", async () => {
    const http = stubAxios({ delete: { [URL_OK]: ANSWER } });
    await axios.delete(URL_OK, { data: BODY });
    expect(JSON.parse(http.calls()[0].body as string)).toEqual(BODY);
  });

  it("rejects an unrouted head or options call instead of reaching the network, and fails the test at teardown", async () => {
    const http = stubAxios({ get: { [URL_OK]: ANSWER } });
    await expect(axios.head(URL_OTHER)).rejects.toThrow(`HEAD ${URL_OTHER}`);
    expect(http.unexpected()).toHaveLength(1);
    expect(() => runTeardown()).toThrow(`HEAD ${URL_OTHER}`);
  });

  it("rejects a wrong URL that the caller turns into an ordinary result, and fails the test at teardown", async () => {
    stubAxios({ get: { [URL_OK]: ANSWER } });
    // like checkEnvironmentLicense: any failure becomes a plain "invalid" result
    const check = async () => axios.get(URL_OTHER).then(() => ({ isValid: true }), () => ({ isValid: false }));
    expect(await check()).toEqual({ isValid: false });
    expect(() => runTeardown()).toThrow(`GET ${URL_OTHER}`);
  });

  it("failure() rejects with a copy of the error that carries the request URL; rejection() with the reason itself; neither passes an interceptor", async () => {
    const error = axiosError(INTERNAL_SERVER_ERROR_STATUS, { success: false });
    stubAxios({ get: { [URL_OK]: failure(error), [URL_OTHER]: rejection(error) } });
    const viaFailure = await axios.get(URL_OK).then(() => null, (reason) => reason);
    expect(viaFailure).not.toBe(error);
    expect(viaFailure.response.status).toBe(INTERNAL_SERVER_ERROR_STATUS);
    expect(viaFailure.config.url).toBe(URL_OK);
    expect(error.config?.url).toBe("/stubbed"); // the fixture itself is untouched
    await expect(axios.get(URL_OTHER)).rejects.toBe(error);
  });

  it("routes a request that names its own adapter through the stub too", async () => {
    const http = stubAxios({ get: { [URL_OK]: ANSWER } });
    expect((await axios.get(URL_OK, { adapter: "xhr" })).data).toEqual(ANSWER);
    await expect(axios.get(URL_OTHER, { adapter: "xhr" })).rejects.toThrow(`GET ${URL_OTHER}`);
    expect(http.unexpected()).toHaveLength(1);
    expect(() => runTeardown()).toThrow(`GET ${URL_OTHER}`);
  });

  it("falls back to the original adapter for an instance created while it was active, once the test is over", async () => {
    stubAxios({ get: { [URL_OK]: ANSWER } });
    const child = axios.create();
    expect((await child.get(URL_OK)).data).toEqual(ANSWER);
    runTeardown();
    // the stub is gone: this goes to the real adapter, which fails here (no server), instead of being answered by the old stub
    await expect(child.get("http://127.0.0.1:1/never")).rejects.not.toThrow(/axios stub/);
  });

  it("restores the adapter and the verbs for the next test", () => {
    expect(jest.isMockFunction(axios.get)).toBe(false);
    expect(Array.isArray(axios.defaults.adapter)).toBe(true);
  });
});

describe("axiosError", () => {
  it("builds a response error with the status, the data, the URL and a timed config", () => {
    const error = axiosError(INTERNAL_SERVER_ERROR_STATUS, { success: false, message: SERVER_MESSAGE }, URL_OTHER);
    expect(error.isAxiosError).toBe(true);
    expect(error.response?.status).toBe(INTERNAL_SERVER_ERROR_STATUS);
    expect(error.response?.data).toEqual({ success: false, message: SERVER_MESSAGE });
    expect(error.config?.url).toBe(URL_OTHER);
    expect((error.config as any).timer).toBe(1);
  });
});
