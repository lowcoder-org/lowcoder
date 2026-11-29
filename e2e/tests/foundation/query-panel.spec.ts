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

  test("configLabel finds a configuration label that is there and none that is not", async ({ page }) => {
    await page.setContent(PANEL_HTML);
    const panel = new QueryPanel(page);

    await expect(panel.configLabel("Operation"), "present").toHaveCount(1);
    await expect(panel.configLabel("Headers"), "absent").toHaveCount(0);
  });
});
