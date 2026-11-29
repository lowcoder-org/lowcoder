import type { Page } from "@playwright/test";
import type { RegisteredUser } from "../../src/api/client";
import { openSeededView } from "../../src/components/scenario";
import { component, stackItems, table, type DslItem } from "../../src/dsl/builders";
import { expect, test } from "../../src/fixtures";
import { expectCountStays } from "../../src/logic/helpers";
import { TableView } from "../../src/pages/TableView";

/** A column whose "Hide" is true is never shown, so the table's column chooser must not offer it. */
const DATA = '[{"id":1,"body":"b","note":"n"}]';
const HIDDEN = "HiddenID";
const SHOWN = "body";
/** A second visible column: with none left the table drops its toolbar, and the chooser with it. */
const OTHER = "note";

const tableWithHidden = (): DslItem =>
  table({ id: "t", name: "table1", testId: "t", data: DATA, selectionMode: "close", toolbar: { columnSetting: true }, columns: [{ dataIndex: "id", title: HIDDEN, hide: "true" }, { dataIndex: SHOWN }, { dataIndex: OTHER }] });

function tableLiteWithHidden(): DslItem {
  const column = (dataIndex: string, title: string, hide: string) => ({ title, showTitle: true, isCustom: false, dataIndex, hide, render: { compType: "text", comp: { text: "{{currentCell}}" } } });
  return component("tableLite", { id: "l", testId: "l", comp: { data: DATA, columns: [column("id", HIDDEN, "true"), column(SHOWN, SHOWN, ""), column(OTHER, OTHER, "")], toolbar: { columnSetting: true } } });
}

async function openTable(page: Page, apiUser: RegisteredUser, item: DslItem, compName: string): Promise<TableView> {
  await openSeededView(page, apiUser.orgId, "e2e-column-chooser", stackItems([item]));
  const view = new TableView(page, compName);
  await expect(view.headerCell(SHOWN), "control: the visible column is shown").toBeVisible();
  await expectCountStays(page, view.headerCell(HIDDEN), 0, "control: the hidden column is not shown");
  return view;
}

async function expectChooserWithoutHidden(view: TableView): Promise<void> {
  // Both assertions are made on one reading: the entries render a moment after the popover, and an empty reading holds
  // no hidden column either.
  let labels: string[] = [];
  await expect
    .poll(async () => (labels = await view.columnChooserLabels()), { message: "control: the chooser offers the visible columns" })
    .toEqual(expect.arrayContaining([SHOWN, OTHER]));
  expect(labels, "the hidden column is not offered").not.toContain(HIDDEN);
}

test("a hidden column is not offered in the table's column chooser", async ({ page, apiUser }) => {
  const view = await openTable(page, apiUser, tableWithHidden(), "table1");

  await view.openColumnChooser();

  await expectChooserWithoutHidden(view);
});

test("a hidden column is not offered in the table lite's column chooser", async ({ page, apiUser }) => {
  const view = await openTable(page, apiUser, tableLiteWithHidden(), "tableLite1");

  // The lite toolbar's icon is drawn 0 by 0 (its SVG has no size), so it cannot be clicked: the event is sent to it.
  // This test covers what the chooser offers, not that a user can open it.
  await view.scope.locator(".column-setting").dispatchEvent("click");
  await view.columnChooser.waitFor();

  await expectChooserWithoutHidden(view);
});

test("a column unchecked in the chooser leaves the table and returns when checked", async ({ page, apiUser }) => {
  const view = await openTable(page, apiUser, tableWithHidden(), "table1");
  await view.openColumnChooser();

  await view.setColumnChooserItem(SHOWN, false);
  await expect(view.headerCell(SHOWN), "the column left the table").toHaveCount(0);
  await view.setColumnChooserItem(SHOWN, true);

  await expect(view.headerCell(SHOWN), "and returned").toBeVisible();
});

test("select all keeps a hidden column hidden", async ({ page, apiUser }) => {
  const view = await openTable(page, apiUser, tableWithHidden(), "table1");
  await view.openColumnChooser();
  await view.setColumnChooserItem(SHOWN, false);
  await expect(view.headerCell(SHOWN), "control: something for Select All to change").toHaveCount(0);

  await view.setColumnChooserItem("Select All", true);

  await expect(view.headerCell(SHOWN), "Select All acted").toBeVisible();
  await expectCountStays(page, view.headerCell(HIDDEN), 0, "the hidden column stays hidden");
});
