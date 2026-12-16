import axios, { AxiosError, AxiosHeaders, AxiosRequestConfig, InternalAxiosRequestConfig } from "axios";
import Api from "api/api";
import { apiFailureResponseInterceptor } from "api/apiUtils";
import { registerCheck, registerRestorer } from "test/teardown.test.helpers";

// The HTTP boundary of a test (plans/client-coverage-p0c-test-harness-plan.md §3, §3.1 items 6 and 7, §3.3 item 13). Two stubs for the
// two transports the code uses:
//  - `stubApi`   replaces the five verbs of `Api` (api/api.ts). The stub sits ABOVE the response interceptor
//                (api/api.ts:26-31), so an error the test injects does not pass through it unless it is wrapped in `failure`.
//  - `stubAxios` replaces the adapter of the default `axios` instance, the layer every verb (`get`, `head`, `options`,
//                the `*Form` variants, `request`) goes through with its final merged config. It is used for code that
//                calls axios directly, such as pages/setting/environments/services/*.service.ts. No interceptor is involved.
// Both answer by method and exact URL, record every call with its final request, reject a call nobody routed, and fail the
// test in the shared teardown (or at once, through `assertNoUnexpectedCalls()`) if any such call happened, so a caller's
// own `catch` cannot hide a wrong request.
//
// Limits: URLs match exactly as the code gives them (no base URL is added); a verb or URL that is not routed is a failure,
// never a pass-through. A pre-existing jest spy on an `Api` verb is refused, not replaced (restoring it would lose it).
// There is no per-helper `restore()`: the shared teardown is the only way a boundary is put back.

export type HttpMethod = "get" | "head" | "options" | "post" | "put" | "patch" | "delete";

export type RecordedRequest = {
  method: HttpMethod;
  url: string;
  /** The request body (`data`) as given: for `stubAxios` the value after axios's request transform (a JSON string for an object). */
  body?: unknown;
  /** The query parameters (`params`). */
  params?: unknown;
  /** The final request config (headers as a plain object, timeout, ...). */
  config?: Partial<AxiosRequestConfig>;
};

/** What a route gives back when it is a failure marker. */
class Failure {
  constructor(
    readonly reason: unknown,
    readonly throughInterceptor: boolean
  ) {}
}

/**
 * A failed request as the CALLER of `Api` sees it: `error` goes through the real failure interceptor
 * (`apiFailureResponseInterceptor`), which resolves some errors (for example an HTTP 500 with a body resolves with the
 * response) and rejects others. Use this for errors a server or the network produces. The error's config URL is set to the
 * URL of the request that triggered it when it still has the default of `axiosError`, so URL-dependent branches of the
 * interceptor (`query/execute`) are reached. Under `stubAxios` there is no interceptor, so it rejects with `error`.
 */
export const failure = (error: unknown) => new Failure(error, true);

/** A rejection with `reason` exactly as given, whatever the real interceptor would have done with it. */
export const rejection = (reason: unknown) => new Failure(reason, false);

export type AnswerFunction = (request: RecordedRequest) => unknown;
/** A value (resolved as `{ data: value, status: 200 }`), a function of the request, or a failure marker. */
export type Answer = AnswerFunction | Failure | string | number | boolean | null | undefined | object;
export type Routes = Partial<Record<HttpMethod, Record<string, Answer>>>;

const OK_STATUS = 200;
export const DEFAULT_ERROR_URL = "/stubbed";

/** An `AxiosError` as the response interceptor receives it: a timed request config and, for a status, a response. */
export function axiosError(status: number, data: unknown = { success: false }, url: string = DEFAULT_ERROR_URL): AxiosError {
  const config = { method: "get", url, headers: new AxiosHeaders(), timer: 1 } as unknown as InternalAxiosRequestConfig;
  const response = { status, statusText: "", headers: new AxiosHeaders(), config, data };
  const code = status >= 500 ? AxiosError.ERR_BAD_RESPONSE : AxiosError.ERR_BAD_REQUEST;
  return new AxiosError(`Request failed with status code ${status}`, code, config, {}, response);
}

/**
 * A copy of an `axiosError` whose request URL is `url`, when the error still has the default one; the fixture the test
 * wrote is not touched (it may be shared by several routes, or frozen). Anything else is returned as it is.
 */
function withRequestUrl(reason: unknown, url: string): unknown {
  const error = reason as AxiosError | undefined;
  if (!error?.config || error.config.url !== DEFAULT_ERROR_URL) {
    return reason;
  }
  const config = { ...error.config, url } as InternalAxiosRequestConfig;
  const copy = Object.assign(Object.create(Object.getPrototypeOf(error)), error, { config });
  if (error.response) {
    // the config of an error and of its response are one object (see `axiosError`)
    copy.response = { ...error.response, config };
  }
  return copy;
}

function describeRequest(request: RecordedRequest) {
  return `${request.method.toUpperCase()} ${request.url}`;
}

type Transport = "api" | "axios";

/** The routing, recording and unexpected-call accounting shared by both stubs. `serve` is the transport's own answer. */
function createStub(routes: Routes, transport: Transport) {
  const calls: RecordedRequest[] = [];
  const unexpected: RecordedRequest[] = [];

  const answer = async (request: RecordedRequest) => {
    calls.push(request);
    const route = routes[request.method];
    if (!route || !Object.prototype.hasOwnProperty.call(route, request.url)) {
      unexpected.push(request);
      throw new Error(`[${transport} stub] no route for ${describeRequest(request)}`);
    }
    const configured = route[request.url];
    const result = typeof configured === "function" ? (configured as AnswerFunction)(request) : configured;
    if (result instanceof Failure) {
      if (result.throughInterceptor) {
        const error = withRequestUrl(result.reason, request.url);
        if (transport === "api") {
          return apiFailureResponseInterceptor(error);
        }
        throw error;
      }
      throw result.reason;
    }
    return { data: result, status: OK_STATUS, statusText: "OK", headers: {}, config: {} };
  };

  const assertNoUnexpectedCalls = () => {
    if (unexpected.length > 0) {
      throw new Error(
        `[${transport} stub] ${unexpected.length} call(s) had no route: ${unexpected.map(describeRequest).join(", ")}`
      );
    }
  };
  registerCheck(assertNoUnexpectedCalls);

  return {
    answer,
    api: {
      /** Every call so far, in order, routed or not. */
      calls: () => [...calls],
      /** The calls of one verb to one URL. */
      callsTo: (method: HttpMethod, url: string) => calls.filter((call) => call.method === method && call.url === url),
      /** The calls nobody routed. */
      unexpected: () => [...unexpected],
      /** Throws now if a call had no route; the shared teardown runs the same check after every test. */
      assertNoUnexpectedCalls,
    },
  };
}

const plainHeaders = (headers: unknown) =>
  headers instanceof AxiosHeaders ? headers.toJSON() : (headers as Record<string, unknown> | undefined);

/** The request as the code would send it, for `Api`: the same spreads as api/api.ts, so `config` overrides as it does there. */
function finalApiConfig(method: string, url: string, positional: Partial<AxiosRequestConfig>, config: Partial<AxiosRequestConfig>) {
  return { url, method, ...positional, ...config } as AxiosRequestConfig;
}

function recordOf(config: AxiosRequestConfig): RecordedRequest {
  return {
    method: String(config.method ?? "get").toLowerCase() as HttpMethod,
    url: String(config.url),
    body: config.data,
    params: config.params,
    config: { ...config, headers: plainHeaders(config.headers) as any },
  };
}

/**
 * Replaces `Api.get/post/put/patch/delete`. `routes` maps verb -> exact URL -> answer. The request that is routed and
 * recorded is the final one: a `config` argument that carries its own `url`, `method`, `params` or `data` overrides the
 * positional arguments, as in api/api.ts. A verb or URL that is not routed rejects with the method and URL and is
 * recorded as unexpected.
 */
export function stubApi(routes: Routes = {}) {
  const { answer, api } = createStub(routes, "api");
  const spies: jest.SpyInstance[] = [];
  // all five are checked before the first is replaced, so a refusal leaves `Api` untouched
  for (const verb of ["get", "post", "put", "patch", "delete"] as const) {
    if (jest.isMockFunction(Api[verb])) {
      throw new Error(`stubApi: Api.${verb} is already a jest mock; restore it before stubbing`);
    }
  }
  const replace = (verb: "get" | "post" | "put" | "patch" | "delete", build: (...args: any[]) => AxiosRequestConfig) => {
    spies.push(jest.spyOn(Api as any, verb).mockImplementation(((...args: any[]) => answer(recordOf(build(...args)))) as any));
  };
  replace("get", (url, params, config = {}) => finalApiConfig("GET", url, { params }, config));
  replace("delete", (url, params, config = {}) => finalApiConfig("DELETE", url, { params }, config));
  replace("post", (url, body, params, config = {}) => finalApiConfig("POST", url, { data: body, params }, config));
  replace("put", (url, body, params, config = {}) => finalApiConfig("PUT", url, { params, data: body }, config));
  replace("patch", (url, body, params, config = {}) => finalApiConfig("PATCH", url, { data: body, params }, config));
  registerRestorer(() => spies.forEach((spy) => spy.mockRestore()));
  return api;
}

/**
 * Replaces the adapter of the default `axios` instance, for code that does not go through `Api`. Every verb, the
 * `*Form` variants and `request` arrive here with their final merged config, so `head`, `options` and a `delete` with a
 * `data` body are routed and recorded like any other. Same routes and unexpected-call accounting as `stubApi`; the recorded
 * request holds the config (`params`, headers as a plain object, `timeout`). `failure` and `rejection` both reject with
 * the error, as axios does without interceptors.
 *
 * A request that names its own `adapter` is routed through the stub as well (a request interceptor sees to it), and an
 * `axios.create()` instance made while the stub is active falls back to the original adapter once the test is over.
 */
export function stubAxios(routes: Routes = {}) {
  const { answer, api } = createStub(routes, "axios");
  const original = Object.getOwnPropertyDescriptor(axios.defaults, "adapter");
  const originalAdapter = axios.defaults.adapter;
  let active = true;
  const stubAdapter = async (config: InternalAxiosRequestConfig) => {
    if (!active) {
      // an instance created while the stub was active (`axios.create()` copies the adapter, `Api` caches one) is still
      // around after the test: from then on it must behave as it would have without the stub
      return axios.getAdapter(originalAdapter as any)(config);
    }
    const response = await answer(recordOf(config));
    return { ...response, config };
  };
  // a request that names its own `adapter` would skip the stub: the request interceptor puts the stub back
  const interceptor = axios.interceptors.request.use((config) => {
    config.adapter = stubAdapter as any;
    return config;
  });
  axios.defaults.adapter = stubAdapter as any;
  registerRestorer(() => {
    active = false;
    axios.interceptors.request.eject(interceptor);
    if (original) {
      Object.defineProperty(axios.defaults, "adapter", original);
    } else {
      delete (axios.defaults as { adapter?: unknown }).adapter;
    }
  });
  return api;
}
