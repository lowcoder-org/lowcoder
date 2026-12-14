import { createPrivateKey } from "node:crypto";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import {
  createDatasourceRaw,
  datasourceDetailRaw,
  datasourceInfoRaw,
  listAppDatasourcesRaw,
  listDatasourcesRaw,
  restDatasourceBody,
  setPasswordRaw,
  updateDatasourceRaw,
  type RawAnswer,
} from "../../src/api/client";
import {
  API_PATHS,
  API_ROUTE_PREFIXES,
  DATASOURCE_INFO_PARAM,
  SNOWFLAKE_AUTH_TYPES,
  USER_SET_PASSWORD_BODY_FIELD,
  USER_SET_PASSWORD_PARAM,
  datasourceInfoPath,
  datasourcePath,
  datasourcesByAppPath,
} from "../../src/constants";
import {
  SEARCH_MAX_DEPTH,
  SEARCH_MAX_NODES,
  REJECTION_LOG_PREFIX,
  UNREADABLE_ARGUMENT,
  captureConsole,
  consoleMessageText,
  installRejectionLogger,
  serializeForSearch,
  type ReadableConsoleMessage,
} from "../../src/datasource/console-capture";
import {
  POSTGRES_SECRET_EXT_PARAM,
  REST_SECRET_NAMES,
  configOfRow,
  listedRows,
  postgresSecretExtParams,
  restSecretConfig,
  rowOfName,
  rowTextOf,
  secretMarkers,
  successfulRows,
} from "../../src/datasource/secret-config";
import {
  generateEncryptedRsaPrivateKeyPem,
  generateRsaPrivateKeyPem,
  isPkcs8Pem,
  pemBodyProbe,
  snowflakeDatasourceBody,
} from "../../src/datasource/snowflake";

/** Unit tests of the helpers of the data source secret tests. No stack: a stub request context and a stub page stand in. */

const ECHO_URL = "http://e2e-echo:8080/t/unit";
const ORG_ID = "org-1";
const DATASOURCE_ID = "5f0000000000000000000001";
const OTHER_ID = "5f0000000000000000000002";
const KEY_PASSPHRASE = "e2e passphrase with spaces";
const OK_BODY = JSON.stringify({ code: 1, data: [] });

interface Sent {
  method: string;
  path: string;
  data: unknown;
  params: Record<string, unknown> | undefined;
  headers: Record<string, string> | undefined;
}

/** A request context that records what `apiRaw` sends and answers `{ code: 1, data: [] }`. */
function stubRequest(): { request: APIRequestContext; sent: Sent[] } {
  const sent: Sent[] = [];
  const request = {
    fetch: async (path: string, options: { method: string; data?: unknown; params?: Record<string, unknown>; headers?: Record<string, string> }) => {
      sent.push({ method: options.method, path, data: options.data, params: options.params, headers: options.headers });
      return { status: () => 200, text: async () => OK_BODY, headers: () => ({}) };
    },
  } as unknown as APIRequestContext;
  return { request, sent };
}

function answerOf(data: unknown): RawAnswer {
  const body = JSON.stringify({ code: 1, data });
  return { status: 200, code: 1, body, json: JSON.parse(body), headers: {} };
}

test.describe("data source secret helpers: markers and configs", () => {
  test("secretMarkers gives six distinct, fresh markers of the form e2e-secret-<place>-<hex>", () => {
    const first = secretMarkers();
    const second = secretMarkers();

    const values = Object.values(first);
    expect(values, "six places").toHaveLength(6);
    expect(new Set(values).size, "no two markers of one test are equal").toBe(6);
    for (const value of values) {
      expect(value).toMatch(/^e2e-secret-[a-z]+-[0-9a-f]{8}$/);
    }
    expect(Object.values(second).filter((value) => values.includes(value)), "nothing is shared with another call").toEqual([]);
  });

  test("restSecretConfig puts one marker in the headers, parameters, body and extra body and keeps the url", () => {
    const markers = secretMarkers();

    const config = restSecretConfig(ECHO_URL, markers);

    expect(config).toEqual({
      url: ECHO_URL,
      headers: [{ key: REST_SECRET_NAMES.HEADER, value: markers.header }],
      params: [{ key: REST_SECRET_NAMES.PARAM, value: markers.param }],
      body: markers.body,
      bodyFormData: [{ key: REST_SECRET_NAMES.FORM_DATA, value: markers.formData }],
    });
    expect(restDatasourceBody({ orgId: ORG_ID, name: "n", config }), "the create body").toEqual({ name: "n", type: "restApi", organizationId: ORG_ID, datasourceConfig: config });
  });

  test("postgresSecretExtParams names the marker under a real driver property", () => {
    const markers = secretMarkers();

    expect(postgresSecretExtParams(markers)).toEqual({ [POSTGRES_SECRET_EXT_PARAM]: markers.extParam });
    expect(POSTGRES_SECRET_EXT_PARAM, "a pgjdbc property, so the data source still connects").toBe("ApplicationName");
  });

  test("listedRows and rowTextOf read the rows of a list answer and find a data source by its id as text", () => {
    const answer = answerOf([
      { datasource: { id: DATASOURCE_ID, name: "one" }, edit: true },
      { datasource: { id: OTHER_ID, name: "two" }, edit: false },
    ]);

    expect(listedRows(answer), "two rows").toHaveLength(2);
    expect(rowTextOf(answer, OTHER_ID), "the row of the second data source").toContain('"name":"two"');
    expect(rowTextOf(answer, OTHER_ID), "and only that row").not.toContain(DATASOURCE_ID);
    expect(rowTextOf(answer, "5f00000000000000000000ff"), "a data source that is not listed").toBeUndefined();
    expect(listedRows({ status: 401, code: 5001, body: "{}", json: { code: 5001 }, headers: {} }), "a denial lists nothing").toEqual([]);
    expect(listedRows({ status: 200, code: undefined, body: "x", json: undefined, headers: {} }), "a body that is no JSON lists nothing").toEqual([]);
  });

  test("rowTextOf compares the datasource id exactly: another data source that mentions the id is not the row", () => {
    const answer = answerOf([
      { datasource: { id: OTHER_ID, name: `mentions ${DATASOURCE_ID}`, datasourceConfig: { note: DATASOURCE_ID } }, edit: true },
      { datasource: { id: DATASOURCE_ID, name: "the one" }, edit: false },
    ]);

    expect(rowTextOf(answer, DATASOURCE_ID), "the row whose datasource.id it is").toContain('"name":"the one"');
    expect(rowTextOf(answerOf([{ datasource: { id: OTHER_ID, name: `mentions ${DATASOURCE_ID}`, datasourceConfig: { note: DATASOURCE_ID } }, edit: true }]), DATASOURCE_ID), "a row that only mentions the id is not it").toBeUndefined();
    expect(rowOfName(answer, "the one"), "the row by exact name").toBeDefined();
    expect(rowOfName(answer, "the"), "a part of a name is not a match").toBeUndefined();
    expect(configOfRow({ datasource: { datasourceConfig: {} } }), "an empty config map").toEqual({});
    expect(configOfRow({ datasource: { datasourceConfig: null } }), "a null config").toBeUndefined();
  });

  test("successfulRows returns the rows of a successful list and throws, without the body, for a denial or a broken list", () => {
    expect(successfulRows(answerOf([{ datasource: { id: OTHER_ID } }]), "list"), "a successful list").toHaveLength(1);
    const denial: RawAnswer = { status: 401, code: 5001, body: "secret-in-the-body", json: { code: 5001 }, headers: {} };
    expect(() => successfulRows(denial, "list"), "a denial").toThrow(/not a successful list envelope \(status 401/);
    expect(() => successfulRows({ ...answerOf([]), json: { code: 1, data: {} } }, "list"), "data that is no array").toThrow(/data is object/);
    let message = "";
    try {
      successfulRows(denial, "list");
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message.includes("secret-in-the-body"), "the diagnostic does not repeat the body").toBe(false);
  });
});

test.describe("data source secret helpers: raw calls", () => {
  test("the list, detail, create and update calls go to the routes the server serves", async () => {
    const { request, sent } = stubRequest();

    await listDatasourcesRaw(request, ORG_ID);
    await listAppDatasourcesRaw(request, "app-1");
    await datasourceDetailRaw(request, DATASOURCE_ID);
    await createDatasourceRaw(request, { name: "n" }, { "Accept-Language": "zh" });
    await updateDatasourceRaw(request, DATASOURCE_ID, { name: "m" });

    expect(sent).toEqual([
      { method: "GET", path: "/api/datasources/listByOrg", data: undefined, params: { orgId: ORG_ID }, headers: undefined },
      { method: "GET", path: datasourcesByAppPath(), data: undefined, params: { appId: "app-1" }, headers: undefined },
      { method: "GET", path: datasourcePath(DATASOURCE_ID), data: undefined, params: undefined, headers: undefined },
      { method: "POST", path: API_PATHS.DATASOURCES, data: { name: "n" }, params: undefined, headers: { "Accept-Language": "zh" } },
      { method: "PUT", path: datasourcePath(DATASOURCE_ID), data: { name: "m" }, params: undefined, headers: undefined },
    ]);
  });

  test("datasourceInfoRaw asks both route families, sends the id as given and sends no parameter for undefined", async () => {
    const { request, sent } = stubRequest();

    await datasourceInfoRaw(request, DATASOURCE_ID);
    await datasourceInfoRaw(request, " ", API_ROUTE_PREFIXES.V1);
    await datasourceInfoRaw(request, undefined);

    expect(sent.map((call) => [call.method, call.path, call.params])).toEqual([
      ["GET", "/api/datasources/info", { [DATASOURCE_INFO_PARAM]: DATASOURCE_ID }],
      ["GET", "/api/v1/datasources/info", { [DATASOURCE_INFO_PARAM]: " " }],
      ["GET", "/api/datasources/info", undefined],
    ]);
    expect(datasourceInfoPath(API_ROUTE_PREFIXES.V1), "the second family").toBe("/api/v1/datasources/info");
  });

  test("setPasswordRaw puts the password in the body, in the deprecated query parameter, in both or in neither", async () => {
    const { request, sent } = stubRequest();

    await setPasswordRaw(request, { body: "b" });
    await setPasswordRaw(request, { query: "q" });
    await setPasswordRaw(request, { body: "", query: "q" });
    await setPasswordRaw(request, {});

    expect(sent.map((call) => [call.method, call.path, call.data, call.params])).toEqual([
      ["POST", API_PATHS.USER_PASSWORD, { [USER_SET_PASSWORD_BODY_FIELD]: "b" }, undefined],
      ["POST", API_PATHS.USER_PASSWORD, undefined, { [USER_SET_PASSWORD_PARAM]: "q" }],
      ["POST", API_PATHS.USER_PASSWORD, { [USER_SET_PASSWORD_BODY_FIELD]: "" }, { [USER_SET_PASSWORD_PARAM]: "q" }],
      ["POST", API_PATHS.USER_PASSWORD, undefined, undefined],
    ]);
  });
});

test.describe("data source secret helpers: Snowflake keys", () => {
  test("generateRsaPrivateKeyPem is a fresh, multi-line, unencrypted PKCS#8 RSA key", () => {
    const first = generateRsaPrivateKeyPem();
    const second = generateRsaPrivateKeyPem();

    expect(first.startsWith("-----BEGIN PRIVATE KEY-----\n"), "the header the form's placeholder shows").toBe(true);
    expect(first.trim().split("\n").length, "several lines").toBeGreaterThan(3);
    expect(isPkcs8Pem(first)).toBe(true);
    expect(createPrivateKey(first).asymmetricKeyType, "an RSA key Node can read without a passphrase").toBe("rsa");
    expect(second === first, "a new key on every call").toBe(false);
  });

  test("generateEncryptedRsaPrivateKeyPem needs its passphrase", () => {
    const pem = generateEncryptedRsaPrivateKeyPem(KEY_PASSPHRASE);

    expect(pem.startsWith("-----BEGIN ENCRYPTED PRIVATE KEY-----\n")).toBe(true);
    expect(isPkcs8Pem(pem)).toBe(true);
    expect(createPrivateKey({ key: pem, passphrase: KEY_PASSPHRASE }).asymmetricKeyType, "the passphrase opens it").toBe("rsa");
    expect(() => createPrivateKey({ key: pem, passphrase: "wrong" }), "another passphrase does not").toThrow();
    expect(() => createPrivateKey(pem), "no passphrase does not").toThrow();
  });

  test("isPkcs8Pem refuses text that is not a whole PKCS#8 PEM", () => {
    const pem = generateRsaPrivateKeyPem();

    expect(isPkcs8Pem(pem.replace("END PRIVATE KEY", "END PUBLIC KEY"))).toBe(false);
    expect(isPkcs8Pem("-----BEGIN PRIVATE KEY-----\n-----END PRIVATE KEY-----")).toBe(false);
    expect(isPkcs8Pem("not a key")).toBe(false);
  });

  test("pemBodyProbe is a body line of the key and is found in a copy of the key only", () => {
    const pem = generateRsaPrivateKeyPem();

    const probe = pemBodyProbe(pem);

    expect(pem.includes(probe), "a line of this key").toBe(true);
    expect(probe.length, "long enough to be found nowhere by accident").toBeGreaterThanOrEqual(32);
    expect(generateRsaPrivateKeyPem().includes(probe), "not of another key").toBe(false);
    expect(() => pemBodyProbe("-----BEGIN PRIVATE KEY-----\nab\n-----END PRIVATE KEY-----"), "a key without a long body line").toThrow(/long enough/);
  });

  test("snowflakeDatasourceBody carries the mode, the key and the passphrase only when given", () => {
    const keyBody = snowflakeDatasourceBody({
      orgId: ORG_ID,
      name: "sf",
      config: { host: "acct", database: "db", username: "u", authType: SNOWFLAKE_AUTH_TYPES.KEY_PAIR, privateKey: "K", privateKeyPassphrase: "P", extParams: { warehouse: "w" } },
    });
    const passwordBody = snowflakeDatasourceBody({
      orgId: ORG_ID,
      name: "sf",
      config: { host: "acct", database: "db", username: "u", authType: SNOWFLAKE_AUTH_TYPES.PASSWORD, password: "pw" },
    });

    expect(keyBody).toEqual({
      name: "sf",
      type: "snowflake",
      organizationId: ORG_ID,
      datasourceConfig: { host: "acct", database: "db", username: "u", authType: "KEY_PAIR", privateKey: "K", privateKeyPassphrase: "P", extParams: { warehouse: "w" } },
    });
    expect((passwordBody as { datasourceConfig: object }).datasourceConfig).toEqual({ host: "acct", database: "db", username: "u", authType: "PASSWORD", password: "pw", extParams: {} });
  });
});

test.describe("data source secret helpers: console capture", () => {
  test("serializeForSearch reads strings and names, including the members of an Error and a request held by a cycle", () => {
    const failure = new Error("Request failed with status code 502") as Error & { config?: unknown; request?: unknown };
    const config = { data: '{"password":"hidden-in-the-body"}', headers: { Authorization: "Bearer hidden-in-a-header" } };
    failure.config = config;
    failure.request = { responseURL: "http://x/y", failure };

    const text = serializeForSearch(failure);

    expect(text, "the error's own message").toContain("Request failed with status code 502");
    expect(text, "the body of the request it carries").toContain("hidden-in-the-body");
    expect(text, "a header of that request").toContain("hidden-in-a-header");
    expect(text, "property names too").toContain("responseURL");
    expect(text, "a non-enumerable member: the stack names this file").toContain("datasource-secret-helpers.spec");
  });

  test("serializeForSearch skips null, functions and symbols, stringifies numbers, and survives a getter that throws", () => {
    const value = {
      none: null,
      call: () => "function-result",
      symbol: Symbol("s"),
      count: 42,
      get broken(): string {
        throw new Error("getter failed");
      },
    };

    const text = serializeForSearch(value);

    expect(text).toContain("42");
    expect(text).toContain("broken");
    expect(text, "a function is never called").not.toContain("function-result");
    expect(text, "the failing getter stops nothing").not.toContain("getter failed");
  });

  test("serializeForSearch stops at the depth and the node budget its page copy uses", () => {
    /** An object whose holder of the leaf text sits `levels` objects below the root. */
    const holderAt = (levels: number): Record<string, unknown> => {
      let chain: Record<string, unknown> = { leaf: "reached-at-the-bottom" };
      for (let level = 0; level < levels; level += 1) {
        chain = { next: chain };
      }
      return chain;
    };
    const wide: Record<string, string> = {};
    for (let index = 0; index < SEARCH_MAX_NODES + 10; index += 1) {
      wide[`k${index}`] = `v${index}`;
    }

    expect(serializeForSearch(holderAt(SEARCH_MAX_DEPTH)), "an object at SEARCH_MAX_DEPTH is read").toContain("reached-at-the-bottom");
    expect(serializeForSearch(holderAt(SEARCH_MAX_DEPTH + 1)), "one level deeper is not followed").not.toContain("reached-at-the-bottom");
    const lines = serializeForSearch(wide).split("\n").length;
    expect(lines, "the node budget bounds the output (two lines per node at most)").toBeLessThanOrEqual(SEARCH_MAX_NODES * 2 + 1);
    expect(lines, "and a wide object is read up to it").toBeGreaterThan(SEARCH_MAX_NODES);
  });

  test("consoleMessageText joins the level, the text and every flattened argument, and a failing argument is marked unreadable", async () => {
    const message: ReadableConsoleMessage = {
      type: () => "error",
      text: () => "create datasource error:  JSHandle@object",
      args: () => [
        { evaluate: async (fn) => fn({ message: "read-from-the-object" }) as never },
        { evaluate: async () => Promise.reject(new Error("handle disposed")) },
      ],
    };

    const text = await consoleMessageText(message);

    expect(text.split("\n")[0], "the level").toBe("error");
    expect(text).toContain("create datasource error:");
    expect(text, "the object behind the JSHandle").toContain("read-from-the-object");
    expect(text, "the failing argument leaves the unreadable marker, not an empty string").toContain(UNREADABLE_ARGUMENT);
    expect(text.includes("handle disposed"), "and nothing of its error").toBe(false);
  });

  test("captureConsole reads console messages and page errors logged after it started, and answers as booleans", async () => {
    const handlers = new Map<string, (event: never) => void>();
    const injected: unknown[] = [];
    const page = {
      on: (name: string, handler: (event: never) => void) => handlers.set(name, handler),
      addInitScript: async (script: unknown) => {
        injected.push(script);
      },
    } as unknown as Page;
    const capture = captureConsole(page);
    expect(await capture.includes("late-secret"), "before: nothing logged").toBe(false);

    const log: ReadableConsoleMessage = { type: () => "log", text: () => "plain", args: () => [{ evaluate: async (fn) => fn({ late: "late-secret" }) as never }] };
    handlers.get("console")?.(log as never);
    handlers.get("pageerror")?.(Object.assign(new Error("boom"), { stack: "stack-line" }) as never);

    expect(await capture.includes("late-secret"), "after: the object argument is searched").toBe(true);
    expect(await capture.includes("boom"), "and the uncaught error").toBe(true);
    expect(await capture.includes("never-logged"), "and an absent text is absent").toBe(false);
    expect((await capture.texts()).length, "two messages").toBe(2);
    expect(injected, "the rejection logger was added to the page's init scripts").toEqual([installRejectionLogger]);
  });

  test("includes throws instead of answering false when an argument was unreadable and nothing matched", async () => {
    const handlers = new Map<string, (event: never) => void>();
    const page = {
      on: (name: string, handler: (event: never) => void) => handlers.set(name, handler),
      addInitScript: async () => undefined,
    } as unknown as Page;
    const capture = captureConsole(page);
    const unreadable: ReadableConsoleMessage = { type: () => "error", text: () => "create datasource error", args: () => [{ evaluate: async () => Promise.reject(new Error("handle disposed")) }] };
    handlers.get("console")?.(unreadable as never);

    expect(await capture.includes("create datasource error"), "a match in the readable text is still found").toBe(true);
    await expect(capture.includes("the-secret"), "no match and an unreadable argument: the absence is unproven").rejects.toThrow(/could not be read/);
    await expect(capture.includes("the-secret").catch((error: Error) => error.message.includes("the-secret")), "the diagnostic never repeats the searched text").resolves.toBe(false);
  });

  test("installRejectionLogger logs a flattened JSON of the rejection reason, nested values and an Error's members included", () => {
    const listeners = new Map<string, (event: unknown) => void>();
    const logged: unknown[][] = [];
    const globals = globalThis as unknown as { window?: unknown; console: { error: (...args: unknown[]) => void } };
    const originalWindow = globals.window;
    const originalError = globals.console.error;
    globals.window = { addEventListener: (name: string, handler: (event: unknown) => void) => listeners.set(name, handler) };
    globals.console.error = (...args: unknown[]) => void logged.push(args);
    try {
      installRejectionLogger();
      const reason = Object.assign(new Error("validation failed"), { values: { password: "typed-secret", nested: { deeper: "deep-value" } } });
      (reason as unknown as { self: unknown }).self = reason;
      listeners.get("unhandledrejection")?.({ reason });
      listeners.get("unhandledrejection")?.({ reason: undefined });
    } finally {
      globals.window = originalWindow;
      globals.console.error = originalError;
    }

    expect(listeners.has("unhandledrejection"), "the listener is installed").toBe(true);
    expect(logged[0]?.[0], "the prefix").toBe(REJECTION_LOG_PREFIX);
    const json = String(logged[0]?.[1]);
    expect(json.includes("typed-secret"), "the nested value is visible to the capture").toBe(true);
    expect(json.includes("deep-value"), "at any depth").toBe(true);
    expect(json.includes("validation failed"), "the Error's own non-enumerable message").toBe(true);
    expect(logged[1]?.[1], "an empty reason still logs a valid JSON").toBe("null");
  });
});
