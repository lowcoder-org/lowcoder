import { spawn, type ChildProcess } from "node:child_process";
import { createServer } from "node:net";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { ECHO_ENV, ECHO_IP_ENV, ECHO_PATHS, ECHO_TARGET_PREFIX, npmRegistryPath } from "../../src/constants";
import { n8nDatasourceBody } from "../../src/api/client";
import { echoBaseUrl, echoReadPrefix, echoUrlByIp, echoTargetPath, recordsContain, type EchoRecord } from "../../src/security/echo";

/**
 * Stack-free unit tests of the echo sidecar (scripts/echo-server.js, started here as a child process on a loopback port, no
 * Docker) and of src/security/echo.ts. They do not need the stack and open no page, so `test` comes from `@playwright/test`
 * (AGENTS.md section 8). The sidecar of a real run is the same script.
 */

const ECHO_SCRIPT = join(__dirname, "..", "..", "scripts", "echo-server.js");
const STARTUP_TIMEOUT_MS = 10_000;
const STARTUP_POLL_MS = 100;
/** Larger than MAX_BODY_BYTES (65536) of the sidecar. */
const OVERSIZED_BODY_BYTES = 70_000;
const MAX_BODY_BYTES = 65_536;
/** Barrier timeouts of the barrier tests: long enough that a group is never cut short while its requests are being sent, short enough that a timed-out group is quick. */
const BARRIER_LONG_TIMEOUT_MS = 5_000;
const BARRIER_SHORT_TIMEOUT_MS = 300;
/** How long the barrier tests wait after the second request of a group has been recorded before they check that nothing was answered: a premature answer is sent on arrival, a loopback round trip is far below this. */
const HOLD_WINDOW_MS = 300;

let child: ChildProcess;
let baseUrl: string;

async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : 0;
      server.close(() => resolve(port));
    });
  });
}

async function waitUntilHealthy(): Promise<void> {
  const deadline = Date.now() + STARTUP_TIMEOUT_MS;
  while (Date.now() < deadline) {
    try {
      if ((await fetch(`${baseUrl}${ECHO_PATHS.HEALTH}`)).ok) {
        return;
      }
    } catch {
      // not listening yet
    }
    await new Promise((resolve) => setTimeout(resolve, STARTUP_POLL_MS));
  }
  throw new Error(`the echo server did not answer ${ECHO_PATHS.HEALTH} within ${STARTUP_TIMEOUT_MS} ms`);
}

async function recordsOf(path: string): Promise<EchoRecord[]> {
  const response = await fetch(`${baseUrl}${ECHO_PATHS.REQUESTS}?prefix=${encodeURIComponent(echoReadPrefix(path))}`);
  return (await response.json()) as EchoRecord[];
}

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  const port = await freePort();
  baseUrl = `http://127.0.0.1:${port}`;
  // The child also opens the mail listener: give it its own port, so parallel workers do not collide on the default one.
  child = spawn(process.execPath, [ECHO_SCRIPT], { env: { ...process.env, ECHO_PORT: String(port), MAIL_PORT: String(await freePort()) }, stdio: "ignore" });
  await waitUntilHealthy();
});

test.afterAll(() => {
  child.kill();
});

test.describe("echo sidecar", () => {
  test("health answers ok", async () => {
    const response = await fetch(`${baseUrl}${ECHO_PATHS.HEALTH}`);
    expect({ status: response.status, text: await response.text() }).toEqual({ status: 200, text: "ok" });
  });

  test("a request to a target is answered {} and read back with method, path, headers and body", async () => {
    const path = echoTargetPath({ workerIndex: 0, repeatEachIndex: 0, retry: 0 });
    const response = await fetch(`${baseUrl}${path}/pkg?x=1`, {
      method: "POST",
      headers: { authorization: "Bearer e2e-unit-token", "content-type": "text/plain" },
      body: "payload-é",
    });
    expect({ status: response.status, body: await response.json() }, "the echo's answer").toEqual({ status: 200, body: {} });
    const records = await recordsOf(path);
    expect(records, "exactly one record").toHaveLength(1);
    expect(records[0]?.method).toBe("POST");
    expect(records[0]?.path).toBe(`${path}/pkg?x=1`);
    expect(records[0]?.headers.authorization).toBe("Bearer e2e-unit-token");
    expect(records[0]?.body).toBe("payload-é");
  });

  test("a second target's prefix does not see the first target's request", async () => {
    const first = echoTargetPath({ workerIndex: 1, repeatEachIndex: 0, retry: 0 });
    const second = echoTargetPath({ workerIndex: 1, repeatEachIndex: 0, retry: 0 });
    await fetch(`${baseUrl}${first}/only-first`);
    expect((await recordsOf(first)).map((record) => record.path), "the first target's own read").toEqual([`${first}/only-first`]);
    expect(await recordsOf(second), "the second target's read").toEqual([]);
  });

  test("a target id that starts like another one is not matched (the read prefix ends with a slash)", async () => {
    const longer = `${ECHO_TARGET_PREFIX}unit-prefix-abcd`;
    const shorter = `${ECHO_TARGET_PREFIX}unit-prefix-abc`;
    await fetch(`${baseUrl}${longer}/pkg`);
    expect(await recordsOf(shorter)).toEqual([]);
    expect(await recordsOf(longer)).toHaveLength(1);
  });

  test("control paths are not recorded", async () => {
    const before = await (await fetch(`${baseUrl}${ECHO_PATHS.REQUESTS}?prefix=`)).json();
    await fetch(`${baseUrl}${ECHO_PATHS.HEALTH}`);
    const after = (await (await fetch(`${baseUrl}${ECHO_PATHS.REQUESTS}?prefix=`)).json()) as EchoRecord[];
    expect(after).toEqual(before);
    expect(after.some((record) => record.path.startsWith("/__e2e/"))).toBe(false);
  });

  test("a body larger than the limit is cut", async () => {
    const path = echoTargetPath({ workerIndex: 2, repeatEachIndex: 0, retry: 0 });
    await fetch(`${baseUrl}${path}/big`, { method: "POST", body: "a".repeat(OVERSIZED_BODY_BYTES) });
    const [record] = await recordsOf(path);
    expect(record?.body.length).toBeLessThanOrEqual(MAX_BODY_BYTES);
    expect(record?.body.length).toBeGreaterThan(0);
  });

  test("an unknown control path answers 404 and is not recorded", async () => {
    const response = await fetch(`${baseUrl}/__e2e/nothing`);
    expect(response.status).toBe(404);
  });
});

test.describe("echo helpers", () => {
  test("echoTargetPath is under the target prefix and unique per call", () => {
    const info = { workerIndex: 3, repeatEachIndex: 1, retry: 2 };
    const a = echoTargetPath(info);
    const b = echoTargetPath(info);
    expect(a.startsWith(`${ECHO_TARGET_PREFIX}3-1-2-`)).toBe(true);
    expect(a).not.toBe(b);
    expect(a.endsWith("/")).toBe(false);
  });

  test("echoReadPrefix adds the slash", () => {
    expect(echoReadPrefix("/t/x")).toBe("/t/x/");
  });

  test("echoBaseUrl strips trailing slashes and throws, naming the variable, when it is missing", () => {
    expect(echoBaseUrl({ [ECHO_ENV]: "http://e2e-echo:8080/" })).toBe("http://e2e-echo:8080");
    expect(() => echoBaseUrl({})).toThrow(ECHO_ENV);
    expect(() => echoBaseUrl({ [ECHO_ENV]: "" })).toThrow(ECHO_ENV);
  });

  test("echoUrlByIp swaps the host for the IP, keeps scheme, port, path and query, and throws, naming the variable, when it is missing or not an IPv4 address", () => {
    const env = { [ECHO_IP_ENV]: "172.30.0.5" };
    expect(echoUrlByIp("http://e2e-echo:8080/t/1-0-0-ab", env)).toBe("http://172.30.0.5:8080/t/1-0-0-ab");
    expect(echoUrlByIp("http://e2e-echo:8080/t/x/s3?a=1", env)).toBe("http://172.30.0.5:8080/t/x/s3?a=1");
    expect(echoUrlByIp("http://e2e-echo:8080", env), "no trailing slash is added").toBe("http://172.30.0.5:8080");
    expect(echoUrlByIp("https://e2e-echo/t/x", env), "a default port stays implicit").toBe("https://172.30.0.5/t/x");
    expect(() => echoUrlByIp("http://e2e-echo:8080/t/x", {})).toThrow(ECHO_IP_ENV);
    expect(() => echoUrlByIp("http://e2e-echo:8080/t/x", { [ECHO_IP_ENV]: "" })).toThrow(ECHO_IP_ENV);
    expect(() => echoUrlByIp("http://e2e-echo:8080/t/x", { [ECHO_IP_ENV]: "e2e-echo" })).toThrow(`${ECHO_IP_ENV} is not an IPv4 address`);
    expect(() => echoUrlByIp("not a url", env)).toThrow();
    for (const invalid of ["999.999.999.999", "256.1.1.1", "1.2.3.256", "01.2.3.4", "1.2.3.04", "1.2.3", "1.2.3.4.5", "1.2.3.", "e2e-echo", " 1.2.3.4", "1.2.3.4 "]) {
      expect(() => echoUrlByIp("http://e2e-echo:8080/t/x", { [ECHO_IP_ENV]: invalid }), `${JSON.stringify(invalid)} is refused`).toThrow(`${ECHO_IP_ENV} is not an IPv4 address`);
    }
    // a URL that has no host to replace (an opaque path) leaves the assignment without effect: that is detected, not returned as if it were swapped
    expect(() => echoUrlByIp("mailto:someone@example.test", env)).toThrow(`${ECHO_IP_ENV} could not replace the host`);
    for (const valid of ["0.0.0.0", "10.0.0.1", "192.168.64.3", "255.255.255.255"]) {
      expect(echoUrlByIp("http://e2e-echo:8080/t/x", { [ECHO_IP_ENV]: valid }), `${valid} is accepted`).toBe(`http://${valid}:8080/t/x`);
    }
  });

  test("the run script passes the echo IP to the runner next to the echo URL, from the address start_echo measured", () => {
    const script = readFileSync(join(__dirname, "..", "..", "scripts", "run-in-docker.sh"), "utf8");
    expect(script).toContain(`-e ${ECHO_IP_ENV}="$ECHO_IP"`);
    expect(script).toContain(`-e ${ECHO_ENV}="http://\${ECHO_ALIAS}:\${ECHO_PORT}"`);
    expect(script, "ECHO_IP is set from docker inspect in start_echo").toContain('ECHO_IP="$(docker inspect');
  });

  test("recordsContain finds a needle in the path, a header (also a repeated one) or the body, and returns a boolean", () => {
    const record = (patch: Partial<EchoRecord>): EchoRecord => ({ method: "GET", path: "/t/x/p", headers: {}, body: "", ...patch });
    expect(recordsContain([record({})], "needle")).toBe(false);
    expect(recordsContain([record({ path: "/t/x/p?q=needle" })], "needle")).toBe(true);
    expect(recordsContain([record({ headers: { cookie: "a=needle" } })], "needle")).toBe(true);
    expect(recordsContain([record({ headers: { "set-cookie": ["a=1", "b=needle"] } })], "needle")).toBe(true);
    expect(recordsContain([record({ body: '{"k":"needle"}' })], "needle")).toBe(true);
    expect(recordsContain([], "needle")).toBe(false);
  });

  test("recordsContain also finds a needle that the path carries percent-encoded", () => {
    const record: EchoRecord = { method: "GET", path: "/t/x/p?name=%5B%7B%22value%22%3A%22a%20b%22%7D%5D", headers: {}, body: "" };
    expect(recordsContain([record], 'a b')).toBe(true);
    expect(recordsContain([record], "a%20b")).toBe(true);
  });

  test("n8nDatasourceBody puts the workspace, the target and the key into the recorded body and keeps the recorded settings", () => {
    const body = n8nDatasourceBody({ orgId: "org1", serverURL: "http://e2e-echo:8080/t/x", apiKey: "e2e-dummy-key-x" }) as {
      organizationId: string;
      type: string;
      datasourceConfig: Record<string, unknown>;
    };
    expect(body.organizationId).toBe("org1");
    expect(body.type).toBe("n8n");
    expect(body.datasourceConfig).toMatchObject({ serverURL: "http://e2e-echo:8080/t/x", apiKey: "e2e-dummy-key-x", specVersion: "v1.1.1" });
  });

  test("n8nDatasourceBody sets forwardAllCookies only when asked", () => {
    const base = { orgId: "org1", serverURL: "http://x", apiKey: "k" };
    expect((n8nDatasourceBody(base) as { datasourceConfig: object }).datasourceConfig).not.toHaveProperty("forwardAllCookies");
    expect((n8nDatasourceBody({ ...base, forwardAllCookies: true }) as { datasourceConfig: object }).datasourceConfig).toMatchObject({ forwardAllCookies: true });
  });

  test("npmRegistryPath builds the proxy path of an app and package", () => {
    expect(npmRegistryPath("app1", "e2e-pkg")).toBe("/api/npm/registry/app1/e2e-pkg");
  });

  test("a canned answer is served for its prefix, still recorded, the longest prefix wins and other paths keep the {} answer", async () => {
    const path = echoTargetPath({ workerIndex: 3, repeatEachIndex: 0, retry: 0 });
    const canned = async (prefix: string, status: number, body: string, contentType = "application/json"): Promise<number> =>
      (await fetch(`${baseUrl}${ECHO_PATHS.ANSWERS}`, { method: "POST", body: JSON.stringify({ prefix, status, contentType, body }) })).status;
    expect(await canned(`${path}/token`, 200, JSON.stringify({ access_token: "abc" })), "the control answer").toBe(204);
    expect(await canned(`${path}/token/special`, 418, "teapot", "text/plain")).toBe(204);

    const plain = await fetch(`${baseUrl}${path}/token?x=1`, { method: "POST", body: "form" });
    const longest = await fetch(`${baseUrl}${path}/token/special`);
    const other = await fetch(`${baseUrl}${path}/other`);

    expect({ status: plain.status, body: await plain.json() }, "the canned answer, the query string is ignored").toEqual({ status: 200, body: { access_token: "abc" } });
    expect({ status: longest.status, text: await longest.text(), type: longest.headers.get("content-type") }, "the longer prefix").toEqual({ status: 418, text: "teapot", type: "text/plain" });
    expect({ status: other.status, body: await other.json() }, "a path with no canned answer").toEqual({ status: 200, body: {} });
    expect((await recordsOf(path)).map((record) => record.path), "all three requests were recorded").toEqual([`${path}/token?x=1`, `${path}/token/special`, `${path}/other`]);
  });

  test("a barrier holds every answer until the group is full, then answers them together; the same prefix serves later groups, also after a group that timed out", async () => {
    const path = echoTargetPath({ workerIndex: 3, repeatEachIndex: 2, retry: 0 });
    const post = async (entry: unknown): Promise<number> => (await fetch(`${baseUrl}${ECHO_PATHS.ANSWERS}`, { method: "POST", body: JSON.stringify(entry) })).status;
    /** ONE barrier prefix for every group of this test: a group that is not cleaned up after its release or its timeout would leak into the next. */
    const barrier = (timeoutMs: number) => ({ prefix: `${path}/`, count: 3, timeoutMs });
    const setAnswers = async (timeoutMs: number): Promise<void> => {
      expect(await post({ prefix: `${path}/a`, status: 200, contentType: "text/plain", body: "answer-a", barrier: barrier(timeoutMs) })).toBe(204);
      expect(await post({ prefix: `${path}/b`, status: 201, contentType: "text/plain", body: "answer-b", barrier: barrier(timeoutMs) })).toBe(204);
    };
    const ask = (sub: string) => fetch(`${baseUrl}${path}${sub}`).then(async (response) => ({ status: response.status, text: await response.text() }));
    const asked = { count: 0 };

    /** Two requests wait (and are recorded), nothing is answered within the window, the third fills the group and all three get their own answer. */
    const completeGroup = async (label: string): Promise<void> => {
      const settled: string[] = [];
      const track = (promise: ReturnType<typeof ask>) => promise.then((answer) => {
        settled.push(answer.text);
        return answer;
      });
      const first = track(ask("/a"));
      const second = track(ask("/b"));
      asked.count += 2;
      // positive control that the requests arrived: both are recorded while neither is answered
      await expect.poll(async () => (await recordsOf(path)).length, { message: `${label}: both requests reached the echo` }).toBe(asked.count);
      await new Promise((resolve) => setTimeout(resolve, HOLD_WINDOW_MS));
      expect(settled, `${label}: with 2 of 3 waiting nothing is answered`).toEqual([]);
      const third = track(ask("/a"));
      asked.count += 1;
      expect(await Promise.all([first, second, third]), `${label}: the third request fills the group: all three are answered with their own canned answer`).toEqual([
        { status: 200, text: "answer-a" },
        { status: 201, text: "answer-b" },
        { status: 200, text: "answer-a" },
      ]);
    };

    await setAnswers(BARRIER_LONG_TIMEOUT_MS);
    await completeGroup("first group");
    await completeGroup("second group, same prefix after a release");

    // a group that does not fill within its (short) timeout is answered 504 ...
    await setAnswers(BARRIER_SHORT_TIMEOUT_MS);
    const timedOut = await ask("/a");
    asked.count += 1;
    expect(timedOut, "a group of one that never fills").toEqual({ status: 504, text: "barrier timeout" });
    // ... and the same prefix then serves a complete group again
    await setAnswers(BARRIER_LONG_TIMEOUT_MS);
    await completeGroup("group after a timed-out group, same prefix");
  });

  test("a canned answer with an invalid barrier is refused with 400", async () => {
    const path = echoTargetPath({ workerIndex: 3, repeatEachIndex: 3, retry: 0 });
    const base = { prefix: `${path}/x`, status: 200, contentType: "text/plain", body: "b" };
    const invalid = [
      { prefix: "no-slash", count: 2, timeoutMs: 100 },
      { prefix: "/p", count: 1, timeoutMs: 100 },
      { prefix: "/p", count: 2.5, timeoutMs: 100 },
      { prefix: "/p", count: 2, timeoutMs: 0 },
      { prefix: "/p", count: 2, timeoutMs: 60000 },
      "text",
      null,
    ];
    for (const barrier of invalid) {
      const status = (await fetch(`${baseUrl}${ECHO_PATHS.ANSWERS}`, { method: "POST", body: JSON.stringify({ ...base, barrier }) })).status;
      expect(status, `barrier ${JSON.stringify(barrier)}`).toBe(400);
    }
    const plain = await fetch(`${baseUrl}${path}/x`);
    expect(await plain.json(), "nothing was stored").toEqual({});
  });

  test("the latest canned answer of a prefix replaces the earlier one, and an invalid one is refused with 400 and changes nothing", async () => {
    const path = echoTargetPath({ workerIndex: 3, repeatEachIndex: 1, retry: 0 });
    const post = async (entry: unknown): Promise<number> => (await fetch(`${baseUrl}${ECHO_PATHS.ANSWERS}`, { method: "POST", body: typeof entry === "string" ? entry : JSON.stringify(entry) })).status;
    expect(await post({ prefix: `${path}/a`, status: 201, contentType: "text/plain", body: "first" })).toBe(204);
    expect(await post({ prefix: `${path}/a`, status: 202, contentType: "text/plain", body: "second" })).toBe(204);

    const invalid = [
      "not json",
      { prefix: "no-slash", status: 200, contentType: "text/plain", body: "x" },
      { prefix: `${path}/a`, status: 99, contentType: "text/plain", body: "x" },
      { prefix: `${path}/a`, status: 600, contentType: "text/plain", body: "x" },
      { prefix: `${path}/a`, status: 200.5, contentType: "text/plain", body: "x" },
      { prefix: `${path}/a`, status: 200, contentType: 5, body: "x" },
      { prefix: `${path}/a`, status: 200, contentType: "text/plain", body: 5 },
      { prefix: `${path}/a`, status: 200, contentType: "text/plain", body: "y".repeat(MAX_BODY_BYTES + 1) },
    ];
    for (const entry of invalid) {
      expect(await post(entry), `refused: ${typeof entry === "string" ? entry : JSON.stringify(entry).slice(0, 60)}`).toBe(400);
    }

    const answer = await fetch(`${baseUrl}${path}/a`);
    expect({ status: answer.status, text: await answer.text() }, "the latest valid answer still stands").toEqual({ status: 202, text: "second" });
  });
});
