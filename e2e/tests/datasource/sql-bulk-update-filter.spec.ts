import type { APIRequestContext } from "@playwright/test";
import { createApp, createPostgresDatasource, executeAppQueryRaw, getAppDsl } from "../../src/api/client";
import { API_OK, FILTER_RULE_LABELS, SAVE_POLL_TIMEOUT_MS, TAGS } from "../../src/constants";
import { appDsl, postgresGuiBulkUpdateQuery, postgresQuery, text, type GuiFilterRow } from "../../src/dsl/builders";
import { expect, test, uniqueEmail } from "../../src/fixtures";
import { EditorPage } from "../../src/pages/EditorPage";
import { PropertyPanel } from "../../src/pages/PropertyPanel";
import { QueryPanel } from "../../src/pages/QueryPanel";
import { postgresConnection } from "../../src/postgres";

/**
 * The filter rule of the GUI Bulk Update (#1641; `client/packages/lowcoder/src/comps/queries/sqlQuery/SQLQuery.tsx` and
 * `FilterComp.tsx`; README "Known defects", D-119). Every test writes only `notes` rows whose owner is derived from its own unique value.
 */

const DATASOURCE_NAME = "e2e-shop";
/** The table as the data source structure names it, so that the editor offers its columns. */
const NOTES_TABLE = "public.notes";
const KEY_COLUMN = "id";
const OWNER_COLUMN = "owner";
const BEFORE = "before";
const AFTER = "after";
const BULK = "bulk";
const LEGACY = "legacy";
const READ = "read";
const SEED = "seed";
const SEED_IDS = "seedIds";
const MARKER = "marker";
const MARKER_ID = "t1";
const HTTP_OK = 200;

/** Runs a query of the draft app; the query must succeed. Returns its rows. */
async function runQuery(request: APIRequestContext, appId: string, queryId: string): Promise<Record<string, unknown>[]> {
  const answer = await executeAppQueryRaw(request, { applicationId: appId, queryId, viewMode: false });
  const envelope = answer.json as { success?: boolean; data: Record<string, unknown>[] };
  expect({ status: answer.status, code: answer.code, success: envelope.success }, `query ${queryId} succeeded: ${answer.body}`).toEqual({
    status: HTTP_OK,
    code: API_OK,
    success: true,
  });
  return envelope.data;
}

/** Inserts one note with body BEFORE for each owner; returns the new ids in the order of the owners. */
async function seedNotes(request: APIRequestContext, orgId: string, datasourceId: string, owners: string[]): Promise<number[]> {
  const values = owners.map((owner) => `('${owner}', '${BEFORE}')`).join(", ");
  const list = owners.map((owner) => `'${owner}'`).join(", ");
  // A write statement answers its affected row count, not rows, so the ids are read back by a second query.
  const insert = postgresQuery({ id: SEED, name: SEED, datasourceId, sql: `INSERT INTO notes (owner, body) VALUES ${values}`, trigger: "manual" });
  const readIds = postgresQuery({ id: SEED_IDS, name: SEED_IDS, datasourceId, sql: `SELECT id, owner FROM notes WHERE owner IN (${list})`, trigger: "manual" });
  const { appId } = await createApp(request, { orgId, name: "e2e-bulk-seed", dsl: appDsl([], { queries: [insert, readIds] }) });
  await runQuery(request, appId, SEED);
  const rows = await runQuery(request, appId, SEED_IDS);
  return owners.map((owner) => rows.find((row) => row.owner === owner)!.id as number);
}

/** A manual query that reads the bodies of the owners' notes. */
function readNotesQuery(datasourceId: string, owners: string[]): object {
  const list = owners.map((owner) => `'${owner}'`).join(", ");
  const sql = `SELECT owner, body FROM notes WHERE owner IN (${list})`;
  return postgresQuery({ id: READ, name: READ, datasourceId, sql, trigger: "manual" });
}

/** The body of each owner's note, by owner. */
async function bodies(request: APIRequestContext, appId: string): Promise<Record<string, unknown>> {
  return Object.fromEntries((await runQuery(request, appId, READ)).map((row) => [row.owner, row.body]));
}

/** The records of a bulk update that sets the body of these rows to AFTER. */
function recordsFor(ids: number[]): string {
  return JSON.stringify(ids.map((id) => ({ id, body: AFTER })));
}

/** The command of a query as the app is saved now. */
async function savedCommand(request: APIRequestContext, appId: string, queryName: string): Promise<{ filterBy?: GuiFilterRow[] }> {
  const { applicationDSL } = await getAppDsl(request, appId);
  const { queries } = applicationDSL as { queries: { name: string; comp: { command: { filterBy?: GuiFilterRow[] } } }[] };
  return queries.find((query) => query.name === queryName)!.comp.command;
}

test.describe("GUI bulk update with a filter rule", () => {
  test(
    "a bulk update restricted by a filter rule leaves the row the filter excludes",
    { tag: [TAGS.SLOW] },
    async ({ page, apiUser }, testInfo) => {
      const owner = uniqueEmail("bulk", testInfo.workerIndex);
      const other = `${owner}-other`;
      const datasourceId = await createPostgresDatasource(page.request, { orgId: apiUser.orgId, name: DATASOURCE_NAME, connection: postgresConnection() });
      const ids = await seedNotes(page.request, apiUser.orgId, datasourceId, [owner, other]);
      // The excluded row is the first record, so updating only the first record cannot look like a working filter.
      const excludedFirst = [...ids].reverse();
      const { appId } = await createApp(page.request, {
        orgId: apiUser.orgId,
        name: "e2e-bulk-filter",
        dsl: appDsl([], {
          queries: [
            postgresGuiBulkUpdateQuery({ id: BULK, name: BULK, datasourceId, table: NOTES_TABLE, primaryKey: KEY_COLUMN, records: recordsFor(excludedFirst) }),
            readNotesQuery(datasourceId, [owner, other]),
          ],
        }),
      });
      const editor = new EditorPage(page);
      const queries = new QueryPanel(page);
      const row: GuiFilterRow = { column: OWNER_COLUMN, condition: "=", value: `{{"${owner}"}}` };

      await editor.open(appId);
      await queries.selectQuery(BULK);
      await expect(queries.configLabel(FILTER_RULE_LABELS.LABEL), "the Bulk Update offers a filter rule").toBeVisible();
      await expect(queries.filterRows(), "a bulk update without a filter has no row").toHaveCount(0);
      await queries.addFilterRow();
      await queries.setFilterRowColumn(0, row.column);
      await queries.setFilterRowValue(0, row.value);
      await expect
        .poll(async () => (await savedCommand(page.request, appId, BULK)).filterBy, { timeout: SAVE_POLL_TIMEOUT_MS, message: "the saved filter" })
        .toEqual([row]);
      expect(await bodies(page.request, appId), "before the run").toEqual({ [owner]: BEFORE, [other]: BEFORE });

      await queries.run();

      await expect(queries.runSuccessful(BULK), "the bulk update ran").toBeVisible();
      expect(await bodies(page.request, appId), "only the row the filter matches is updated").toEqual({ [owner]: AFTER, [other]: BEFORE });
    },
  );

  test(
    "a bulk update saved before the filter rule existed still runs after the editor saved the app",
    { tag: [TAGS.SLOW] },
    async ({ page, apiUser }, testInfo) => {
      const owner = `${uniqueEmail("bulk", testInfo.workerIndex)}-legacy`;
      const datasourceId = await createPostgresDatasource(page.request, { orgId: apiUser.orgId, name: DATASOURCE_NAME, connection: postgresConnection() });
      const ids = await seedNotes(page.request, apiUser.orgId, datasourceId, [owner]);
      const { appId } = await createApp(page.request, {
        orgId: apiUser.orgId,
        name: "e2e-bulk-legacy",
        dsl: appDsl([text({ id: MARKER_ID, name: MARKER, text: "unsaved", testId: "e2e-bulk-marker" })], {
          queries: [
            postgresGuiBulkUpdateQuery({ id: LEGACY, name: LEGACY, datasourceId, table: NOTES_TABLE, primaryKey: KEY_COLUMN, records: recordsFor(ids) }),
            readNotesQuery(datasourceId, [owner]),
          ],
        }),
      });
      const editor = new EditorPage(page);
      const markerText = `p6-test2-${owner}`;

      // The editor saves the whole app at once, so the saved marker shows that it has written `legacy` again too.
      await editor.open(appId);
      await editor.selectInComponentList(MARKER);
      await new PropertyPanel(page).setFirstFieldExpression(markerText);
      await expect
        .poll(
          async () => {
            const { applicationDSL } = await getAppDsl(page.request, appId);
            return (applicationDSL as { ui: { items: Record<string, { comp: { text: string } }> } }).ui.items[MARKER_ID]?.comp.text;
          },
          { timeout: SAVE_POLL_TIMEOUT_MS, message: "the editor saved the app" },
        )
        .toBe(markerText);

      expect((await savedCommand(page.request, appId, LEGACY)).filterBy ?? [], "the editor wrote no filter row, blank or other").toEqual([]);
      expect(await bodies(page.request, appId), "before the run").toEqual({ [owner]: BEFORE });

      await runQuery(page.request, appId, LEGACY);

      expect(await bodies(page.request, appId), "the saved bulk update still updates its row").toEqual({ [owner]: AFTER });
    },
  );

  test(
    "the last filter row of a bulk update can be removed",
    { tag: [TAGS.SLOW] },
    async ({ page, apiUser }) => {
      const datasourceId = await createPostgresDatasource(page.request, { orgId: apiUser.orgId, name: DATASOURCE_NAME, connection: postgresConnection() });
      const row: GuiFilterRow = { column: OWNER_COLUMN, condition: "=", value: "nobody" };
      const { appId } = await createApp(page.request, {
        orgId: apiUser.orgId,
        name: "e2e-bulk-delete-filter",
        dsl: appDsl([], {
          queries: [
            // never run: the records are empty
            postgresGuiBulkUpdateQuery({ id: BULK, name: BULK, datasourceId, table: NOTES_TABLE, primaryKey: KEY_COLUMN, records: "[]", filterBy: [row] }),
          ],
        }),
      });
      const editor = new EditorPage(page);
      const queries = new QueryPanel(page);

      await editor.open(appId);
      await queries.selectQuery(BULK);
      await expect(queries.configLabel(FILTER_RULE_LABELS.LABEL), "the Bulk Update offers a filter rule").toBeVisible();
      await expect(queries.filterRows(), "the saved row is shown").toHaveCount(1);
      expect((await savedCommand(page.request, appId, BULK)).filterBy, "before the delete").toEqual([row]);

      await queries.deleteFilterRow(0);

      await expect(queries.filterRows(), "no row is left").toHaveCount(0);
      await expect
        .poll(async () => (await savedCommand(page.request, appId, BULK)).filterBy, { timeout: SAVE_POLL_TIMEOUT_MS, message: "the saved filter" })
        .toEqual([]);
    },
  );
});
