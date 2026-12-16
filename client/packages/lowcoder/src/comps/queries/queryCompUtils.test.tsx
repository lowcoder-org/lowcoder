// loaded first, as the application does: the comp modules import each other in a cycle
import "./queryComp";
import { QUERY_EXECUTION_ERROR, QUERY_EXECUTION_OK } from "constants/queryConstants";
import { evalAndReduce } from "comps/utils";
import { stubApi, failure, rejection, axiosError } from "test/httpBoundary.test.helpers";
import {
  nextTick,
  resetQueryApiTokens,
  freezeNow,
  silenceConsole,
  stubGlobal,
  stubTextCodec,
  timeoutControl,
  withGlobalSettings,
} from "test/queries/queries.test.helpers";
import {
  buildQueryCommand,
  FunctionProperty,
  getTriggerType,
  onlyManualTrigger,
  toQueryView,
  toSseQueryView,
  toSseQueryViewWithFetch,
} from "./queryCompUtils";

const LOG = "[queryCompUtils]";
const EXECUTE_URL = "query/execute";
const APP_ID = "app-1";
const QUERY_ID = "query-1";
const QUERY_NAME = "query1";
const APP_PATH = ["root", "child"];
const TIMEOUT_MS = 4000;
/** `QueryApi.executeQuery` adds this to the query's own timeout (api/queryApi.ts QUERY_TIMEOUT_BUFFER_MS). */
const TIMEOUT_BUFFER_MS = 5000;
/** The heavy sandbox and stream tests run under the load of the full suite. */
const SLOW_TEST_TIMEOUT_MS = 20000;

const fn = (value: unknown) => () => value;
const params = (...pairs: [string, unknown][]): FunctionProperty[] => pairs.map(([key, value]) => ({ key, value: fn(value) }));

function body(extra: Record<string, unknown> = {}) {
  return { success: true, code: 1, message: "ok", data: [1, 2], runTime: 7, queryCode: QUERY_EXECUTION_OK, ...extra };
}

function viewProps(overrides: Record<string, unknown> = {}) {
  return {
    queryId: QUERY_ID,
    applicationId: APP_ID,
    applicationPath: APP_PATH,
    args: { $queryName: QUERY_NAME },
    variables: {},
    timeout: timeoutControl(TIMEOUT_MS),
    ...overrides,
  } as any;
}

beforeEach(() => {
  resetQueryApiTokens();
});

describe("onlyManualTrigger and getTriggerType", () => {
  test("no resource type is forced to the manual trigger", () => {
    expect(onlyManualTrigger("js")).toBe(false);
    expect(onlyManualTrigger("restApi")).toBe(false);
  });

  test("the trigger type is read from the query's children", () => {
    expect(getTriggerType({ children: { triggerType: { getView: () => "onPageLoad" } } })).toBe("onPageLoad");
  });
});

describe("toQueryView of a JavaScript query (library id with the js: prefix)", () => {
  test("evaluates the script with the arguments as variables and reports the data and the run time", async () => {
    withGlobalSettings({ applicationId: APP_ID });
    const view = toQueryView([]);

    const result = await view(viewProps({ queryId: "js:q", args: { script: "base * 2", base: 21 } }));

    console.log(LOG, "js result", JSON.stringify(result));
    expect(result).toMatchObject({ success: true, data: 42, code: QUERY_EXECUTION_OK });
    expect(typeof result.runTime).toBe("number");
  });

  test("a script with a runtime error fails the query with the error message", async () => {
    const result = await toQueryView([])(viewProps({ queryId: "js:q", args: { script: "(() => { throw new Error('script boom'); })()" } }));

    console.log(LOG, "js failure", JSON.stringify(result));
    expect(result).toMatchObject({ success: false, data: "", code: QUERY_EXECUTION_ERROR });
    expect(result.message).toBe("script boom");
  });

  test("a failure without a message gives an empty message", async () => {
    const result = await toQueryView([])(viewProps({ queryId: "js:q", args: { script: "(() => { throw {}; })()" } }));

    expect(result).toMatchObject({ success: false, message: "" });
  });

  test("a missing script evaluates to a syntax error, not to a silent success", async () => {
    const result = await toQueryView([])(viewProps({ queryId: "js:q", args: {} }));

    expect(result.success).toBe(false);
  });

  test("the sandbox hides the document unless the organization runs JavaScript in the host", async () => {
    const script = "typeof document";
    const sandboxed = await toQueryView([])(viewProps({ queryId: "js:q", args: { script } }));
    withGlobalSettings({ orgCommonSettings: { runJavaScriptInHost: true } as any });
    const inHost = await toQueryView([])(viewProps({ queryId: "js:q", args: { script } }));

    console.log(LOG, "typeof document sandboxed / in host:", sandboxed.data, inHost.data);
    expect(sandboxed.data).toBe("function");
    expect(inHost.data).toBe("object");
  });

  test("a query without arguments still evaluates", async () => {
    const result = await toQueryView([])(viewProps({ queryId: "js:q", args: undefined }));

    // no script: `return (\n);` is a syntax error, reported as a failed query
    expect(result.success).toBe(false);
  });
});

describe("toQueryView of a server query", () => {
  test("posts the evaluated parameters, the timeout parameters and the application to the execute endpoint", async () => {
    withGlobalSettings({ applicationId: APP_ID, isViewMode: true });
    const api = stubApi({ post: { [EXECUTE_URL]: body({ extra1: "kept" }) } });

    const result = await toQueryView(params(["sql", "select 1"], ["limit", 5]))(viewProps());

    const [call] = api.callsTo("post", EXECUTE_URL);
    console.log(LOG, "request", JSON.stringify(call.body), "config timeout", call.config?.timeout);
    expect(call.body).toEqual({
      path: APP_PATH,
      params: [
        { key: "sql", value: "select 1" },
        { key: "limit", value: 5 },
      ],
      viewMode: true,
      applicationId: APP_ID,
      queryId: QUERY_ID,
    });
    expect(call.config?.timeout).toBe(TIMEOUT_MS + TIMEOUT_BUFFER_MS);
    expect(result).toMatchObject({ success: true, data: [1, 2], runTime: 7, code: QUERY_EXECUTION_OK, message: "ok" });
    // everything the query comp reads itself is not repeated in `extra`
    expect(result.extra).toEqual({ extra1: "kept" });
  });

  test("the values of the parameters are functions of the run's arguments", async () => {
    withGlobalSettings({ applicationId: APP_ID });
    const api = stubApi({ post: { [EXECUTE_URL]: body() } });
    const byArgs: FunctionProperty = { key: "id", value: (args) => (args as any)?.id };

    await toQueryView([byArgs])(viewProps({ args: { $queryName: QUERY_NAME, id: 42 } }));

    expect(api.callsTo("post", EXECUTE_URL)[0].body).toMatchObject({ params: [{ key: "id", value: 42 }] });
  });

  test("a timeout written as an expression sends its evaluated parameter too", async () => {
    withGlobalSettings({ applicationId: APP_ID });
    const api = stubApi({ post: { [EXECUTE_URL]: body() } });
    const timeout = timeoutControl("{{t1.value}}");
    // the expression has no value yet: only its parameter function exists
    const sent = Object.keys(timeout.getView());
    expect(sent).toEqual(["t1.value"]);

    await toQueryView([])(viewProps({ timeout, args: { $queryName: QUERY_NAME, t1: { value: 1 } } }));

    expect((api.callsTo("post", EXECUTE_URL)[0].body as any).params).toEqual([{ key: "t1.value", value: 1 }]);
  });

  test("a query of the query library (no application id in the settings) is sent by its library id", async () => {
    withGlobalSettings({ applicationId: undefined });
    const api = stubApi({ post: { [EXECUTE_URL]: body() } });

    await toQueryView([])(viewProps());

    const sent = api.callsTo("post", EXECUTE_URL)[0].body as any;
    console.log(LOG, "library request", JSON.stringify(sent));
    expect(sent).toMatchObject({ libraryQueryId: QUERY_ID, libraryQueryRecordId: "latest", viewMode: false });
    expect(sent).not.toHaveProperty("applicationId");
    expect(sent).not.toHaveProperty("queryId");
  });

  test("the run's variables replace the parameters of the same key and are sent under two keys, with objects unwrapped", async () => {
    withGlobalSettings({ applicationId: APP_ID });
    const api = stubApi({ post: { [EXECUTE_URL]: body() } });
    const variables = {
      $queryName: QUERY_NAME,
      wrapped: { value: "from wrapper" },
      plain: "plain value",
      empty: { value: "" },
    };

    await toQueryView(params(["wrapped.value", "from the parameter"], ["other", 1]))(viewProps({ variables }));

    const sent = (api.callsTo("post", EXECUTE_URL)[0].body as any).params;
    console.log(LOG, "variables sent", JSON.stringify(sent));
    expect(sent).toEqual([
      { key: "other", value: 1 },
      { key: "wrapped.value", value: "from wrapper" },
      { key: `${QUERY_NAME}.variables.wrapped`, value: "from wrapper" },
      { key: "plain.value", value: "plain value" },
      { key: `${QUERY_NAME}.variables.plain`, value: "plain value" },
      { key: "empty.value", value: "" },
      { key: `${QUERY_NAME}.variables.empty`, value: "" },
    ]);
  });

  test.each([
    ["a provider error string", { success: false, message: "", data: { error: "provider says no" } }, "provider says no"],
    ["a provider error object", { success: false, message: "  ", data: { error: { message: "object says no" } } }, "object says no"],
    ["a missing message", { success: false, message: undefined, data: { error: "no message at all" } }, "no message at all"],
    ["the Lowcoder message, when there is one", { success: false, message: "own message", data: { error: "provider says no" } }, "own message"],
    ["a success, whatever the data says", { success: true, message: "", data: { error: "not an error" } }, ""],
    ["an error that is neither string nor object with a message", { success: false, message: "", data: { error: 5 } }, ""],
    ["no data at all", { success: false, message: "", data: null }, ""],
  ])("the message of a failure: %s", async (_name, response, expected) => {
    withGlobalSettings({ applicationId: APP_ID });
    stubApi({ post: { [EXECUTE_URL]: body(response) } });

    const result = await toQueryView([])(viewProps());

    console.log(LOG, _name, "->", JSON.stringify(result.message));
    expect(result.message).toBe(expected);
  });

  test("a provider message is cut to 2000 characters", async () => {
    withGlobalSettings({ applicationId: APP_ID });
    stubApi({ post: { [EXECUTE_URL]: body({ success: false, message: "", data: { error: "x".repeat(2500) } }) } });

    const result = await toQueryView([])(viewProps());

    expect(result.message).toHaveLength(2000);
  });

  test("a request that fails below the interceptor rejects the call", async () => {
    withGlobalSettings({ applicationId: APP_ID });
    stubApi({ post: { [EXECUTE_URL]: rejection(new Error("network down")) } });

    await expect(toQueryView([])(viewProps())).rejects.toThrow("network down");
  });

  test("an HTTP 500 with a body is resolved by the interceptor and reported as the response it carries", async () => {
    withGlobalSettings({ applicationId: APP_ID });
    stubApi({ post: { [EXECUTE_URL]: failure(axiosError(500, body({ success: false, message: "server failed", queryCode: "SERVER" }))) } });

    const result = await toQueryView([])(viewProps());

    console.log(LOG, "500", JSON.stringify(result));
    expect(result).toMatchObject({ success: false, message: "server failed", code: "SERVER" });
  });
});

describe("buildQueryCommand", () => {
  test("flattens the object-valued children into key / function pairs and ignores the others", () => {
    const Command = buildQueryCommand({} as any);
    // the builder's props function: only object children contribute
    const comp = new Command({ value: {} } as any) as any;
    expect(comp.getView()).toEqual([]);
  });
});

describe("toSseQueryView", () => {
  /** An `EventSource` that records its construction and lets the test fire its events. */
  class FakeEventSource {
    static instances: FakeEventSource[] = [];
    onmessage: ((event: { data: string }) => void) | null = null;
    onerror: ((event: unknown) => void) | null = null;
    onopen: (() => void) | null = null;
    closed = 0;
    constructor(readonly url: string) {
      FakeEventSource.instances.push(this);
    }
    close() {
      this.closed += 1;
    }
  }

  beforeEach(() => {
    FakeEventSource.instances = [];
    stubGlobal("EventSource", FakeEventSource);
    silenceConsole("log");
    withGlobalSettings({ applicationId: APP_ID });
  });

  const initBody = (extra: Record<string, unknown> = {}) => body({ data: { sseEndpoint: "/sse/endpoint" }, ...extra });

  test("initiates the stream with its flags and opens the endpoint the server answers with", async () => {
    const api = stubApi({ post: { [EXECUTE_URL]: initBody() } });
    freezeNow(1700000000000);

    const result = await toSseQueryView(params(["url", "https://x"]))(viewProps());

    const sent = api.callsTo("post", EXECUTE_URL)[0].body as any;
    const streamId = `sse_${QUERY_ID}_1700000000000`;
    console.log(LOG, "sse request params", JSON.stringify(sent.params));
    expect(sent.params).toEqual([
      { key: "url", value: "https://x" },
      { key: "_sseInit", value: "true" },
      { key: "_streamId", value: streamId },
    ]);
    expect(sent).toMatchObject({ applicationId: APP_ID, queryId: QUERY_ID, viewMode: false });
    expect(FakeEventSource.instances.map((source) => source.url)).toEqual(["/sse/endpoint"]);
    expect(result).toMatchObject({ success: true, streamId, isStreaming: true, code: QUERY_EXECUTION_OK });
    expect(result.extra).toMatchObject({ streamId });
    expect(typeof (result.extra as any).closeStream).toBe("function");
  });

  test("a library query (no application id) is initiated by its library id", async () => {
    withGlobalSettings({ applicationId: undefined });
    const api = stubApi({ post: { [EXECUTE_URL]: initBody() } });

    await toSseQueryView([])(viewProps());

    expect(api.callsTo("post", EXECUTE_URL)[0].body).toMatchObject({ libraryQueryId: QUERY_ID, libraryQueryRecordId: "latest" });
  });

  test("the run's variables are sent like those of a plain query, and a missing variables object is allowed", async () => {
    const api = stubApi({ post: { [EXECUTE_URL]: initBody() } });

    await toSseQueryView(params(["a.value", "dropped"]))(viewProps({ variables: { a: { value: 1 }, b: 2 } }));
    await toSseQueryView([])(viewProps({ variables: undefined }));

    const [first, second] = api.callsTo("post", EXECUTE_URL).map((call) => (call.body as any).params);
    expect(first.slice(0, 4)).toEqual([
      { key: "a.value", value: 1 },
      { key: `${QUERY_NAME}.variables.a`, value: 1 },
      { key: "b.value", value: 2 },
      { key: `${QUERY_NAME}.variables.b`, value: 2 },
    ]);
    expect(second).toEqual([
      { key: "_sseInit", value: "true" },
      { key: expect.stringMatching(/^_streamId$/), value: expect.stringContaining(`sse_${QUERY_ID}_`) },
    ]);
  });

  test("hands the stream's messages on: JSON as an object, anything else as the text it is", async () => {
    stubApi({ post: { [EXECUTE_URL]: initBody() } });
    const onStreamData = jest.fn();

    await toSseQueryView([])(viewProps({ onStreamData }));
    const [source] = FakeEventSource.instances;
    source.onopen?.();
    source.onmessage?.({ data: '{"n":1}' });
    source.onmessage?.({ data: "plain text" });

    expect(onStreamData.mock.calls).toEqual([[{ n: 1 }], ["plain text"]]);
  });

  test("a stream error closes the connection, reports the error and the end, and closeStream has nothing left to close", async () => {
    stubApi({ post: { [EXECUTE_URL]: initBody() } });
    const onStreamError = jest.fn();
    const onStreamEnd = jest.fn();

    const result = await toSseQueryView([])(viewProps({ onStreamError, onStreamEnd }));
    const [source] = FakeEventSource.instances;
    const error = new Error("stream broke");
    source.onerror?.(error);

    expect(onStreamError).toHaveBeenCalledWith(error);
    expect(onStreamEnd).toHaveBeenCalledTimes(1);
    expect(source.closed).toBe(1);
    (result.extra as any).closeStream();
    expect(source.closed).toBe(1);
  });

  test("closeStream closes an open connection once", async () => {
    stubApi({ post: { [EXECUTE_URL]: initBody() } });

    const result = await toSseQueryView([])(viewProps());
    const [source] = FakeEventSource.instances;
    (result.extra as any).closeStream();
    (result.extra as any).closeStream();

    expect(source.closed).toBe(1);
  });

  test("a second run with the same stream id replaces the connection of the first", async () => {
    stubApi({ post: { [EXECUTE_URL]: initBody() } });
    freezeNow(1700000000000);
    const view = toSseQueryView([]);

    await view(viewProps());
    await view(viewProps());

    const [first, second] = FakeEventSource.instances;
    expect(first.closed).toBe(1);
    expect(second.closed).toBe(0);
  });

  test("the callbacks of a stream are optional", async () => {
    stubApi({ post: { [EXECUTE_URL]: initBody() } });

    await toSseQueryView([])(viewProps());
    const [source] = FakeEventSource.instances;

    expect(() => {
      source.onmessage?.({ data: "{}" });
      source.onerror?.(new Error("x"));
    }).not.toThrow();
  });

  test("a server that does not start a stream gives its plain response", async () => {
    stubApi({ post: { [EXECUTE_URL]: body({ data: { rows: 1 } }) } });

    const result = await toSseQueryView([])(viewProps());

    expect(FakeEventSource.instances).toHaveLength(0);
    expect(result).toMatchObject({ success: true, data: { rows: 1 }, code: QUERY_EXECUTION_OK });
    expect(result.extra).toEqual({});
    expect(result.isStreaming).toBeUndefined();
  });

  test("a failed initiation is returned with the server's query code and no connection", async () => {
    stubApi({ post: { [EXECUTE_URL]: body({ success: false, queryCode: "DENIED", message: "denied", extra: "e" }) } });

    const result = await toSseQueryView([])(viewProps());

    expect(FakeEventSource.instances).toHaveLength(0);
    expect(result).toMatchObject({ success: false, code: "DENIED", message: "denied" });
    expect(result.extra).toEqual({ extra: "e" });
  });

  test.each([
    ["the message of the error", rejection(new Error("init failed")), "init failed"],
    ["a default text when the error has none", rejection({}), "Failed to execute SSE query"],
  ])("a request that fails gives %s", async (_name, answer, message) => {
    stubApi({ post: { [EXECUTE_URL]: answer } });

    const result = await toSseQueryView([])(viewProps());

    expect(result).toEqual({ success: false, data: "", code: QUERY_EXECUTION_ERROR, message });
  });
});

describe("toSseQueryViewWithFetch", () => {
  const encoder = () => new (require("util").TextEncoder)();

  /** A response body that delivers `chunks` (text) and then ends, or fails with `error` after them. */
  function streamOf(chunks: string[], error?: Error): ReadableStream<Uint8Array> {
    let index = 0;
    return new ReadableStream<Uint8Array>({
      pull(controller) {
        if (index < chunks.length) {
          controller.enqueue(encoder().encode(chunks[index++]));
        } else if (error) {
          controller.error(error);
        } else {
          controller.close();
        }
      },
    });
  }

  function stubFetch(response: unknown) {
    const fetchMock = jest.fn().mockImplementation(() => (response instanceof Error ? Promise.reject(response) : Promise.resolve(response)));
    stubGlobal("fetch", fetchMock);
    return fetchMock;
  }

  beforeEach(() => {
    stubTextCodec();
    withGlobalSettings({ applicationId: APP_ID });
  });

  const done = (onEnd: jest.Mock) => new Promise<void>((resolve) => onEnd.mockImplementation(() => resolve()));

  test(
    "requests the url with the method, headers and body its parameters name, and hands on the lines of the stream",
    async () => {
      const fetchMock = stubFetch({
        ok: true,
        status: 200,
        body: streamOf([
          'data: {"a":1}\n\nevent: ping\nid: 7\n',
          "data: [DONE]\nnot json\n",
          '  \n{"b":2}\ndata: {"c"',
          ":3}\n",
        ]),
      });
      const onStreamData = jest.fn();
      const onStreamEnd = jest.fn();
      const ended = done(onStreamEnd);

      const result = await toSseQueryViewWithFetch(
        params(
          ["url", "https://stream.example.com/events"],
          ["method", "POST"],
          ["header.X-Token", "t0k"],
          ["body", "payload"],
          ["ignored", "x"]
        )
      )(viewProps({ onStreamData, onStreamEnd, variables: { v: { value: 1 } } }));
      await ended;

      const [url, init] = fetchMock.mock.calls[0];
      console.log(LOG, "fetch", url, JSON.stringify({ ...init, signal: undefined }), "data", JSON.stringify(onStreamData.mock.calls));
      expect(url).toBe("https://stream.example.com/events");
      expect(init).toMatchObject({ method: "POST", headers: { "X-Token": "t0k" }, body: "payload" });
      expect(result).toMatchObject({ success: true, isStreaming: true, runTime: 0, code: QUERY_EXECUTION_OK, data: { message: "Stream started" } });
      expect(result.streamId).toMatch(/^fetch_query-1_\d+$/);
      expect(onStreamData.mock.calls).toEqual([[{ a: 1 }], ["not json"], [{ b: 2 }], [{ c: 3 }]]);
      expect(onStreamEnd).toHaveBeenCalledTimes(1);
    },
    SLOW_TEST_TIMEOUT_MS
  );

  test("a path parameter names the url too, and the method defaults to GET", async () => {
    const fetchMock = stubFetch({ ok: true, status: 200, body: streamOf([]) });

    await toSseQueryViewWithFetch(params(["path", "/events"]))(viewProps());

    expect(fetchMock.mock.calls[0][0]).toBe("/events");
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ method: "GET", headers: {}, body: undefined });
  });

  test("a response without a body still starts the stream and never reads", async () => {
    stubFetch({ ok: true, status: 200, body: null });
    const onStreamData = jest.fn();

    const result = await toSseQueryViewWithFetch([])(viewProps({ onStreamData }));

    expect(result.success).toBe(true);
    expect(onStreamData).not.toHaveBeenCalled();
  });

  test("closeStream aborts the request", async () => {
    const fetchMock = stubFetch({ ok: true, status: 200, body: streamOf([]) });

    const result = await toSseQueryViewWithFetch([])(viewProps());
    const { signal } = fetchMock.mock.calls[0][1];
    expect(signal.aborted).toBe(false);
    (result.extra as any).closeStream();

    expect(signal.aborted).toBe(true);
  });

  test("an HTTP error status fails the query with the status line", async () => {
    stubFetch({ ok: false, status: 503, statusText: "Service Unavailable", body: null });

    const result = await toSseQueryViewWithFetch([])(viewProps());

    expect(result).toEqual({ success: false, data: "", code: QUERY_EXECUTION_ERROR, message: "HTTP 503: Service Unavailable" });
  });

  test.each([
    ["the message of the error", new Error("offline"), "offline"],
    ["a default text when the error has none", Object.assign(new Error(""), { message: "" }), "Failed to establish stream"],
  ])("a request that fails gives %s", async (_name, error, message) => {
    stubFetch(error);

    const result = await toSseQueryViewWithFetch([])(viewProps());

    expect(result).toMatchObject({ success: false, code: QUERY_EXECUTION_ERROR, message });
  });

  test("an error of the stream is reported to onStreamError and releases the reader", async () => {
    const failing = streamOf(['data: {"a":1}\n'], new Error("socket reset"));
    stubFetch({ ok: true, status: 200, body: failing });
    const onStreamData = jest.fn();
    const failed = new Promise<unknown>((resolve) => {
      toSseQueryViewWithFetch([])(viewProps({ onStreamData, onStreamError: resolve }));
    });

    const error = await failed;
    await nextTick();

    expect(onStreamData).toHaveBeenCalledWith({ a: 1 });
    expect((error as Error).message).toBe("socket reset");
    // the lock is released, so the stream can be read again (it is errored, which a fresh reader reports)
    expect(failing.locked).toBe(false);
  });

  test("callbacks are optional while a stream is read", async () => {
    stubFetch({ ok: true, status: 200, body: streamOf(['{"a":1}\n', "text\n"]) });

    const result = await toSseQueryViewWithFetch([])(viewProps());
    await nextTick();

    expect(result.success).toBe(true);
  });
});
