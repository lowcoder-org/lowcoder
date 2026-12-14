import { randomBytes } from "node:crypto";
import type { Page } from "@playwright/test";
import { createApp, createNodePluginDatasource, executeAppQueryRaw, pluginDynamicConfigRaw, type RawAnswer, type RegisteredUser } from "../../src/api/client";
import { API_OK, TAGS } from "../../src/constants";
import { appDsl, button, nodePluginQuery, stackItems } from "../../src/dsl/builders";
import { recordedPluginDatasource, recordedPluginQuery } from "../../src/dsl/recorded";
import {
  OPEN_API_FIXTURE_KEY_HEADER,
  OPEN_API_FIXTURE_OPERATION,
  OPEN_API_FIXTURE_SCHEME,
  OPEN_API_FIXTURE_SPEC,
  UPSTREAM_BODY_MAX_CHARS,
  UPSTREAM_BODY_TRUNCATED_MARK,
  UPSTREAM_FAILURE_PREFIX,
  UPSTREAM_SECRET_MASK,
} from "../../src/datasource/node-plugins";
import { boundText, boundTextTestId, openSeededView } from "../../src/components/scenario";
import { expect, test } from "../../src/fixtures";
import { echoUrlByIp } from "../../src/security/echo";
import type { EchoRecord, EchoTarget } from "../../src/security/echo";

/**
 * D7: the generic `openApi` plugin of node-service (`server/node-service/src/plugins/openApi/index.ts`). Its data source form
 * fetches the OpenAPI document from the `url` field for real, while the form builds its dynamic config (`extra`, answered by
 * `POST /api/datasources/getPluginDynamicConfig`); the plugin then runs an operation against `serverURL` (or the document's own
 * server) with `swagger-client`. Here the document is a canned answer of the test's own echo target (`OPEN_API_FIXTURE_SPEC`)
 * and the server URL is the same target, so the tests prove the requests the plugin makes and the path of the answer into the
 * app. They are NOT a fidelity test of any OpenAPI service.
 *
 * No test runs an operation without a server URL: that request would go to the document's own server, the placeholder host,
 * and a placeholder host is never relied on to fail: measured on one development machine, the app container's DNS search domain
 * answered it with a 404 of its own. The server URL override is proven
 * by the one request that reaches the echo.
 */
const NODE_SERVICE_DETAILS = { tag: [TAGS.NODE_SERVICE] };

/**
 * Observation: node-service keeps the dynamic config answers in a module-level object keyed on the request path, query and JSON
 * body (`routes/apiRouter.ts`, `cacheMiddleware`) with no expiry or eviction in that code, so an unchanged request never fetches
 * the document again until the process restarts. The tests rely on the key being the body only: each uses its own spec URL.
 */
const CACHE_OBSERVATION = { type: "observation", description: "dynamic config answers are cached in memory per request body, with no expiry" } as const;
const CACHE_DETAILS = { annotation: CACHE_OBSERVATION };

const SPEC_PATH = "/spec.json";
const API_PATH = "/api";
const ITEMS_PATH = `${API_PATH}/items`;
const HTTP_OK = 200;
const HTTP_NOT_FOUND = 404;
const HTTP_BAD_REQUEST = 400;
const HTTP_UNAUTHORIZED = 401;
const HTTP_FORBIDDEN = 403;
const HTTP_SERVER_ERROR = 500;
const HTTP_UNAVAILABLE = 503;
const QUERY_CODE_FAILED = "FAILED";
const TEXT_CONTENT_TYPE = "text/plain";
const BINARY_CONTENT_TYPE = "application/octet-stream";
const LONG_BODY_CHARS = 3 * UPSTREAM_BODY_MAX_CHARS;
const MESSAGE_NAME = "failure";
const TOAST = ".ant-message-notice";
const JSON_CONTENT_TYPE = "application/json";
const QUERY_CODE_OK = "OK";
const MARKER_BYTES = 4;
/** The `path` of the request the data source form sends for its dynamic config (`pluginDataSourceForm.tsx`, `fetchDynamicPluginConfig`). */
const DYNAMIC_CONFIG_PATH = "$.dataSourceConfig.extra";
/** The query parameter of the operation, as the editor names an action parameter: `<position>_@_<name>` (`util.ts`, `ConfigKeySplit`). */
const QUERY_PARAM_KEY = "query_@_q";
const KEY_CONFIG_NAME = `${OPEN_API_FIXTURE_SCHEME}.value`;
const OPERATION_RENAMED = "renamedItems";

const ITEMS = [{ id: 1 }];
const MISSING_BODY = { message: "e2e-missing" };

const BUTTON_TEST_ID = "e2e-openapi-run";
const RESULT_NAME = "label";
const SUCCESS_NAME = "succeeded";
const QUERY_ID = "q1";
const QUERY_NAME = "q";

/** The envelope of `POST /api/query/execute` (`QueryResultView`), the fields these tests read. */
interface QueryEnvelope {
  success?: boolean;
  queryCode?: string;
  message?: string | null;
  data?: unknown;
}

function envelopeOf(answer: RawAnswer): QueryEnvelope {
  return answer.json as QueryEnvelope;
}

function uniqueMarker(): string {
  return randomBytes(MARKER_BYTES).toString("hex");
}

function canned(status: number, body: unknown): { status: number; contentType: string; body: string } {
  return { status, contentType: JSON_CONTENT_TYPE, body: JSON.stringify(body) };
}

/** The request body of the form's dynamic config call: `url` (and optionally `serverURL`) next to the form's two defaults, as recorded from the form. */
function dynamicConfigRequest(echo: EchoTarget, extraFields: Record<string, unknown> = {}): object[] {
  return [
    {
      pluginName: "openApi",
      path: DYNAMIC_CONFIG_PATH,
      dataSourceConfig: { url: `${echo.url}${SPEC_PATH}`, ...extraFields, authConfigType: "NO_AUTH", sslCertVerificationType: "VERIFY_CA_CERT" },
    },
  ];
}

interface DynamicConfigEntry {
  data?: { spec?: string };
  extraParams?: unknown;
}

function dynamicEntriesOf(answer: RawAnswer): DynamicConfigEntry[] {
  return (answer.json as { data?: DynamicConfigEntry[] }).data ?? [];
}

function onlyRecord(records: EchoRecord[]): EchoRecord {
  expect(records, "the echo received exactly one request").toHaveLength(1);
  return records[0] as EchoRecord;
}

/** A data source from the recording whose spec URL and server URL are the echo target's; `config` is merged over it. */
async function openApiDatasource(page: Page, apiUser: RegisteredUser, echo: EchoTarget, config: Record<string, unknown>): Promise<string> {
  return createNodePluginDatasource(page.request, {
    orgId: apiUser.orgId,
    recorded: recordedPluginDatasource("openApi"),
    config: { url: `${echo.url}${SPEC_PATH}`, ...config },
  });
}

/** A saved app with one manual `listItems` query (not published: the draft runs with `viewMode: false`). */
async function openApiApp(page: Page, apiUser: RegisteredUser, datasourceId: string, marker: string, headers?: { key: string; value: string }[]): Promise<{ appId: string }> {
  const query = nodePluginQuery({ id: QUERY_ID, name: QUERY_NAME, datasourceId, recorded: recordedPluginQuery("openApi"), action: { [QUERY_PARAM_KEY]: marker }, headers });
  return createApp(page.request, { orgId: apiUser.orgId, name: "e2e-openapi", dsl: appDsl([], { queries: [query] }) });
}

async function runDraft(page: Page, appId: string): Promise<RawAnswer> {
  return executeAppQueryRaw(page.request, { applicationId: appId, queryId: QUERY_ID, viewMode: false });
}

function expectRan(answer: RawAnswer): void {
  expect({ status: answer.status, code: answer.code }, "the query request was answered").toEqual({ status: HTTP_OK, code: API_OK });
}

/** The query failed with `message` and answered no data. */
function expectFailed(answer: RawAnswer, message: string): void {
  expectRan(answer);
  const { success, queryCode, data } = envelopeOf(answer);
  expect({ success, queryCode, message: envelopeOf(answer).message, data }, "the query failed").toEqual({ success: false, queryCode: QUERY_CODE_FAILED, message, data: null });
}

/** Saves a data source whose server URL is under the echo, runs its query once and answers the envelope's answer. */
async function runAgainst(page: Page, apiUser: RegisteredUser, echo: EchoTarget, marker: string, basePath: string = API_PATH, key = "e2e-key"): Promise<RawAnswer> {
  const datasourceId = await openApiDatasource(page, apiUser, echo, { serverURL: `${echo.url}${basePath}`, dynamicParamsConfig: { [KEY_CONFIG_NAME]: key } });
  const { appId } = await openApiApp(page, apiUser, datasourceId, marker);
  return runDraft(page, appId);
}

test.describe("generic openApi data source against the echo", NODE_SERVICE_DETAILS, () => {
  test("D7a: the data source form's dynamic config reads the spec from its URL", async ({ page, apiUser, echo }) => {
    expect(apiUser.orgId, "the test is signed in (the route needs a session)").not.toBe("");
    await echo.answer(SPEC_PATH, canned(HTTP_OK, OPEN_API_FIXTURE_SPEC));
    expect(await echo.received(), "before the request the echo holds nothing of this test").toEqual([]);

    const answer = await pluginDynamicConfigRaw(page.request, dynamicConfigRequest(echo));

    expectRan(answer);
    const entries = dynamicEntriesOf(answer);
    expect(entries, "one answer per request").toHaveLength(1);
    expect(JSON.parse(entries[0]?.data?.spec ?? "null"), "the stored spec is the document the echo served").toEqual(OPEN_API_FIXTURE_SPEC);
    expect(entries[0]?.extraParams, "the form's key field, built from the document's security scheme").toEqual([
      { type: "groupTitle", key: OPEN_API_FIXTURE_SCHEME, label: "Api Key Auth" },
      { type: "password", key: KEY_CONFIG_NAME, label: OPEN_API_FIXTURE_KEY_HEADER },
    ]);
    const record = onlyRecord(await echo.received());
    expect(record.method, "the document is fetched with GET").toBe("GET");
    expect(record.path, "the document's path, no query").toBe(`${echo.path}${SPEC_PATH}`);
    expect(record.body, "no body").toBe("");
  });

  test("D7b: an operation runs against the server URL with the key header", async ({ page, apiUser, echo }) => {
    const id = uniqueMarker();
    const marker = `e2e-q-${id}`;
    const key = `e2e-key-${id}`;
    await echo.answer(ITEMS_PATH, canned(HTTP_OK, ITEMS));
    const datasourceId = await openApiDatasource(page, apiUser, echo, { serverURL: `${echo.url}${API_PATH}`, dynamicParamsConfig: { [KEY_CONFIG_NAME]: key } });
    const { appId } = await openApiApp(page, apiUser, datasourceId, marker);
    expect(await echo.received(), "before the run the echo holds nothing of this test").toEqual([]);

    const answer = await runDraft(page, appId);

    expectRan(answer);
    expect(envelopeOf(answer).success, "the query succeeded").toBe(true);
    expect(envelopeOf(answer).queryCode, "the query code").toBe(QUERY_CODE_OK);
    // positive control for the server URL override: the one request went to the echo (the document's own server is the placeholder host, which is never contacted)
    const record = onlyRecord(await echo.received());
    expect(record.method, "the operation's method").toBe("GET");
    expect(record.path, "the server URL, the operation's path and the query parameter").toBe(`${echo.path}${ITEMS_PATH}?q=${marker}`);
    expect(record.body, "no body").toBe("");
    expect(record.headers["x-e2e-key"], "the key of the data source, in the header the document names").toBe(key);
    expect(record.headers.accept, "swagger-client asks for JSON").toBe(JSON_CONTENT_TYPE);
    expect(envelopeOf(answer).data, "the answer is the body of the echo's canned reply").toEqual(ITEMS);
  });

  test("D7c: the key header comes from the data source, not from the recording", async ({ page, apiUser, echo }) => {
    const marker = `e2e-q-${uniqueMarker()}`;
    await echo.answer(ITEMS_PATH, canned(HTTP_OK, ITEMS));
    // no key configured: the recorded placeholder key is replaced by an empty config
    const datasourceId = await openApiDatasource(page, apiUser, echo, { serverURL: `${echo.url}${API_PATH}`, dynamicParamsConfig: {} });
    const { appId } = await openApiApp(page, apiUser, datasourceId, marker);

    const answer = await runDraft(page, appId);

    expectRan(answer);
    expect(envelopeOf(answer).queryCode, "the query code").toBe(QUERY_CODE_OK);
    const record = onlyRecord(await echo.received());
    expect(record.path, "the request reached the echo (control: the header's absence below is not an unreached echo)").toBe(`${echo.path}${ITEMS_PATH}?q=${marker}`);
    expect(Object.keys(record.headers), "no key header without a configured key").not.toContain("x-e2e-key");
  });

  test("D7d: an error status fails the query with its status and body", async ({ page, apiUser, echo }) => {
    const marker = `e2e-q-${uniqueMarker()}`;
    await echo.answer(ITEMS_PATH, canned(HTTP_NOT_FOUND, MISSING_BODY));

    const answer = await runAgainst(page, apiUser, echo, marker);

    // control: the request reached the echo and the echo answered 404 (the canned answer of this path)
    const record = onlyRecord(await echo.received());
    expect(record.path, "the operation's request reached the echo").toBe(`${echo.path}${ITEMS_PATH}?q=${marker}`);
    expectFailed(answer, `${UPSTREAM_FAILURE_PREFIX} ${HTTP_NOT_FOUND} Not Found: ${JSON.stringify(MISSING_BODY)}`);
  });

  test("D7o: a plain text error body fails the query and is shown", async ({ page, apiUser, echo }) => {
    const text = `e2e-boom-${uniqueMarker()}`;
    await echo.answer(ITEMS_PATH, { status: HTTP_SERVER_ERROR, contentType: TEXT_CONTENT_TYPE, body: text });

    const answer = await runAgainst(page, apiUser, echo, text);

    expect(await echo.received(), "the request reached the echo").toHaveLength(1);
    expectFailed(answer, `${UPSTREAM_FAILURE_PREFIX} ${HTTP_SERVER_ERROR} Internal Server Error: ${text}`);
  });

  test("D7p: an empty error body names the status only, and a binary one is described", async ({ page, apiUser, echo }) => {
    const marker = `e2e-q-${uniqueMarker()}`;
    await echo.answer("/api-empty/items", { status: HTTP_UNAVAILABLE, contentType: JSON_CONTENT_TYPE, body: "" });
    await echo.answer("/api-binary/items", { status: HTTP_FORBIDDEN, contentType: BINARY_CONTENT_TYPE, body: "abcd" });

    const empty = await runAgainst(page, apiUser, echo, marker, "/api-empty");
    const binary = await runAgainst(page, apiUser, echo, marker, "/api-binary");

    expect(await echo.received(), "both requests reached the echo").toHaveLength(2);
    expectFailed(empty, `${UPSTREAM_FAILURE_PREFIX} ${HTTP_UNAVAILABLE} Service Unavailable`);
    expectFailed(binary, `${UPSTREAM_FAILURE_PREFIX} ${HTTP_FORBIDDEN} Forbidden: (4 bytes of ${BINARY_CONTENT_TYPE}, not shown)`);
  });

  test("D7q: a long error body is cut and marked", async ({ page, apiUser, echo }) => {
    const marker = `e2e-q-${uniqueMarker()}`;
    const body = { message: "x".repeat(LONG_BODY_CHARS) };
    await echo.answer(ITEMS_PATH, canned(HTTP_BAD_REQUEST, body));

    const answer = await runAgainst(page, apiUser, echo, marker);

    expect(await echo.received(), "the request reached the echo").toHaveLength(1);
    const shown = JSON.stringify(body).slice(0, UPSTREAM_BODY_MAX_CHARS);
    expectFailed(answer, `${UPSTREAM_FAILURE_PREFIX} ${HTTP_BAD_REQUEST} Bad Request: ${shown}${UPSTREAM_BODY_TRUNCATED_MARK}`);
  });

  test("D7r: the data source's key echoed by the server is masked", async ({ page, apiUser, echo }) => {
    const marker = uniqueMarker();
    const key = `e2e-key-${marker}`;
    await echo.answer(ITEMS_PATH, canned(HTTP_UNAUTHORIZED, { error: `bad key ${key}` }));

    const answer = await runAgainst(page, apiUser, echo, marker, API_PATH, key);

    // control: the key did reach the server
    expect(onlyRecord(await echo.received()).headers["x-e2e-key"] === key, "the request carried the key").toBe(true);
    expectRan(answer);
    expect(envelopeOf(answer).success, "the query failed").toBe(false);
    const message = String(envelopeOf(answer).message);
    expect(message.includes(key), "the message does not hold the key").toBe(false);
    expect(message.includes(UPSTREAM_SECRET_MASK), "the message holds the mask in its place").toBe(true);
  });

  test("D7s: the published view reports the failure after a click", async ({ page, apiUser, echo }) => {
    const marker = `e2e-q-${uniqueMarker()}`;
    await echo.answer(ITEMS_PATH, canned(HTTP_NOT_FOUND, MISSING_BODY));
    const datasourceId = await openApiDatasource(page, apiUser, echo, { serverURL: `${echo.url}${API_PATH}`, dynamicParamsConfig: { [KEY_CONFIG_NAME]: "e2e-key" } });
    const view = await openSeededView(
      page,
      apiUser.orgId,
      "e2e-openapi-failure-view",
      stackItems([
        button({ id: "b1", name: "button1", text: "Run", testId: BUTTON_TEST_ID, onClickQuery: QUERY_NAME }),
        boundText({ id: "t1", name: SUCCESS_NAME, expression: `{{String(${QUERY_NAME}.success)}}` }),
        boundText({ id: "t2", name: MESSAGE_NAME, expression: `{{${QUERY_NAME}.message || ""}}` }),
      ]),
      { queries: [nodePluginQuery({ id: QUERY_ID, name: QUERY_NAME, datasourceId, recorded: recordedPluginQuery("openApi"), action: { [QUERY_PARAM_KEY]: marker } })] },
    );
    const message = `${UPSTREAM_FAILURE_PREFIX} ${HTTP_NOT_FOUND} Not Found: ${JSON.stringify(MISSING_BODY)}`;

    await expect(view.byTestId(boundTextTestId(MESSAGE_NAME)), "before the click there is no message").toHaveText("");
    expect(await echo.received(), "before the click the echo holds nothing of this test").toEqual([]);
    await view.buttonByTestId(BUTTON_TEST_ID).click();
    await expect(view.byTestId(boundTextTestId(MESSAGE_NAME)), "the query's message").toHaveText(message);
    await expect(view.byTestId(boundTextTestId(SUCCESS_NAME)), "the query failed").toHaveText("false");
    await expect(page.locator(TOAST).filter({ hasText: `${UPSTREAM_FAILURE_PREFIX} ${HTTP_NOT_FOUND}` }), "the failure notification").toBeVisible();
    expect(onlyRecord(await echo.received()).path, "the click sent the operation's request").toBe(`${echo.path}${ITEMS_PATH}?q=${marker}`);
  });

  test("D7e: the published view shows the items after a click", async ({ page, apiUser, echo }) => {
    const marker = `e2e-q-${uniqueMarker()}`;
    await echo.answer(ITEMS_PATH, canned(HTTP_OK, ITEMS));
    const datasourceId = await openApiDatasource(page, apiUser, echo, { serverURL: `${echo.url}${API_PATH}`, dynamicParamsConfig: { [KEY_CONFIG_NAME]: "e2e-key" } });
    // before the first run `q.data` is not an array
    const expression = `{{${QUERY_NAME}.data ? ${QUERY_NAME}.data[0].id : ""}}`;
    const view = await openSeededView(
      page,
      apiUser.orgId,
      "e2e-openapi-view",
      stackItems([
        button({ id: "b1", name: "button1", text: "Run", testId: BUTTON_TEST_ID, onClickQuery: QUERY_NAME }),
        boundText({ id: "t1", name: RESULT_NAME, expression }),
        // `success` also reads `true` before the first run (measured for the other node plugins), so only the state after the click proves anything
        boundText({ id: "t2", name: SUCCESS_NAME, expression: `{{String(${QUERY_NAME}.success)}}` }),
      ]),
      { queries: [nodePluginQuery({ id: QUERY_ID, name: QUERY_NAME, datasourceId, recorded: recordedPluginQuery("openApi"), action: { [QUERY_PARAM_KEY]: marker } })] },
    );

    await expect(view.byTestId(boundTextTestId(RESULT_NAME)), "before the click the text is empty").toHaveText("");
    expect(await echo.received(), "before the click the echo holds nothing of this test").toEqual([]);
    await view.buttonByTestId(BUTTON_TEST_ID).click();
    await expect(view.byTestId(boundTextTestId(SUCCESS_NAME)), "after the click the query succeeded").toHaveText("true");
    await expect(view.byTestId(boundTextTestId(RESULT_NAME)), "after the click the text shows the id of the first item").toHaveText(String(ITEMS[0]?.id));
    const record = onlyRecord(await echo.received());
    expect(record.path, "the click sent the operation's request").toBe(`${echo.path}${ITEMS_PATH}?q=${marker}`);
  });
});

test.describe("generic openApi data source: its own and the query's headers", NODE_SERVICE_DETAILS, () => {
  /** Runs `listItems` with the given data source and query headers and answers the one request the echo received. */
  async function runWithHeaders(
    page: Page,
    apiUser: RegisteredUser,
    echo: EchoTarget,
    id: string,
    lists: { datasource?: { key: string; value: string }[]; query?: { key: string; value: string }[] },
  ): Promise<{ record: EchoRecord; key: string }> {
    const marker = `e2e-q-${id}`;
    const key = `e2e-key-${id}`;
    await echo.answer(ITEMS_PATH, canned(HTTP_OK, ITEMS));
    const datasourceId = await openApiDatasource(page, apiUser, echo, {
      serverURL: `${echo.url}${API_PATH}`,
      dynamicParamsConfig: { [KEY_CONFIG_NAME]: key },
      ...(lists.datasource ? { headers: lists.datasource } : {}),
    });
    const { appId } = await openApiApp(page, apiUser, datasourceId, marker, lists.query);
    expect(await echo.received(), "before the run the echo holds nothing of this test").toEqual([]);

    const answer = await runDraft(page, appId);

    expectRan(answer);
    expect(envelopeOf(answer).success, "the query succeeded").toBe(true);
    expect(envelopeOf(answer).queryCode, "the query code").toBe(QUERY_CODE_OK);
    const record = onlyRecord(await echo.received());
    expect(record.path, "the server URL, the operation's path and the query parameter").toBe(`${echo.path}${ITEMS_PATH}?q=${marker}`);
    return { record, key };
  }

  test("D7g: the data source's headers reach the server URL", async ({ page, apiUser, echo }) => {
    const id = uniqueMarker();
    const { record, key } = await runWithHeaders(page, apiUser, echo, id, { datasource: [{ key: "X-E2E-Datasource", value: `ds-${id}` }] });
    expect(record.headers["x-e2e-key"], "the key of the data source, in the header the document names").toBe(key);
    expect(record.headers["x-e2e-datasource"], "the data source's header").toBe(`ds-${id}`);
  });

  test("D7h: the query's headers reach the server URL, evaluated", async ({ page, apiUser, echo }) => {
    const id = uniqueMarker();
    const key = `e2e-key-${id}`;
    await echo.answer(ITEMS_PATH, canned(HTTP_OK, ITEMS));
    const datasourceId = await openApiDatasource(page, apiUser, echo, { serverURL: `${echo.url}${API_PATH}`, dynamicParamsConfig: { [KEY_CONFIG_NAME]: key } });
    const query = nodePluginQuery({
      id: QUERY_ID,
      name: QUERY_NAME,
      datasourceId,
      recorded: recordedPluginQuery("openApi"),
      action: { [QUERY_PARAM_KEY]: `e2e-q-${id}` },
      headers: [{ key: "X-E2E-Query", value: `{{"q-" + "${id}"}}` }],
    });
    // run from the app, not through the API: it is the client that sends the values of a query's {{ }} expressions
    const run = button({ id: "b1", name: "runButton", text: "Run", testId: "run", onClickQuery: QUERY_NAME });
    const view = await openSeededView(page, apiUser.orgId, "e2e-openapi-headers", stackItems([run]), { queries: [query] });
    expect(await echo.received(), "before the run the echo holds nothing of this test").toEqual([]);

    await view.buttonByTestId("run").click();

    await expect.poll(async () => (await echo.received()).length, { message: "the query sent its request" }).toBe(1);
    const record = onlyRecord(await echo.received());
    expect(record.headers["x-e2e-key"], "the key of the data source, in the header the document names").toBe(key);
    expect(record.headers["x-e2e-query"], "the query's header, its expression evaluated").toBe(`q-${id}`);
  });

  test("D7i: a spec header beats the query and the data source, a query header beats the data source", async ({ page, apiUser, echo }) => {
    const id = uniqueMarker();
    const { record, key } = await runWithHeaders(page, apiUser, echo, id, {
      datasource: [
        { key: "X-E2E-Key", value: "from-datasource" },
        { key: "X-E2E-Shared", value: "from-datasource" },
        { key: "X-E2E-Datasource-Only", value: "d" },
      ],
      query: [
        { key: "x-e2e-key", value: "from-query" },
        { key: "X-E2E-Shared", value: "from-query" },
      ],
    });
    expect(record.headers["x-e2e-key"], "the header the document names keeps the key").toBe(key);
    expect(record.headers["x-e2e-datasource-only"], "a header only the data source sets").toBe("d");
    expect(record.headers["x-e2e-shared"], "the query beats the data source").toBe("from-query");
  });
});

test.describe("generic openApi dynamic config cache", NODE_SERVICE_DETAILS, () => {
  test("D7f: the dynamic config answer is cached per request body", CACHE_DETAILS, async ({ page, apiUser, echo }) => {
    expect(apiUser.orgId, "the test is signed in (the route needs a session)").not.toBe("");
    await echo.answer(SPEC_PATH, canned(HTTP_OK, OPEN_API_FIXTURE_SPEC));
    const first = await pluginDynamicConfigRaw(page.request, dynamicConfigRequest(echo));
    expectRan(first);
    expect(dynamicEntriesOf(first)[0]?.data?.spec, "the first answer holds the operation").toContain(OPEN_API_FIXTURE_OPERATION);
    expect(await echo.received(), "the first request fetched the document once").toHaveLength(1);

    // the document changes on the echo: its operation is renamed
    const renamed = JSON.stringify(OPEN_API_FIXTURE_SPEC).replace(OPEN_API_FIXTURE_OPERATION, OPERATION_RENAMED);
    await echo.answer(SPEC_PATH, { status: HTTP_OK, contentType: JSON_CONTENT_TYPE, body: renamed });

    const second = await pluginDynamicConfigRaw(page.request, dynamicConfigRequest(echo));

    expectRan(second);
    expect(second.json, "the same request body is answered from the cache: the identical answer").toEqual(first.json);
    expect(dynamicEntriesOf(second)[0]?.data?.spec, "the cached answer still holds the old operation").toContain(OPEN_API_FIXTURE_OPERATION);
    expect(await echo.received(), "the second request did not fetch the document").toHaveLength(1);

    // control: another request body is not cached, so it fetches the changed document and the rename shows
    const other = await pluginDynamicConfigRaw(page.request, dynamicConfigRequest(echo, { serverURL: `${echo.url}${API_PATH}` }));
    expectRan(other);
    expect(dynamicEntriesOf(other)[0]?.data?.spec, "a new request body reads the changed document").toContain(OPERATION_RENAMED);
    expect(dynamicEntriesOf(other)[0]?.data?.spec, "and no longer holds the old operation").not.toContain(OPEN_API_FIXTURE_OPERATION);
    expect(await echo.received(), "the new request body fetched the document again").toHaveLength(2);
  });
});

/** A second file of the spec, below the same echo target; `title` shows that the referenced schema was read. */
const SCHEMA_PATH = "/schema.json";
const SCHEMA = { title: "E2EReferencedItem", type: "object" };
const DS_HEADER = "X-E2E-Datasource";

/** `OPEN_API_FIXTURE_SPEC` whose answer schema is a `$ref` to another file. */
function specReferencing(schemaUrl: string): object {
  const operation = OPEN_API_FIXTURE_SPEC.paths["/items"].get;
  return {
    ...OPEN_API_FIXTURE_SPEC,
    paths: { "/items": { get: { ...operation, responses: { "200": { description: "the items", content: { "application/json": { schema: { $ref: schemaUrl } } } } } } } },
  };
}

test.describe("generic openApi spec download: the data source headers", NODE_SERVICE_DETAILS, () => {
  /** The headers a form with one data source header sends, and the value the echo must then see. */
  function dsHeader(): { value: string; headers: { key: string; value: string }[] } {
    const value = `ds-${uniqueMarker()}`;
    return { value, headers: [{ key: DS_HEADER, value }] };
  }
  const recorded = (records: EchoRecord[], path: string): EchoRecord => onlyRecord(records.filter((record) => record.path.endsWith(path)));
  const headerOf = (record: EchoRecord) => record.headers[DS_HEADER.toLowerCase()];

  async function expectSpecRead(page: Page, request: object[]): Promise<string> {
    const answer = await pluginDynamicConfigRaw(page.request, request);
    expectRan(answer);
    return dynamicEntriesOf(answer)[0]?.data?.spec ?? "";
  }

  test("D7j: the spec download on the API's host carries the data source headers", async ({ page, apiUser, echo }) => {
    const header = dsHeader();
    await echo.answer(SPEC_PATH, canned(HTTP_OK, OPEN_API_FIXTURE_SPEC));

    const spec = await expectSpecRead(page, dynamicConfigRequest(echo, { serverURL: `${echo.url}${API_PATH}`, headers: header.headers }));

    expect(JSON.parse(spec || "null"), "the stored spec is the document the echo served").toEqual(OPEN_API_FIXTURE_SPEC);
    expect(headerOf(onlyRecord(await echo.received())), "the data source header on the spec download").toBe(header.value);
  });

  test("D7k: a spec on another host than the API gets no data source header", async ({ page, apiUser, echo }) => {
    const specUrl = echoUrlByIp(`${echo.url}${SPEC_PATH}`, process.env);
    await echo.answer(SPEC_PATH, canned(HTTP_OK, OPEN_API_FIXTURE_SPEC));

    await expectSpecRead(page, dynamicConfigRequest(echo, { url: specUrl, serverURL: `${echo.url}${API_PATH}`, headers: dsHeader().headers }));

    const record = onlyRecord(await echo.received());
    expect(record.headers.host, "control: the spec was asked for under the IP address").toBe(new URL(specUrl).host);
    expect(headerOf(record), "no data source header on another host").toBeUndefined();
  });

  test("D7l: without a server URL the spec download gets no data source header", async ({ page, apiUser, echo }) => {
    await echo.answer(SPEC_PATH, canned(HTTP_OK, OPEN_API_FIXTURE_SPEC));

    await expectSpecRead(page, dynamicConfigRequest(echo, { headers: dsHeader().headers }));

    expect(headerOf(onlyRecord(await echo.received())), "no data source header without a server URL").toBeUndefined();
  });

  test("D7m: an external $ref on another host than the API gets no data source header", async ({ page, apiUser, echo }) => {
    const schemaUrl = echoUrlByIp(`${echo.url}${SCHEMA_PATH}`, process.env);
    await echo.answer(SPEC_PATH, canned(HTTP_OK, specReferencing(schemaUrl)));
    await echo.answer(SCHEMA_PATH, canned(HTTP_OK, SCHEMA));

    const spec = await expectSpecRead(page, dynamicConfigRequest(echo, { serverURL: `${echo.url}${API_PATH}`, headers: dsHeader().headers }));

    expect(spec, "the referenced schema is in the stored spec").toContain(SCHEMA.title);
    const records = await echo.received();
    expect(records, "the spec and the schema").toHaveLength(2);
    const schema = recorded(records, SCHEMA_PATH);
    expect(schema.headers.host, "control: the schema was asked for under the IP address").toBe(new URL(schemaUrl).host);
    expect(headerOf(schema), "no data source header on the other host").toBeUndefined();
  });

  test("D7n: an external $ref on the API's host carries the data source headers", async ({ page, apiUser, echo }) => {
    const header = dsHeader();
    await echo.answer(SPEC_PATH, canned(HTTP_OK, specReferencing(`${echo.url}${SCHEMA_PATH}`)));
    await echo.answer(SCHEMA_PATH, canned(HTTP_OK, SCHEMA));

    const spec = await expectSpecRead(page, dynamicConfigRequest(echo, { serverURL: `${echo.url}${API_PATH}`, headers: header.headers }));

    expect(spec, "the referenced schema is in the stored spec").toContain(SCHEMA.title);
    const records = await echo.received();
    expect(headerOf(recorded(records, SPEC_PATH)), "the header on the spec").toBe(header.value);
    expect(headerOf(recorded(records, SCHEMA_PATH)), "the header on the referenced file").toBe(header.value);
  });
});
