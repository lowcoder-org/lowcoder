import { expect, test } from "../../src/fixtures";
import {
  appWithOverlay,
  moduleWithOverlay,
  OVERLAYS,
  OVERLAY_OPEN_BUTTON_ID,
  OVERLAY_TEXT,
  OVERLAY_TEXT_ID,
  PAGE_TEXT_NAME,
} from "../../src/modules/moduleOverlays";
import { EditorPage } from "../../src/pages/EditorPage";
import { clickAtCentre, receivesPointer } from "../../src/pages/hitTest";

const COVER = `<div id="cover" style="position:fixed;inset:0;background:#0003"></div>`;
const TARGET = `<button id="target" style="position:absolute;left:20px;top:20px;width:80px;height:30px" onclick="document.title='target'">Go</button>`;

test.describe("pointer hit test helpers", () => {
  test("receivesPointer is true for an element nothing is drawn over, and for the element under a cover it is false", async ({ page }) => {
    await page.setContent(TARGET);
    await expect.poll(() => receivesPointer(page.locator("#target")), "nothing covers the button").toBe(true);

    await page.setContent(`${TARGET}${COVER}`);
    await expect.poll(() => receivesPointer(page.locator("#target")), "the cover is over the button").toBe(false);
  });

  test("receivesPointer is true when the topmost element is a descendant of the target", async ({ page }) => {
    await page.setContent(`<div id="tab" style="position:absolute;left:20px;top:20px;width:80px;height:30px"><span style="display:block;width:80px;height:30px">Insert</span></div>`);

    expect(await receivesPointer(page.locator("#tab"))).toBe(true);
  });

  test("clickAtCentre clicks what is at the centre of the element, an overlay over it included", async ({ page }) => {
    await page.setContent(`${TARGET}<script>document.title='none'</script>`);
    await clickAtCentre(page, page.locator("#target"));
    await expect(page, "the click reached the button").toHaveTitle("target");

    await page.setContent(`${TARGET}${COVER.replace("></div>", ` onclick="document.title='cover'"></div>`)}<script>document.title='none'</script>`);
    await clickAtCentre(page, page.locator("#target"));
    await expect(page, "the click landed on the cover, as a user's would").toHaveTitle("cover");
  });

  test("clickAtCentre fails for an element that is not shown", async ({ page }) => {
    await page.setContent(`<div id="gone" style="display:none">x</div>`);

    await expect(clickAtCentre(page, page.locator("#gone"))).rejects.toThrow("not shown");
  });
});

test.describe("EditorPage tab and tile locators", () => {
  test("insertTab, stateTab and insertTiles find the Insert tab, the State tab and the component tiles", async ({ page }) => {
    await page.setContent(`
      <div role="tablist"><div role="tab">Insert</div><div role="tab">State machine</div><div role="tab">State</div></div>
      <div data-testid="insert-comp-button"></div><div data-testid="insert-comp-text"></div><div data-testid="other"></div>`);
    const editor = new EditorPage(page);

    await expect(editor.insertTab).toHaveCount(1);
    await expect(editor.stateTab, "the exact name, not the longer one").toHaveText("State");
    await expect(editor.insertTiles, "only the tiles").toHaveCount(2);
  });
});

test.describe("overlay DSL builders", () => {
  test("moduleWithOverlay keeps the hooks every app has and adds the overlay with its text", () => {
    const drawer = moduleWithOverlay(OVERLAYS.drawer) as { ui: { compType: string }; hooks: Array<{ compType: string; name: string; comp: object }> };

    expect(drawer.ui.compType).toBe("module");
    const added = drawer.hooks.at(-1)!;
    expect([added.compType, added.name]).toEqual([OVERLAYS.drawer.compType, OVERLAYS.drawer.name]);
    expect(JSON.stringify(added.comp), "the overlay's container holds its text").toContain(OVERLAY_TEXT);
    expect(JSON.stringify(added.comp)).toContain(OVERLAY_TEXT_ID);
    expect(drawer.hooks.length, "the base hooks come first").toBeGreaterThan(1);
  });

  test("the module's page has the named text, and the open button only on request", () => {
    const without = JSON.stringify(moduleWithOverlay(OVERLAYS.modal));
    const withButton = JSON.stringify(moduleWithOverlay(OVERLAYS.modal, { withOpenButton: true }));

    expect(without).toContain(PAGE_TEXT_NAME);
    expect(without).not.toContain(OVERLAY_OPEN_BUTTON_ID);
    expect(withButton).toContain(OVERLAY_OPEN_BUTTON_ID);
    expect(withButton, "the button runs the overlay's open method").toContain(OVERLAYS.modal.openMethod);
  });

  test("appWithOverlay puts the overlay among the hooks of an app page that has the named text", () => {
    const dsl = appWithOverlay(OVERLAYS.modal) as { hooks: Array<{ compType: string; name: string }> };

    expect([dsl.hooks.at(-1)!.compType, dsl.hooks.at(-1)!.name]).toEqual([OVERLAYS.modal.compType, OVERLAYS.modal.name]);
    expect(JSON.stringify(dsl)).toContain(PAGE_TEXT_NAME);
  });
});
