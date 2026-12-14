import { createApp } from "../../src/api/client";
import { appDsl, table } from "../../src/dsl/builders";
import { expect, test } from "../../src/fixtures";
import { EditorPage } from "../../src/pages/EditorPage";
import { PropertyPanel } from "../../src/pages/PropertyPanel";
import { TableView } from "../../src/pages/TableView";

/**
 * A table column whose type is changed in the property panel changes in every row, also in a row whose cell was edited in the
 * editor before. An edit gives the row an instance of its own (`withMultiContext` keeps it in `__map__`), and the type
 * dropdown dispatched on the column's template, which does not reach those instances: the edited row kept the old type
 * (`handleTypeChange` in client/packages/lowcoder/src/comps/comps/tableComp/column/columnTypeComp.tsx).
 */
const TABLE_NAME = "table1";
const COLUMN = "name";
const EDITED_ROW = 1;
const OTHER_ROW = 0;
const NAME_COLUMN_INDEX = 0;
const EDITED_VALUE = "edited";
/** A type whose cell is a link (`a`), which a text cell is not. */
const NEW_TYPE_LABEL = "Link";
const DATA = "{{[{ id: 1, name: 'first' }, { id: 2, name: 'second' }]}}";

test("a column's new type reaches the row whose cell was edited before", async ({ page, apiUser }) => {
  const seeded = table({ id: "tb1", name: TABLE_NAME, data: DATA, columns: [{ dataIndex: COLUMN, editable: true }], testId: "e2e-table" });
  const { appId } = await createApp(page.request, { orgId: apiUser.orgId, name: "e2e-column-type", dsl: appDsl([seeded]) });
  const editor = new EditorPage(page);
  const properties = new PropertyPanel(page);
  const view = new TableView(page, TABLE_NAME);
  await editor.open(appId);
  const editedCell = view.cell(EDITED_ROW, NAME_COLUMN_INDEX);
  await editedCell.dblclick();
  await page.keyboard.press("ControlOrMeta+A");
  await page.keyboard.type(EDITED_VALUE);
  await page.keyboard.press("Enter");
  await expect(editedCell, "the cell shows the edit").toHaveText(EDITED_VALUE);
  await expect(view.cell(OTHER_ROW, NAME_COLUMN_INDEX).locator("a"), "before: no cell is a link").toHaveCount(0);
  await expect(editedCell.locator("a"), "before: the edited cell is not a link").toHaveCount(0);

  await editor.selectInComponentList(TABLE_NAME);
  await properties.openColumnSettings(COLUMN);
  await properties.chooseColumnType(NEW_TYPE_LABEL);

  await expect(view.cell(OTHER_ROW, NAME_COLUMN_INDEX).locator("a"), "the row that was not edited is a link").toHaveCount(1);
  await expect(editedCell.locator("a"), "the edited row is a link too").toHaveCount(1);
});
