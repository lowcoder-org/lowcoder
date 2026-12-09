import http from "http";
import fs from "fs";
import fsPromises from "fs/promises";
import os from "os";
import path from "path";
import { once } from "events";
import zlib from "zlib";
import { constants as bufferConstants } from "buffer";

// LOWCODER_MAX_REQUEST_SIZE parsing (parseRequestLimitNoLib, not exported). server.ts reads env at import
// and calls listen, so every row boots it inside jest.isolateModules with NODE_SERVICE_PORT=0 (an ephemeral TCP port).
// Kept in its own file because each boot costs several seconds, so jest can run it beside server.test.ts.
// The `limit` option handed to each body parser is recorded by wrappers that call through to the real parser.
const TEST_TIMEOUT_MS = 180_000;
const REQUEST_TIMEOUT_MS = 120_000;
const EPHEMERAL_PORT = "0";
const API_HOST = "http://api.test";
const ENV_LIMIT = "LOWCODER_MAX_REQUEST_SIZE";
const ENV_PORT = "NODE_SERVICE_PORT";
const FIFTY_MB = 52428800;
const ENCRYPTED_HEADER = "x-encrypted";
const JSON_HEADERS = { "content-type": "application/json" };
const TEXT_HEADERS = { "content-type": "text/plain", [ENCRYPTED_HEADER]: "true" };
const KB = 1024;
const MB = KB * KB;
// /runJs and /batchRunJs take at most this much, or the configured limit when that is smaller
const RUN_JS_LIMIT = 5 * MB;
/** What the text parser of encrypted bodies is given for a limit: hex doubles the bytes, plus the IV and one block. */
const encryptedLimit = (limit: number) => 2 * limit + 64;
const RUN_JS_PATH = "/node-service/api/runJs";
// V8's longest string: no body parser may take more bytes than this
const MAX_STRING_LENGTH = bufferConstants.MAX_STRING_LENGTH;
/** What every parser is given for a limit: the limit, but never more than one string holds. */
const textLimit = (limit: number) => Math.min(limit, MAX_STRING_LENGTH);
// a small string limit stands in for V8's, so a body of a few MiB takes the place of one of 512 MiB
const SMALL_STRING_LIMIT = MB;
// server.ts imports the module as "node:buffer"; both spellings are replaced
const BUFFER_MODULE_NAMES = ["buffer", "node:buffer"];
const CHUNK = Buffer.alloc(MB, "a");
const NOT_FOUND = 404;
const OK = 200;
const PAYLOAD_TOO_LARGE = 413;
const UNSUPPORTED_MEDIA_TYPE = 415;

jest.setTimeout(TEST_TIMEOUT_MS);

const ORIGINAL_ENV = { ...process.env };
let npmCacheDir: string;
let originalMkdir: typeof fsPromises.mkdir;
const pendingMkdirs: Promise<unknown>[] = [];
let openServers: http.Server[] = [];

type LimitLog = { expressJson: unknown[]; urlencoded: unknown[]; parserJson: unknown[]; parserText: unknown[] };
type Booted = { server: http.Server; port: number; limits: LimitLog };

function applyEnv(env: Record<string, string | undefined>) {
  for (const [k, v] of Object.entries(env)) {
    if (v === undefined) {
      delete process.env[k];
    } else {
      process.env[k] = v;
    }
  }
}

/**
 * Imports server.ts in its own module registry. Records the `limit` option handed to each body parser
 * (the real parser still runs: the wrappers call through).
 * Throws synchronously when server.ts throws at import (invalid LOWCODER_MAX_REQUEST_SIZE).
 */
type LoadOptions = {
  /** replaces buffer.constants.MAX_STRING_LENGTH in this registry */
  stringLimit?: number;
  /** collects the lines server.ts logs: a real pino writing into this array */
  logLines?: string[];
};

function load(env: Record<string, string | undefined>, options: LoadOptions = {}): Booted {
  const limits: LimitLog = { expressJson: [], urlencoded: [], parserJson: [], parserText: [] };
  const createServerSpy = jest.spyOn(http, "createServer");
  const savedLogger = global.logger;
  try {
    jest.isolateModules(() => {
      applyEnv({
        [ENV_PORT]: EPHEMERAL_PORT,
        NPM_CACHE_DIR: npmCacheDir,
        API_HOST,
        LOWCODER_NODE_SERVICE_SECRET: undefined,
        LOWCODER_NODE_SERVICE_SECRET_SALT: undefined,
        // ambient values server.ts reads at import must not leak in; a test sets them through `env`
        [ENV_LIMIT]: undefined,
        LOWCODER_PREVIEW_FRONTEND_URL: undefined,
        LOWCODER_PREVIEW_CHROMIUM_PATH: undefined,
        NPM_REGISTRY_CONFIG: undefined,
        ...env,
      });
      const { stringLimit, logLines } = options;
      if (stringLimit !== undefined) {
        for (const name of BUFFER_MODULE_NAMES) {
          jest.doMock(name, () => {
            const actual = jest.requireActual(name);
            return { ...actual, constants: { ...actual.constants, MAX_STRING_LENGTH: stringLimit } };
          });
        }
      }
      if (logLines) {
        jest.doMock("./common/logger", () => {
          // eslint-disable-next-line @typescript-eslint/no-var-requires
          const pino = jest.requireActual("pino");
          global.logger = pino({}, { write: (line: string) => void logLines.push(line) });
          return {};
        });
      }
      /* eslint-disable @typescript-eslint/no-var-requires */
      const express = require("express");
      const bodyParser = require("body-parser");
      /* eslint-enable @typescript-eslint/no-var-requires */
      const origExpressJson = express.json;
      const origUrlencoded = express.urlencoded;
      const origParserJson = bodyParser.json;
      const origParserText = bodyParser.text;
      express.json = (o: any) => (limits.expressJson.push(o?.limit), origExpressJson(o));
      express.urlencoded = (o: any) => (limits.urlencoded.push(o?.limit), origUrlencoded(o));
      // body-parser exposes lazy getters, so they are redefined on this registry's private copy.
      Object.defineProperty(bodyParser, "json", {
        value: (o: any) => (limits.parserJson.push(o?.limit), origParserJson(o)),
        configurable: true,
        writable: true,
      });
      Object.defineProperty(bodyParser, "text", {
        value: (o: any) => (limits.parserText.push(o?.limit), origParserText(o)),
        configurable: true,
        writable: true,
      });
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      require("./server");
    });
    const server: http.Server = createServerSpy.mock.results[0].value;
    openServers.push(server);
    const port = 0;
    return { server, port, limits };
  } finally {
    createServerSpy.mockRestore();
    // a mock factory outlives isolateModules
    BUFFER_MODULE_NAMES.forEach((name) => jest.dontMock(name));
    jest.dontMock("./common/logger");
    global.logger = savedLogger;
  }
}

async function boot(env: Record<string, string | undefined> = {}, options: LoadOptions = {}): Promise<Booted> {
  const booted = load(env, options);
  if (!booted.server.listening) {
    await once(booted.server, "listening");
  }
  booted.port = (booted.server.address() as { port: number }).port;
  return booted;
}

async function closeAll() {
  const servers = openServers;
  openServers = [];
  await Promise.all(
    servers.map(
      (s) =>
        new Promise<void>((resolve) => {
          if (!s.listening) return resolve();
          s.close(() => resolve());
          s.closeAllConnections();
        })
    )
  );
}

type Reply = { status: number; headers: Headers; text: string; json: () => any };

async function call(b: Booted, method: string, urlPath: string, init: { headers?: Record<string, string>; body?: string } = {}): Promise<Reply> {
  const res = await fetch(`http://127.0.0.1:${b.port}${urlPath}`, {
    method,
    headers: init.headers,
    body: init.body,
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  const text = await res.text();
  return { status: res.status, headers: res.headers, text, json: () => JSON.parse(text) };
}

type RawReply = { status: number; text: string };

/**
 * Sends `bytes` bytes of `a` (or `body` when given) through http.request, a chunk at a time. fetch cannot stream a body
 * of a declared length, and body-parser answers a declared length only after the whole body arrived.
 */
function postRaw(
  b: Booted,
  urlPath: string,
  headers: Record<string, string | number>,
  payload: { bytes: number } | { body: Buffer }
): Promise<RawReply> {
  return new Promise((resolve, reject) => {
    let answered = false;
    const req = http.request(
      { host: "127.0.0.1", port: b.port, path: urlPath, method: "POST", headers },
      (res) => {
        const parts: Buffer[] = [];
        res.on("data", (c) => parts.push(c));
        res.on("end", () => ((answered = true), resolve({ status: res.statusCode ?? 0, text: Buffer.concat(parts).toString() })));
      }
    );
    const sentAt = Date.now();
    const timer = setTimeout(() => req.destroy(new Error(`request timed out after ${Date.now() - sentAt} ms`)), REQUEST_TIMEOUT_MS);
    req.on("close", () => {
      clearTimeout(timer);
      if (!answered) reject(new Error(`connection closed without an answer after ${Date.now() - sentAt} ms`));
    });
    // the server may answer 413 and close while the rest is still being written; the answer still arrives
    req.on("error", (e) => ((e as NodeJS.ErrnoException).code === "EPIPE" || (e as NodeJS.ErrnoException).code === "ECONNRESET" ? undefined : reject(e)));
    if ("body" in payload) {
      req.end(payload.body);
      return;
    }
    let left = payload.bytes;
    const write = () => {
      while (left > 0) {
        const piece = left >= CHUNK.length ? CHUNK : CHUNK.subarray(0, left);
        left -= piece.length;
        if (!req.write(piece)) {
          req.once("drain", write);
          return;
        }
      }
      req.end();
    };
    write();
  });
}

beforeAll(() => {
  npmCacheDir = fs.mkdtempSync(path.join(os.tmpdir(), "nodesvc-server-npm-"));
  // controllers/npm.ts fires an un-awaited fs/promises mkdir at every import. Record each call (it still runs
  // for real) so afterAll can wait for exactly those operations instead of guessing a delay.
  originalMkdir = fsPromises.mkdir;
  fsPromises.mkdir = ((...args: Parameters<typeof fsPromises.mkdir>) => {
    const pending = originalMkdir(...args);
    pendingMkdirs.push(pending);
    return pending;
  }) as typeof fsPromises.mkdir;
});

function restoreEnv() {
  for (const k of Object.keys(process.env)) {
    if (!(k in ORIGINAL_ENV)) delete process.env[k];
  }
  Object.assign(process.env, ORIGINAL_ENV);
}

function usePerTestBoot() {
  afterEach(async () => {
    await closeAll();
    restoreEnv();
  });
}

afterEach(() => {
  jest.restoreAllMocks();
});

afterAll(async () => {
  // Removing NPM_CACHE_DIR while an un-awaited import-time mkdir is in flight makes it reject unhandled (ENOENT)
  // and crash the worker. Wait for every recorded mkdir to settle (they run for real), then remove the directory.
  // Limit: only mkdir calls made through fs/promises while this file is running are tracked.
  fsPromises.mkdir = originalMkdir;
  await Promise.allSettled(pendingMkdirs);
  fs.rmSync(npmCacheDir, { recursive: true, force: true });
});

describe("request size limit (parseRequestLimitNoLib)", () => {
  usePerTestBoot();

  const ACCEPTED: [string, string | undefined, number][] = [
    ["unset falls back to 50mb", undefined, FIFTY_MB],
    ["blank falls back to 50mb", "   ", FIFTY_MB],
    ["plain bytes", "52428800", FIFTY_MB],
    ["128kb", "128kb", 128 * KB],
    ["128k", "128k", 128 * KB],
    ["1.5m", "1.5m", 1.5 * MB],
    ["50 m with whitespace", "50 m", FIFTY_MB],
    ["1gb", "1gb", 1024 * MB],
    ["1g", "1g", 1024 * MB],
    ["1t", "1t", 1024 * 1024 * MB],
    ["1tb", "1tb", 1024 * 1024 * MB],
    ["1p", "1p", 1024 * 1024 * 1024 * MB],
    ["300m: the text limit of an encrypted body is cut, the JSON limits are not", "300m", 300 * MB],
    ["10b", "10b", 10],
    ["upper case 2MB", "2MB", 2 * MB],
  ];

  it.each(ACCEPTED)("%s", async (_label, value, expected) => {
    const b = await boot({ [ENV_LIMIT]: value });
    // a JSON request and an encrypted (text) request make the per-request parsers run
    await call(b, "GET", "/nope");
    await call(b, "POST", "/nope", { headers: JSON_HEADERS, body: "{}" });
    await call(b, "POST", "/nope", { headers: TEXT_HEADERS, body: "abc" });
    // express.urlencoded and express.json are built once at import (urlencoded twice: for the evaluation routes, then for all routes);
    // bodyParser.json and bodyParser.text are built per request
    // no parser is given more than one string can hold
    expect(b.limits.urlencoded).toEqual([textLimit(Math.min(RUN_JS_LIMIT, expected)), textLimit(expected)]);
    expect(b.limits.expressJson).toEqual([textLimit(expected)]);
    expect(b.limits.parserJson).toEqual([textLimit(expected), textLimit(expected)]);
    expect(b.limits.parserText).toEqual([textLimit(encryptedLimit(expected))]);
  });

  it.each([
    ["the default limit is capped at 5 MiB", undefined, 50 * MB, RUN_JS_LIMIT],
    ["a configured limit below 5 MiB is kept", "2MB", 2 * MB, 2 * MB],
  ])("the evaluation routes: %s", async (_label, value, global, scoped) => {
    const b = await boot({ [ENV_LIMIT]: value });
    await call(b, "POST", RUN_JS_PATH, { headers: JSON_HEADERS, body: JSON.stringify({ jsCode: "return 1" }) });
    // the parser of the evaluation routes runs first, the global one finds the body already parsed
    expect(b.limits.parserJson).toEqual([scoped, global]);
  });

  const REJECTED: [string, string, string][] = [
    ["zero bytes", "0", "Invalid request size: 0"],
    ["a number too large for a double", "9".repeat(400), "Invalid request size:"],
    ["letters only", "abc", "Invalid LOWCODER_MAX_REQUEST_SIZE"],
    ["an unknown unit", "5xb", "Invalid LOWCODER_MAX_REQUEST_SIZE"],
    ["a zero value with a unit", "0mb", "numeric value"],
    ["a value beyond the safe integer range", "9999999pb", "too large or invalid"],
  ];

  it.each(REJECTED)("import throws for %s", (_label, value, message) => {
    expect(() => load({ [ENV_LIMIT]: value })).toThrow(message);
  });
});



describe("bodies longer than one string can hold", () => {
  usePerTestBoot();

  const report = (what: string, limit: string, sent: string, reply: RawReply, started: number) =>
    console.log(`${what}: limit=${limit} sent=${sent} -> ${reply.status} ${reply.text.slice(0, 80)} in ${Date.now() - started} ms`);

  it("an encrypted body one byte over the string limit is refused, and the service keeps answering", async () => {
    const b = await boot({ [ENV_LIMIT]: "1g" }, { stringLimit: SMALL_STRING_LIMIT });
    const bytes = SMALL_STRING_LIMIT + 1;
    const started = Date.now();
    const reply = await postRaw(b, "/nope", { ...TEXT_HEADERS, "content-length": bytes }, { bytes });
    report("encrypted, declared", "1g", `${bytes}`, reply, started);
    expect(reply.status).toBe(PAYLOAD_TOO_LARGE);
    expect(reply.text).toContain("request entity too large");
    expect((await call(b, "GET", "/")).status).toBe(OK);
  });

  it("a JSON body one byte over the string limit is refused, and the service keeps answering", async () => {
    const b = await boot({ [ENV_LIMIT]: "1g" }, { stringLimit: SMALL_STRING_LIMIT });
    const bytes = SMALL_STRING_LIMIT + 1;
    const started = Date.now();
    const reply = await postRaw(b, "/nope", { ...JSON_HEADERS, "content-length": bytes }, { bytes });
    report("json, declared", "1g", `${bytes}`, reply, started);
    expect(reply.status).toBe(PAYLOAD_TOO_LARGE);
    expect(reply.text).toContain("request entity too large");
    expect((await call(b, "GET", "/")).status).toBe(OK);
  });

  const CHARSETS: [string, string, number][] = [
    ["hex", "text/plain;charset=hex", UNSUPPORTED_MEDIA_TYPE],
    ["base64", "text/plain;charset=base64", UNSUPPORTED_MEDIA_TYPE],
    ["a quoted UTF-16LE", 'text/plain;charset="UTF-16LE"', UNSUPPORTED_MEDIA_TYPE],
    ["the last of repeated charsets (hex)", "text/plain; charset=utf-8; charset=hex", UNSUPPORTED_MEDIA_TYPE],
    ["UTF-8", "text/plain;charset=UTF-8", NOT_FOUND],
    ["utf8", "text/plain;charset=utf8", NOT_FOUND],
    ["no charset", "text/plain", NOT_FOUND],
    ["the last of repeated charsets (utf-8)", "text/plain; charset=hex; charset=utf-8", NOT_FOUND],
    ["a charset inside a quoted value of another parameter", 'text/plain; foo="a;charset=hex"', NOT_FOUND],
    ["a charset parameter without a value (does not parse, body-parser skips the body)", "text/plain; charset", NOT_FOUND],
  ];

  it.each(CHARSETS)("an encrypted body in another charset is refused, as body-parser would read it: %s", async (_label, header, expected) => {
    const b = await boot({ [ENV_LIMIT]: "50mb" });
    const reply = await call(b, "POST", "/nope", {
      headers: { "content-type": header, [ENCRYPTED_HEADER]: "true" },
      body: "abcd",
    });
    console.log(`charset ${header}: ${reply.status} ${reply.text}`);
    expect(reply.status).toBe(expected);
    if (expected === UNSUPPORTED_MEDIA_TYPE) {
      expect(reply.json().message).toContain("unsupported charset");
    }
  });

  it("a request without a body is not refused for its charset", async () => {
    const b = await boot({ [ENV_LIMIT]: "50mb" });
    const reply = await call(b, "GET", "/nope", { headers: { "content-type": "text/plain;charset=hex", [ENCRYPTED_HEADER]: "true" } });
    console.log(`bodyless charset=hex: ${reply.status}`);
    expect(reply.status).toBe(NOT_FOUND);
  });

  it("streamed bodies are cut at the string limit", async () => {
    const b = await boot({ [ENV_LIMIT]: "50mb" }, { stringLimit: SMALL_STRING_LIMIT });
    const twoMiB = 2 * MB;

    const chunkedEncrypted = await postRaw(b, "/nope", { ...TEXT_HEADERS, "transfer-encoding": "chunked" }, { bytes: twoMiB });
    console.log(`chunked encrypted ${twoMiB}: ${chunkedEncrypted.status}`);
    expect(chunkedEncrypted.status).toBe(PAYLOAD_TOO_LARGE);

    const json = Buffer.from(JSON.stringify({ a: "a".repeat(twoMiB) }));
    const gzipped = await postRaw(b, "/nope", { ...JSON_HEADERS, "content-encoding": "gzip" }, { body: zlib.gzipSync(json) });
    console.log(`gzip json inflating to ${json.length}: ${gzipped.status}`);
    expect(gzipped.status).toBe(PAYLOAD_TOO_LARGE);

    const declared = await postRaw(b, "/nope", { ...JSON_HEADERS, "content-length": twoMiB }, { bytes: twoMiB });
    console.log(`declared json ${twoMiB}: ${declared.status}`);
    expect(declared.status).toBe(PAYLOAD_TOO_LARGE);

    const small = await postRaw(b, "/nope", { ...TEXT_HEADERS, "transfer-encoding": "chunked" }, { bytes: MB / 2 });
    console.log(`chunked encrypted ${MB / 2}: ${small.status}`);
    expect(small.status).toBe(NOT_FOUND);
    expect((await call(b, "GET", "/")).status).toBe(OK);
  });

  it("start warns when the encrypted limit is cut", async () => {
    const cut: string[] = [];
    await boot({ [ENV_LIMIT]: "1g" }, { logLines: cut });
    const warnings = cut.filter((line) => JSON.parse(line).level === 40);
    console.log(`1g: ${warnings.join("")}`);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain("LOWCODER_MAX_REQUEST_SIZE");
    expect(warnings[0]).toContain("at least 268,435,412");
    await closeAll();

    const kept: string[] = [];
    await boot({ [ENV_LIMIT]: "50mb" }, { logLines: kept });
    expect(kept.filter((line) => JSON.parse(line).level === 40)).toHaveLength(0);
  });
});
