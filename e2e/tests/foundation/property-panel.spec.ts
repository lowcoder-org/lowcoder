import { expect, test } from "../../src/fixtures";
import { EditorPage } from "../../src/pages/EditorPage";
import { PropertyPanel } from "../../src/pages/PropertyPanel";

test.describe("PropertyPanel control labels", () => {
  test("selectInComponentList picks the tree item of the exact name, not one that contains it", async ({ page }) => {
    await page.setContent(`<div role="tree"><div role="treeitem">multiSelect1</div><div role="treeitem" onclick="document.querySelector('.cypress-right-content').textContent = 'select1'">select1</div></div><div class="cypress-right-content"></div>`);

    await new EditorPage(page).selectInComponentList("select1");

    await expect(new PropertyPanel(page).controlLabel("select1")).toHaveCount(1);
  });

  test("openComponentMenu opens the header's menu, and componentMenuEntries reads the visible popover only", async ({ page }) => {
    const menu = (entries: string, shown: boolean) => `<div class="ant-popover" style="display: ${shown ? "block" : "none"}"><div class="ant-popover-inner-content"><div></div>${entries}</div></div>`;
    await page.setContent(`<div class="cypress-right-content"><svg tabindex="-1" width="10" height="10" onclick="document.querySelector('.ant-popover:last-of-type').style.display = 'block'"><rect width="10" height="10"></rect></svg></div>
      ${menu("<div><span>Closed entry</span></div>", false)}${menu("<div><span>View Documentation</span></div><div><span>Delete</span></div>", false)}`);
    const panel = new PropertyPanel(page);

    await panel.openComponentMenu();

    await expect(panel.componentMenuEntries).toHaveText(["View Documentation", "Delete"]);
  });

  test("openComponentMenu refuses to read while another popover is visible", async ({ page }) => {
    const popover = (entry: string) => `<div class="ant-popover"><div class="ant-popover-inner-content"><span>${entry}</span></div></div>`;
    await page.setContent(`<div class="cypress-right-content"><svg tabindex="-1" width="10" height="10"><rect width="10" height="10"></rect></svg></div>${popover("Menu entry")}${popover("Other popover")}`);

    await expect(new PropertyPanel(page).openComponentMenu()).rejects.toThrow("one popover is open");
  });

  test("controlLabel is the exact label inside the right panel only", async ({ page }) => {
    await page.setContent('<div class="cypress-right-content"><label>Allow</label><label>Allow Custom Tags</label></div><label>Only Outside</label><label>Allow</label>');
    const panel = new PropertyPanel(page);

    await expect(panel.controlLabel("Allow"), "the exact text, not the longer label or the one outside").toHaveCount(1);
    await expect(panel.controlLabel("Only Outside"), "nothing outside the panel").toHaveCount(0);
  });
});
