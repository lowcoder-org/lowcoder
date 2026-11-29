import type { Page } from "@playwright/test";
import { createApp, getAppDsl, type RegisteredUser } from "../../src/api/client";
import { API_OK, API_PATHS, SAVE_POLL_TIMEOUT_MS } from "../../src/constants";
import { appDsl, jsQuery } from "../../src/dsl/builders";
import { expect, test } from "../../src/fixtures";
import { EditorPage } from "../../src/pages/EditorPage";
import { QueryPanel } from "../../src/pages/QueryPanel";

/**
 * The field names of a Google Sheets query's change set in the editor. The queries are never run and the data source holds no
 * credential (an empty service account), so nothing can be asked of Google.
 */
const SHEETS = [
  { name: "sheetA", spreadsheetId: "fixture-sheet-a", column: "field_A" },
  { name: "sheetB", spreadsheetId: "fixture-sheet-b", column: "field_B" },
] as const;

async function openSheetsApp(page: Page, apiUser: RegisteredUser): Promise<{ appId: string; panel: QueryPanel }> {
  const response = await page.request.post(API_PATHS.DATASOURCES, {
    data: { name: "e2e-sheets", type: "googleSheets", organizationId: apiUser.orgId, datasourceConfig: { serviceAccount: "{}" } },
  });
  const created = (await response.json()) as { code: number; data: { id: string } };
  expect(created.code, "the data source is created").toBe(API_OK);
  const queries = SHEETS.map(({ name, spreadsheetId, column }) => ({
    // the settings every query carries, as a saved query has them; the plugin and its form replace the JavaScript parts
    ...(jsQuery({ id: name, name, script: "" }) as Record<string, unknown>),
    compType: "googleSheets",
    datasourceId: created.data.id,
    comp: { commandType: "appendData", command: { spreadsheetId, sheetName: "Sheet1", changeSet: { compType: "KEY_VALUE_PAIRS", comp: [{ column, value: "1" }] } } },
  }));
  const { appId } = await createApp(page.request, { orgId: apiUser.orgId, name: "e2e-sheets", dsl: appDsl([], { queries }) });
  await new EditorPage(page).open(appId);
  return { appId, panel: new QueryPanel(page) };
}

/** Selects a query and waits until the panel shows its spreadsheet id, which only that query holds. */
async function select(page: Page, panel: QueryPanel, sheet: (typeof SHEETS)[number]): Promise<void> {
  await panel.selectQuery(sheet.name);
  await expect(page.locator(".cm-content").filter({ hasText: sheet.spreadsheetId }), `control: the panel shows ${sheet.name}`).toBeVisible();
}

test("the change-set field shows the field of the query selected in the editor", async ({ page, apiUser }) => {
  const { panel } = await openSheetsApp(page, apiUser);

  await select(page, panel, SHEETS[0]);
  await expect(panel.changeSetField(0), "control: the first query's field").toHaveValue(SHEETS[0].column);
  await select(page, panel, SHEETS[1]);

  await expect(panel.changeSetField(0), "the field of the query now selected").toHaveValue(SHEETS[1].column);
});

test("typing in the change-set field writes only into the selected query", async ({ page, apiUser }) => {
  const { appId, panel } = await openSheetsApp(page, apiUser);
  const savedColumns = async (): Promise<string[]> => {
    const dsl = (await getAppDsl(page.request, appId)).applicationDSL as { queries: { comp: { command: { changeSet: { comp: { column: string }[] } } } }[] };
    return dsl.queries.map((query) => query.comp.command.changeSet.comp[0]!.column);
  };
  await select(page, panel, SHEETS[0]);
  await select(page, panel, SHEETS[1]);

  await panel.changeSetField(0).press("End");
  await panel.changeSetField(0).pressSequentially("_x");

  await expect.poll(savedColumns, { timeout: SAVE_POLL_TIMEOUT_MS, message: "the saved fields of both queries" }).toEqual([SHEETS[0].column, `${SHEETS[1].column}_x`]);
});
