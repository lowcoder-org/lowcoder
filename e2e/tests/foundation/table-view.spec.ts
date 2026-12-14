import { expect, test } from "../../src/fixtures";
import { TableView } from "../../src/pages/TableView";

const COMP_NAME = "table1";
const TABLE_HTML = `<div data-comp-name="${COMP_NAME}"><table><tbody>
  <tr class="ant-table-measure-row"><td></td></tr>
  <tr class="ant-table-row"><td>shown</td><td><div class="editing-wrapper"><input value="alpha"></div></td></tr>
</tbody></table></div>`;

test.describe("TableView cell editor", () => {
  test("cellEditor is the editor of that one cell, and none for a cell that shows its value", async ({ page }) => {
    await page.setContent(TABLE_HTML);
    const table = new TableView(page, COMP_NAME);

    await expect(table.cellEditor(0, 1).locator("input"), "the open cell").toHaveValue("alpha");
    await expect(table.cellEditor(0, 0), "the closed cell").toHaveCount(0);
  });
});

const entry = (label: string) => `<div><label><input type="checkbox" checked></label><p>${label}</p></div>`;
const CHOOSER_HTML = `<div data-comp-name="${COMP_NAME}"><span class="column-setting" onclick="document.querySelector('.ant-popover').style.display = 'block'">icon</span></div>
  <div class="ant-popover" style="display: none"><span>Column Shows</span><div>${entry("body")}${entry("body two")}</div><div>${entry("Select All")}</div></div>`;

test.describe("TableView column chooser", () => {
  test("openColumnChooser, columnChooserLabels and setColumnChooserItem act on the entry of the exact title", async ({ page }) => {
    await page.setContent(CHOOSER_HTML);
    const table = new TableView(page, COMP_NAME);

    await table.openColumnChooser();
    expect(await table.columnChooserLabels(), "without the title and Select All").toEqual(["body", "body two"]);

    await table.setColumnChooserItem("body", false);
    await expect(table.columnChooserCheckbox("body two"), "the neighbour is untouched").toBeChecked();
    await expect(table.columnChooserCheckbox("Select All"), "the footer is untouched").toBeChecked();
    await table.setColumnChooserItem("body", true);
    await table.setColumnChooserItem("Select All", false);
  });
});
