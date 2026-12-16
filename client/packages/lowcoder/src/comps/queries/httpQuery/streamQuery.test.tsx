import "@testing-library/jest-dom";
import { Provider } from "react-redux";
import { screen } from "@testing-library/react";
import { CompAction, customAction } from "lowcoder-core";
import { trans } from "i18n";
import { mountComp } from "test/compHarness.test.helpers";
import { findCodeEditors, renderControl } from "test/controls/controls.test.helpers";
import { createTestStore } from "test/pageHarness.test.helpers";
import { registerRestorer } from "test/teardown.test.helpers";
import { stubGlobal, stubTextCodec } from "test/queries/queries.test.helpers";
import { QUERY_EXECUTION_ERROR, QUERY_EXECUTION_OK } from "constants/queryConstants";
// loaded first, as the application does: the comp modules import each other in a cycle
import "../queryComp";
import { STREAM_BINARY_FRAME_MAX_BYTES } from "./streamQueryMessage";
import { StreamQuery } from "./streamQuery";

const LOG = "[streamQuery]";
const COLD_RENDER_TIMEOUT_MS = 20000;
const SOCKET_URL = "wss://stream.example.test/socket";
/** `socketConnection` looks at the socket every 100 ms and gives up after 10 s (streamQuery.tsx:19-30). */
const POLL_MS = 100;
const GIVE_UP_MS = 10000;
/** Decoding a frame takes a few promise turns; the most a test waits for the frames it sent. */
const MICROTASK_TURNS = 200;

/** A `WebSocket` that opens when the test says so, and records what is sent and closed. */
class FakeWebSocket {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSING = 2;
  static CLOSED = 3;
  static instances: FakeWebSocket[] = [];
  static failToConstruct = false;
  /** The state a socket starts in: a real one is connecting, but a test can start it open or closed. */
  static initialState = FakeWebSocket.CONNECTING;
  readyState = FakeWebSocket.initialState;
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: ((event: unknown) => void) | null = null;
  sent: string[] = [];
  closed = 0;
  constructor(readonly url: string) {
    if (FakeWebSocket.failToConstruct) {
      throw new SyntaxError(`invalid url ${url}`);
    }
    FakeWebSocket.instances.push(this);
  }
  open() {
    this.readyState = FakeWebSocket.OPEN;
    this.onopen?.();
  }
  send(data: string) {
    this.sent.push(data);
  }
  close() {
    this.closed += 1;
    this.readyState = FakeWebSocket.CLOSED;
    this.onclose?.();
  }
}

async function mountStream(value: Record<string, unknown> = {}) {
  const mounted = await mountComp(StreamQuery, { path: SOCKET_URL, ...value } as any);
  return {
    mounted,
    stream: () => mounted.comp(),
    connected: () => mounted.comp().children.isSocketConnected.getView(),
    socket: () => FakeWebSocket.instances[FakeWebSocket.instances.length - 1],
  };
}

beforeEach(() => {
  FakeWebSocket.instances = [];
  FakeWebSocket.failToConstruct = false;
  FakeWebSocket.initialState = FakeWebSocket.CONNECTING;
  stubGlobal("WebSocket", FakeWebSocket);
  stubTextCodec();
  jest.useFakeTimers();
  registerRestorer(() => jest.useRealTimers());
});

describe("opening the stream", () => {
  test("opens the socket of the URL and reports the connection once it is open", async () => {
    const { stream, connected, socket } = await mountStream();

    const run = stream().getView()({});
    expect(socket().url).toBe(SOCKET_URL);
    expect(connected()).toBe(false);
    await jest.advanceTimersByTimeAsync(POLL_MS * 3);
    socket().open();
    await jest.advanceTimersByTimeAsync(POLL_MS);
    const result = await run;

    console.log(LOG, "result", JSON.stringify(result));
    expect(result).toMatchObject({ success: true, data: "Socket connection successfull", code: QUERY_EXECUTION_OK });
    expect(typeof result.runTime).toBe("number");
    expect(connected()).toBe(true);
  });

  test("a socket that is already open needs no waiting", async () => {
    const { stream, connected } = await mountStream();
    FakeWebSocket.initialState = FakeWebSocket.OPEN;

    const result = await stream().getView()({});

    expect(result).toMatchObject({ success: true, data: "Socket connection successfull" });
    expect(connected()).toBe(true);
  });

  test("gives up after ten seconds without a connection, closes the socket and reports the failure", async () => {
    const { stream, connected, socket } = await mountStream();

    const run = stream().getView()({});
    await jest.advanceTimersByTimeAsync(GIVE_UP_MS + POLL_MS);
    const result = await run;

    expect(result).toEqual({ message: "Socket connection failed", data: "", success: false, code: QUERY_EXECUTION_ERROR });
    expect(socket().closed).toBe(1);
    expect(connected()).toBe(false);
  });

  test("a socket that is already closed is a failure at once", async () => {
    const { stream, socket } = await mountStream();
    FakeWebSocket.initialState = FakeWebSocket.CLOSED;

    const result = await stream().getView()({});

    expect(result).toMatchObject({ success: false, message: "Socket connection failed", code: QUERY_EXECUTION_ERROR });
    expect(socket().closed).toBe(1);
  });

  test("an address the browser refuses fails the query with the browser's message", async () => {
    const { stream, connected } = await mountStream();
    FakeWebSocket.failToConstruct = true;

    const result = await stream().getView()({});

    expect(result).toMatchObject({ success: false, message: `invalid url ${SOCKET_URL}`, code: QUERY_EXECUTION_ERROR });
    expect(connected()).toBe(false);
  });

  test("a socket error closes the socket and marks the query as disconnected", async () => {
    const { stream, connected, socket } = await mountStream();
    const run = stream().getView()({});
    await jest.advanceTimersByTimeAsync(POLL_MS);
    socket().open();
    await jest.advanceTimersByTimeAsync(POLL_MS);
    await run;
    expect(connected()).toBe(true);

    try {
      // the handler rethrows the error after the clean-up; whether that reaches anyone is not what is checked here
      socket().onerror?.(new Event("error"));
    } catch {
      // rethrown
    }

    expect(socket().closed).toBe(1);
    expect(connected()).toBe(false);
  });
});

describe("the messages of the stream", () => {
  async function connectedStream() {
    const fixture = await mountStream();
    const callback = jest.fn();
    const run = fixture.stream().getView()({ callback });
    await jest.advanceTimersByTimeAsync(POLL_MS);
    fixture.socket().open();
    await jest.advanceTimersByTimeAsync(POLL_MS);
    await run;
    return { ...fixture, callback, send: (data: unknown) => fixture.socket().onmessage?.({ data }) };
  }

  async function delivered(callback: jest.Mock, count: number) {
    // a frame is decoded asynchronously, in order
    for (let turn = 0; turn < MICROTASK_TURNS && callback.mock.calls.length < count; turn++) {
      await Promise.resolve();
    }
    return callback.mock.calls.map(([result]) => result);
  }

  test("a JSON object or array becomes the data of a result, in the order the frames arrive", async () => {
    const { callback, send } = await connectedStream();

    send('{"n":1}');
    send("[1,2]");
    send("null");

    const results = await delivered(callback, 3);
    console.log(LOG, "results", JSON.stringify(results));
    expect(results.map((r) => r.data)).toEqual([{ n: 1 }, [1, 2], null]);
    expect(results.every((r) => r.success === true && r.code === QUERY_EXECUTION_OK)).toBe(true);
  });

  test("a JSON number, string or boolean is not handed on", async () => {
    const { callback, send } = await connectedStream();

    send("5");
    send('"text"');
    send("true");
    send('{"after":1}');

    const results = await delivered(callback, 1);
    expect(results.map((r) => r.data)).toEqual([{ after: 1 }]);
  });

  test("text that is not JSON is reported as an invalid message", async () => {
    const { callback, send } = await connectedStream();

    send("not json");

    const [result] = await delivered(callback, 1);
    let parserMessage = "";
    try {
      JSON.parse("not json");
    } catch (e) {
      parserMessage = (e as Error).message;
    }
    expect(result).toEqual({
      success: false,
      code: QUERY_EXECUTION_ERROR,
      data: "",
      message: trans("query.streamInvalidMessage", { error: parserMessage }),
    });
  });

  test("a binary frame that is not JSON is handed on as a described binary value", async () => {
    const { callback, send } = await connectedStream();
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2]);

    send(png.buffer);

    const [result] = await delivered(callback, 1);
    expect(result).toMatchObject({ success: true, data: { binary: true, type: "image/png", size: 10 } });
  });

  test("a binary frame over the limit is reported as too large", async () => {
    const { callback, send } = await connectedStream();

    send(new ArrayBuffer(STREAM_BINARY_FRAME_MAX_BYTES + 1));

    const [result] = await delivered(callback, 1);
    expect(result).toMatchObject({
      success: false,
      code: QUERY_EXECUTION_ERROR,
      message: trans("query.streamBinaryTooLarge", { size: STREAM_BINARY_FRAME_MAX_BYTES + 1, limit: STREAM_BINARY_FRAME_MAX_BYTES }),
    });
  });

  test("a run without a callback ignores the frames", async () => {
    const fixture = await mountStream();
    const run = fixture.stream().getView()({});
    await jest.advanceTimersByTimeAsync(POLL_MS);
    fixture.socket().open();
    await jest.advanceTimersByTimeAsync(POLL_MS);
    await run;

    expect(() => fixture.socket().onmessage?.({ data: '{"a":1}' })).not.toThrow();
    await Promise.resolve();
  });
});

describe("the stream as a query", () => {
  test("the broadcast method sends its data as JSON on the open socket", async () => {
    const { stream, socket, mounted } = await mountStream();
    const run = stream().getView()({});
    await jest.advanceTimersByTimeAsync(POLL_MS);
    socket().open();
    await jest.advanceTimersByTimeAsync(POLL_MS);
    await run;
    const [method] = (stream() as any).getMethodConfig();
    expect(method).toMatchObject({ name: "broadcast", params: [{ name: "data", type: "JSON" }] });

    const result = await new Promise((resolve, reject) =>
      mounted.dispatch({
        ...customAction({ type: "execute", methodName: "broadcast", params: [{ hello: "world" }] }, false),
        __promise__params__: { resolve, reject, setHandled: () => undefined, reduceWrapper: (fn: () => void) => fn() },
      } as unknown as CompAction)
    );

    expect(result).toEqual({});
    expect(socket().sent).toEqual(['{"hello":"world"}']);
  });

  test("the broadcast method fails when there is no socket", async () => {
    const { mounted } = await mountStream();

    const outcome = await new Promise((resolve) =>
      mounted.dispatch({
        ...customAction({ type: "execute", methodName: "broadcast", params: [{}] }, false),
        __promise__params__: { resolve: () => resolve("resolved"), reject: (reason: unknown) => resolve(reason), setHandled: () => undefined, reduceWrapper: (fn: () => void) => fn() },
      } as unknown as CompAction)
    );

    expect(outcome).toBe("Socket message send failed");
  });

  test("destroy closes the socket and marks the query as disconnected; the socket is the one that was opened", async () => {
    const { stream, connected, socket } = await mountStream();
    const run = stream().getView()({});
    await jest.advanceTimersByTimeAsync(POLL_MS);
    socket().open();
    await jest.advanceTimersByTimeAsync(POLL_MS);
    await run;
    expect(connected()).toBe(true);
    expect(stream().getSocket()).toBe(socket());

    stream().destroy();

    expect(socket().closed).toBe(1);
    expect(connected()).toBe(false);
  });

  test("destroy before any run only marks it as disconnected", async () => {
    const { stream, connected } = await mountStream();

    stream().destroy();

    expect(connected()).toBe(false);
    expect(stream().getSocket()).toBeUndefined();
  });
});

describe("the property view of a stream query", () => {
  test(
    "asks for the socket URL",
    async () => {
      const { store } = createTestStore();
      renderControl(StreamQuery, { path: SOCKET_URL }, (comp) => comp.propertyView({ datasourceId: "" }), {
        wrap: (tree) => <Provider store={store}>{tree}</Provider>,
      });

      expect(screen.getByText("URL")).toBeInTheDocument();
      const [editor] = await findCodeEditors(1);
      expect(editor).toBeInTheDocument();
    },
    COLD_RENDER_TIMEOUT_MS
  );
});
