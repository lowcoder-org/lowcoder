import { expect, test } from "../../src/fixtures";
import { QueryPanel } from "../../src/pages/QueryPanel";

/** The markup of the editor's query list and open query, reduced to what the page object reads (copied from the running editor). */
const entry = (name: string): string =>
  `<div data-entry="${name}"><img alt=""><div><div><div class="taco-edit-text-wrapper"><div class="taco-edit-text-body">${name}</div></div></div></div><svg tabindex="-1" width="20" height="20"></svg></div>`;
const PANEL_HTML = `${entry("orders2")}${entry("orders")}
<div id="clicked"></div><div id="title"></div><div class="tooltipLabel"><span>Operation</span></div>
<script>
  document.querySelectorAll("[data-entry]").forEach((row) => row.addEventListener("click", () => {
    document.getElementById("clicked").textContent += "[" + row.dataset.entry + "]";
    document.getElementById("title").innerHTML = '<div class="taco-edit-text-wrapper"><div class="taco-edit-text-body">' + row.dataset.entry + "</div></div>";
  }));
</script>`;

/** A filter row as `FilterComp` renders it: column select, condition select, value editor, then the bin icon of `KeyValueList`. */
const filterRow = (name: string): string =>
  `<div data-row="${name}"><div><div class="ant-select" data-select="column">column</div><div class="ant-select">=</div>` +
  `<div class="cm-content" contenteditable="true">old</div></div><svg width="16" height="16"></svg></div>`;
/**
 * The configuration of a GUI query reduced to what the filter methods read (the structure of the client's rendered
 * property view): another labelled block with its own add button and rows, then the "Filter Rule" block.
 */
const FILTER_HTML = `<div>
<div><div><div class="tooltipLabel"><span>Update List</span></div></div><div><div>
  ${filterRow("other")}<button data-button-type="normal" data-add="other">Add</button></div></div></div>
<div><div><div class="tooltipLabel"><span>Filter Rule</span></div></div><div><div><div>
  ${filterRow("first")}${filterRow("second")}<button data-button-type="normal" data-add="filter"><svg width="8" height="8"></svg><span>Add</span></button></div></div></div></div>
</div>
<div class="ant-select-dropdown ant-select-dropdown-hidden"><div class="ant-select-item-option"><div>owner</div></div></div>
<div id="open"></div><div id="log"></div>
<script>
  const log = (text) => { document.getElementById("log").textContent += "[" + text + "]"; };
  document.querySelectorAll("[data-add]").forEach((button) => button.addEventListener("click", () => log("add " + button.dataset.add)));
  document.querySelectorAll("[data-row]").forEach((row) => {
    row.querySelector(":scope > svg").addEventListener("click", () => log("delete " + row.dataset.row));
    row.querySelector("[data-select]").addEventListener("click", () => {
      const dropdown = document.createElement("div");
      dropdown.className = "ant-select-dropdown";
      dropdown.innerHTML = '<div role="option">owner</div><div class="ant-select-item-option"><div>owner</div></div><div class="ant-select-item-option"><div>owner_id</div></div>';
      dropdown.querySelectorAll(".ant-select-item-option").forEach((option) =>
        option.addEventListener("click", () => log("column " + row.dataset.row + "=" + option.textContent)));
      document.getElementById("open").replaceChildren(dropdown);
    });
  });
</script>`;

test.describe("QueryPanel filter rule", () => {
  test("filterRows are the rows of the filter rule only", async ({ page }) => {
    await page.setContent(FILTER_HTML);
    const panel = new QueryPanel(page);

    await expect(panel.filterRows(), "two filter rows; the other block's row does not count").toHaveCount(2);
    await expect(panel.filterRows().nth(1), "in document order").toHaveAttribute("data-row", "second");
  });

  test("addFilterRow, setFilterRowColumn, setFilterRowValue and deleteFilterRow act on the filter rule's own controls", async ({ page }) => {
    await page.setContent(FILTER_HTML);
    const panel = new QueryPanel(page);

    await panel.addFilterRow();
    await panel.setFilterRowColumn(1, "owner");
    await panel.setFilterRowValue(1, '{{"e2e"}}');
    await panel.deleteFilterRow(0);

    await expect(page.locator("#log"), "the filter's add button, the second row's exact option, the first row's bin").toHaveText(
      "[add filter][column second=owner][delete first]",
    );
    await expect(panel.filterRows().nth(1).locator(".cm-content"), "the value is replaced, braces as given").toHaveText('{{"e2e"}}');
    await expect(panel.filterRows().nth(0).locator(".cm-content"), "the other row keeps its value").toHaveText("old");
  });
});

test.describe("QueryPanel list and configuration", () => {
  test("selectQuery clicks the list entry of the exact name, also when the title already shows another query", async ({ page }) => {
    await page.setContent(PANEL_HTML);
    const panel = new QueryPanel(page);

    await panel.selectQuery("orders");
    await panel.selectQuery("orders2");
    await panel.selectQuery("orders");

    await expect(page.locator("#clicked"), "the entries clicked, never the one whose name only contains it, never the title").toHaveText("[orders][orders2][orders]");
  });

  test("changeSetField is the row at that position", async ({ page }) => {
    await page.setContent('<input placeholder="field" value="first"><input placeholder="field" value="second"><input placeholder="fieldValue" value="other">');
    const panel = new QueryPanel(page);

    await expect(panel.changeSetField(1), "the second row").toHaveValue("second");
    await expect(panel.changeSetField(2), "no third row: another placeholder does not count").toHaveCount(0);
  });

  test("lintErrorRanges are the error ranges of the last code editor only", async ({ page }) => {
    await page.setContent(
      '<div class="cm-content"><span class="cm-lintRange cm-lintRange-error">elsewhere</span></div>' +
        '<div class="cm-content">const <span class="cm-lintRange cm-lintRange-error">unused</span> = ' +
        '<span class="cm-lintRange cm-lintRange-warning">warned</span><span class="cm-lintPoint cm-lintPoint-error"></span></div>',
    );
    const panel = new QueryPanel(page);

    await expect(panel.lintErrorRanges(), "no warning, no point, nothing of another editor").toHaveText(["unused"]);
  });

  test("configLabel finds a configuration label that is there and none that is not", async ({ page }) => {
    await page.setContent(PANEL_HTML);
    const panel = new QueryPanel(page);

    await expect(panel.configLabel("Operation"), "present").toHaveCount(1);
    await expect(panel.configLabel("Headers"), "absent").toHaveCount(0);
  });
});
