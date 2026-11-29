import http from "http";
import { AddressInfo } from "net";
import nock from "nock";
import { Blob } from "buffer";
import FormData from "form-data";
import { Headers, Request } from "node-fetch";
import { Readable } from "stream";
import { derivesContentType, fetch } from "./fetch";
import { runWithOutbound } from "./outbound";

const HOST = "http://upstream.test";
const PATH = "/items";
const STATUS_OK = 200;
const STATUS_CREATED = 201;
const STATUS_NOT_FOUND = 404;
const UNREACHABLE_ORIGIN = "http://upstream.invalid:81";
const PROXY_ENV_KEYS = ["HTTP_PROXY", "http_proxy", "HTTPS_PROXY", "https_proxy", "NO_PROXY", "no_proxy", "npm_config_http_proxy", "npm_config_proxy"];

const savedEnv: Record<string, string | undefined> = {};

beforeEach(() => {
  for (const k of PROXY_ENV_KEYS) {
    savedEnv[k] = process.env[k];
    delete process.env[k];
  }
});

afterEach(() => {
  for (const k of PROXY_ENV_KEYS) {
    if (savedEnv[k] === undefined) delete process.env[k];
    else process.env[k] = savedEnv[k];
  }
  nock.cleanAll();
});

describe("fetch through nock", () => {
  test("forwards method, headers and body and returns the response", async () => {
    const scope = nock(HOST, { reqheaders: { "x-trace": "abc", "content-type": "application/json" } })
      .post(PATH, { name: "n" })
      .reply(STATUS_CREATED, { id: 7 }, { "x-reply": "yes" });

    const res = await fetch(`${HOST}${PATH}`, {
      method: "POST",
      headers: { "x-trace": "abc", "content-type": "application/json" },
      body: JSON.stringify({ name: "n" }),
    });

    expect(res.status).toBe(STATUS_CREATED);
    expect(res.headers.get("x-reply")).toBe("yes");
    expect(await res.json()).toEqual({ id: 7 });
    expect(scope.isDone()).toBe(true);
  });

  test("defaults to GET with no init", async () => {
    const scope = nock(HOST).get(PATH).reply(STATUS_OK, "plain body");
    const res = await fetch(`${HOST}${PATH}`);
    expect(res.status).toBe(STATUS_OK);
    expect(await res.text()).toBe("plain body");
    expect(scope.isDone()).toBe(true);
  });

  test("a non-2xx response is returned, not thrown", async () => {
    nock(HOST).get(PATH).reply(STATUS_NOT_FOUND, "nope");
    const res = await fetch(`${HOST}${PATH}`);
    expect(res.ok).toBe(false);
    expect(res.status).toBe(STATUS_NOT_FOUND);
  });

  test("a connection error rejects", async () => {
    nock(HOST).get(PATH).replyWithError({ code: "ECONNRESET", message: "socket hang up" });
    await expect(fetch(`${HOST}${PATH}`)).rejects.toThrow("socket hang up");
  });
});

describe("fetch with the headers of the data source and the query", () => {
  const settings = {
    datasourceHeaders: { "X-Ds": "ds", "X-Own": "ds", "Content-Type": "text/x-user" },
    queryHeaders: { "X-Query": "q" },
  };
  /** Sends one request inside the store and returns the headers the server received. */
  async function sent(init: Parameters<typeof fetch>[1]): Promise<Record<string, any>> {
    let headers: Record<string, any> = {};
    nock(HOST)
      .post(PATH)
      .reply(function () {
        headers = this.req.headers;
        return [STATUS_OK];
      });
    await runWithOutbound(settings, () => fetch(`${HOST}${PATH}`, { method: "POST", ...init }));
    return Object.fromEntries(Object.entries(headers).map(([name, value]) => [name, [value].flat().join(",")]));
  }

  test.each([
    ["a plain object", { "x-own": "mine" }],
    ["node-fetch Headers", new Headers({ "x-own": "mine" })],
    ["global Headers", new globalThis.Headers({ "x-own": "mine" })],
  ])("headers given as %s keep their own values and gain the user's", async (_label, headers) => {
    const received = await sent({ headers: headers as any });
    expect(received["x-own"]).toEqual("mine");
    expect(received["x-ds"]).toEqual("ds");
    expect(received["x-query"]).toEqual("q");
  });

  test("a body that gives its own content type keeps it", async () => {
    const received = await sent({ body: new URLSearchParams({ a: "1" }) });
    expect(received["content-type"]).toContain("application/x-www-form-urlencoded");
  });

  test("a body without a content type of its own takes the user's", async () => {
    const received = await sent({ body: Buffer.from("raw") });
    expect(received["content-type"]).toEqual("text/x-user");
  });

  test.each([
    ["a string", "text"],
    ["URLSearchParams", new URLSearchParams({ a: "1" })],
    ["form data", new FormData()],
    ["a Buffer", Buffer.from("b")],
    ["an ArrayBuffer", new ArrayBuffer(2)],
    ["a typed array", new Uint8Array(2)],
    ["a stream", Readable.from(["s"])],
    ["a Blob with a type", new Blob(["b"], { type: "text/csv" })],
    ["a Blob without a type", new Blob(["b"])],
    ["a plain object", { a: 1 }],
  ])("derivesContentType answers for %s as node-fetch does", (_label, body) => {
    const request = new Request(`${HOST}${PATH}`, { method: "POST", body: body as any });
    expect(derivesContentType(body as any)).toBe(request.headers.has("content-type"));
  });

  test("no body derives no content type", () => {
    expect(derivesContentType(undefined)).toBe(false);
    expect(derivesContentType(null as any)).toBe(false);
  });
});

describe("fetch passes the caller's headers value itself when there is nothing to add", () => {
  /** The `init` node-fetch receives; node-fetch is replaced by a recorder in a fresh module registry. */
  async function initSeen(settings: { datasourceHeaders: Record<string, string>; queryHeaders: Record<string, string> } | undefined, headers: object) {
    const calls: any[] = [];
    let call: Promise<unknown> = Promise.resolve();
    jest.isolateModules(() => {
      jest.doMock("node-fetch", () => {
        const actual = jest.requireActual("node-fetch");
        const recorder = jest.fn(async (_url: string, init: unknown) => calls.push(init));
        return { __esModule: true, ...actual, default: recorder };
      });
      const { fetch: isolatedFetch } = require("./fetch");
      const outbound = require("./outbound");
      const send = async () => isolatedFetch(`${HOST}${PATH}`, { headers });
      call = settings ? outbound.runWithOutbound(settings, send) : send();
      jest.dontMock("node-fetch");
    });
    await call;
    return calls[0];
  }
  const own = { "x-own": "mine" };

  test("outside a plugin call", async () => {
    expect((await initSeen(undefined, own)).headers).toBe(own);
  });

  test("when the settings add nothing", async () => {
    expect((await initSeen({ datasourceHeaders: { "X-Own": "ds" }, queryHeaders: {} }, own)).headers).toBe(own);
  });

  test("control: when there is something to add it is another value", async () => {
    const seen = await initSeen({ datasourceHeaders: { "X-Ds": "ds" }, queryHeaders: {} }, own);
    expect(seen.headers).not.toBe(own);
    expect(seen.headers.get("x-ds")).toBe("ds");
  });
});

describe("agent wiring (no nock: a local forward proxy)", () => {
  let proxy: http.Server;
  let seen: { method?: string; url?: string; host?: string }[];

  beforeEach(async () => {
    seen = [];
    proxy = http.createServer((req, res) => {
      seen.push({ method: req.method, url: req.url, host: req.headers.host });
      res.writeHead(STATUS_OK, { "content-type": "text/plain" });
      res.end("via-proxy");
    });
    await new Promise<void>((resolve) => proxy.listen(0, "127.0.0.1", resolve));
  });

  afterEach(async () => {
    await new Promise<void>((resolve) => proxy.close(() => resolve()));
  });

  test("HTTP_PROXY routes the request through the proxy, which sees the absolute-URI request line", async () => {
    const { port } = proxy.address() as AddressInfo;
    process.env.HTTP_PROXY = `http://127.0.0.1:${port}`;

    const res = await fetch(`${UNREACHABLE_ORIGIN}/proxied?x=1`);

    expect(res.status).toBe(STATUS_OK);
    expect(await res.text()).toBe("via-proxy");
    expect(seen).toHaveLength(1);
    expect(seen[0].method).toBe("GET");
    expect(seen[0].url).toBe(`${UNREACHABLE_ORIGIN}/proxied?x=1`);
  });
});
