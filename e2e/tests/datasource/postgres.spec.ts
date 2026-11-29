import { createApp, createPostgresDatasource, executeAppQueryRaw, getAppDsl, publishApp } from "../../src/api/client";
import { API_OK, SAVE_POLL_TIMEOUT_MS, SEEDED_ITEM_NAMES, TAGS } from "../../src/constants";
import { boundText, boundTextTestId, openSeededView } from "../../src/components/scenario";
import { appDsl, postgresQuery, text } from "../../src/dsl/builders";
import { expect, test } from "../../src/fixtures";
import { postgresConnection } from "../../src/postgres";
import { AppViewPage } from "../../src/pages/AppViewPage";
import { EditorPage } from "../../src/pages/EditorPage";
import { QueryPanel } from "../../src/pages/QueryPanel";

const DATASOURCE_NAME = "e2e-shop";
const QUERY_NAME = "query1";
const SELECT_ITEMS = "SELECT id, name FROM items ORDER BY id";
const NAMES_TEST_ID = "e2e-item-names";
const HTTP_OK = 200;

/** The value of the report (#1910): a BIGINT larger than 2^53, which a JavaScript number cannot hold. */
const BIG_INTEGER = "952445855351957304";
/** A whole number inside the safe range: it stays a number. */
const SMALL_INTEGER = 42;
/** A whole NUMERIC far beyond the safe range. */
const BIG_DECIMAL_WHOLE = "12345678901234567890";
/** A NUMERIC with a fractional part: fractional decimals are left as they are. */
const BIG_DECIMAL_FRACTION = "12345678901234567890.5";
const BIG_INTEGER_SQL =
  `SELECT ${BIG_INTEGER}::bigint AS big_id, '${BIG_INTEGER}'::text AS text_control, ${SMALL_INTEGER}::bigint AS small_id, ` +
  `${BIG_DECIMAL_WHOLE}.00::numeric AS big_whole, ${BIG_DECIMAL_FRACTION}::numeric AS big_fraction, 5.00::numeric AS small_whole, ` +
  `ARRAY[${BIG_INTEGER}, ${SMALL_INTEGER}]::bigint[] AS id_array`;
/** SQL whole numbers beyond 2^53 are answered as JSON numbers and rounded by the browser (#1910). */
const BIG_INTEGER_DETAILS = { tag: [TAGS.SLOW] };

test.describe("PostgreSQL data source", () => {
  test("a query written in the editor runs and returns the rows", { tag: [TAGS.CORE, TAGS.SLOW] }, async ({
    page,
    apiUser,
  }) => {
    await createPostgresDatasource(page.request, {
      orgId: apiUser.orgId,
      name: DATASOURCE_NAME,
      connection: postgresConnection(),
    });
    const { appId } = await createApp(page.request, { orgId: apiUser.orgId, name: "e2e-query-editor" });
    const editor = new EditorPage(page);
    const queries = new QueryPanel(page);

    await editor.open(appId);
    await queries.createOn(DATASOURCE_NAME);
    await queries.setSql(SELECT_ITEMS);
    // The editor hands the typed SQL to the query a moment after typing, and a run before that fails with
    // "the SQL statement is empty". The saved app holding the SQL shows that the query has it.
    await expect
      .poll(async () => JSON.stringify((await getAppDsl(page.request, appId)).applicationDSL), {
        timeout: SAVE_POLL_TIMEOUT_MS,
        message: "the saved app holds the SQL",
      })
      .toContain(SELECT_ITEMS);
    await queries.run();

    await expect(queries.runSuccessful(QUERY_NAME), "the query ran").toBeVisible();
    for (const name of SEEDED_ITEM_NAMES) {
      await expect(page.getByText(name, { exact: true }), `row ${name} is shown`).toBeVisible();
    }
  });

  test("a published app shows data its query read from the database", { tag: [TAGS.CORE, TAGS.SLOW] }, async ({
    page,
    apiUser,
  }) => {
    const datasourceId = await createPostgresDatasource(page.request, {
      orgId: apiUser.orgId,
      name: DATASOURCE_NAME,
      connection: postgresConnection(),
    });
    const dsl = appDsl(
      [text({ id: "t1", name: "text1", text: `{{${QUERY_NAME}.data.map(row => row.name).join(", ")}}`, testId: NAMES_TEST_ID })],
      { queries: [postgresQuery({ id: "q1", name: QUERY_NAME, datasourceId, sql: SELECT_ITEMS })] },
    );
    const { appId } = await createApp(page.request, { orgId: apiUser.orgId, name: "e2e-query-view", dsl });
    await publishApp(page.request, appId);
    const view = new AppViewPage(page);

    await view.open(appId);

    await expect(view.byTestId(NAMES_TEST_ID), "the text is bound to the query result").toHaveText(SEEDED_ITEM_NAMES.join(", "));
  });

  test("a BIGINT beyond 2^53 is answered as an exact JSON string", BIG_INTEGER_DETAILS, async ({ page, apiUser }) => {
    const datasourceId = await createPostgresDatasource(page.request, { orgId: apiUser.orgId, name: DATASOURCE_NAME, connection: postgresConnection() });
    const { appId } = await createApp(page.request, {
      orgId: apiUser.orgId,
      name: "e2e-bigint-raw",
      dsl: appDsl([], { queries: [postgresQuery({ id: "q1", name: QUERY_NAME, datasourceId, sql: BIG_INTEGER_SQL, trigger: "manual" })] }),
    });

    const answer = await executeAppQueryRaw(page.request, { applicationId: appId, queryId: "q1", viewMode: false });

    expect({ status: answer.status, code: answer.code }, "the query request was answered").toEqual({ status: HTTP_OK, code: API_OK });
    const row = (answer.json as { data: Record<string, unknown>[] }).data[0]!;
    expect(row.text_control, "text control").toBe(BIG_INTEGER);
    expect(row.small_id, "a safe whole number stays a number").toBe(SMALL_INTEGER);
    expect(answer.body, "a safe whole decimal is unchanged").toContain(`"small_whole":5.00`);
    expect(answer.body, "a fractional decimal is unchanged").toContain(`"big_fraction":${BIG_DECIMAL_FRACTION}`);
    expect(answer.body, "big_id is an exact JSON string").toContain(`"big_id":"${BIG_INTEGER}"`);
    expect(answer.body, "a whole decimal beyond the range is a plain string of digits").toContain(`"big_whole":"${BIG_DECIMAL_WHOLE}"`);
    expect(answer.body, "array elements are converted one by one").toContain(`"id_array":["${BIG_INTEGER}",${SMALL_INTEGER}]`);
  });

  test("a published app shows a BIGINT beyond 2^53 exactly", BIG_INTEGER_DETAILS, async ({ page, apiUser }) => {
    const datasourceId = await createPostgresDatasource(page.request, { orgId: apiUser.orgId, name: DATASOURCE_NAME, connection: postgresConnection() });
    const view = await openSeededView(
      page,
      apiUser.orgId,
      "e2e-bigint-view",
      [
        boundText({ id: "control", name: "control", expression: `{{${QUERY_NAME}.data[0].text_control}}` }),
        boundText({ id: "small", name: "small", expression: `{{typeof ${QUERY_NAME}.data[0].small_id + ":" + ${QUERY_NAME}.data[0].small_id}}` }),
        boundText({ id: "big", name: "big", expression: `{{String(${QUERY_NAME}.data[0].big_id)}}` }),
        boundText({ id: "whole", name: "whole", expression: `{{String(${QUERY_NAME}.data[0].big_whole)}}` }),
      ],
      { queries: [postgresQuery({ id: "q1", name: QUERY_NAME, datasourceId, sql: BIG_INTEGER_SQL })] },
    );

    await expect(view.byTestId(boundTextTestId("control")), "the query ran").toHaveText(BIG_INTEGER);
    await expect(view.byTestId(boundTextTestId("small")), "a safe value stays a number").toHaveText(`number:${SMALL_INTEGER}`);
    await expect(view.byTestId(boundTextTestId("big")), "the BIGINT is shown exactly").toHaveText(BIG_INTEGER);
    await expect(view.byTestId(boundTextTestId("whole")), "the whole decimal is shown exactly").toHaveText(BIG_DECIMAL_WHOLE);
  });
});
