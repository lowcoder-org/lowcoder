import type { Page } from "@playwright/test";
import { createApp, createModule, publishApp } from "../../src/api/client";
import { appDsl, moduleInstance, stackItems } from "../../src/dsl/builders";
import { expect, test } from "../../src/fixtures";
import {
  appWithOverlay,
  moduleWithOverlay,
  OVERLAY_OPEN_BUTTON_ID,
  OVERLAY_TEXT,
  OVERLAY_TEXT_ID,
  OVERLAYS,
  PAGE_TEXT_NAME,
  type Overlay,
} from "../../src/modules/moduleOverlays";
import { AppViewPage } from "../../src/pages/AppViewPage";
import { EditorPage } from "../../src/pages/EditorPage";
import { clickAtCentre, receivesPointer } from "../../src/pages/hitTest";

/**
 * A drawer or a modal that is open while the editor is, in the editor of an app and in the editor of a module. An overlay is
 * drawn into the canvas container of the editor when there is one (`comps/hooks/drawerComp.tsx`, `comps/hooks/modalComp.tsx`:
 * `document.querySelector('#__canvas_container__') || document.body`), so the canvas of a module's editor carries that id too
 * (`comps/comps/moduleContainerComp/moduleLayoutComp.tsx`); with an id of its own the overlay was drawn into the page and covered
 * the whole editor, the insert panel included.
 */
const DEFECT = { annotation: { type: "defect", description: "D-115" } };
const MODULE_NAME = "e2e-overlay-module";
const HOST_NAME = "e2e-overlay-host";
const MODULE_INSTANCE_NAME = "module1";

/**
 * Opens the editor of the module or app `appId`, selects the overlay in the list (which opens it) and waits for its text.
 * A module's editor opens on the Settings tab of the left panel: its State tab holds the list.
 */
async function openEditorWithOpenOverlay(page: Page, appId: string, overlay: Overlay, inModule: boolean): Promise<EditorPage> {
  const editor = new EditorPage(page);
  await editor.open(appId);
  if (inModule) {
    await editor.stateTab.click();
  }
  await expect(page.getByTestId(OVERLAY_TEXT_ID), `the ${overlay.compType} is closed before it is selected`).toHaveCount(0);
  await editor.selectInComponentList(overlay.name);
  await expect(page.getByTestId(OVERLAY_TEXT_ID), `selecting ${overlay.name} opens it`).toHaveText(OVERLAY_TEXT);
  return editor;
}

for (const overlay of Object.values(OVERLAYS)) {
  test.describe(`${overlay.compType} in the editor of a module`, () => {
    test(`the insert panel opens while a ${overlay.compType} is open`, DEFECT, async ({ page, apiUser }) => {
      const { appId } = await createModule(page.request, { orgId: apiUser.orgId, name: MODULE_NAME, dsl: moduleWithOverlay(overlay) });
      const editor = await openEditorWithOpenOverlay(page, appId, overlay, true);
      await expect(editor.insertTiles, "before: the insert panel is not open").toHaveCount(0);

      await clickAtCentre(page, editor.insertTab);

      await expect(editor.insertTiles.first(), "the insert panel lists components").toBeVisible();
    });

    test(`the component list is not covered by a ${overlay.compType} that is open`, DEFECT, async ({ page, apiUser }) => {
      const { appId } = await createModule(page.request, { orgId: apiUser.orgId, name: MODULE_NAME, dsl: moduleWithOverlay(overlay) });
      const editor = await openEditorWithOpenOverlay(page, appId, overlay, true);

      expect(
        await receivesPointer(page.getByRole("treeitem", { name: PAGE_TEXT_NAME, exact: true })),
        `a pointer on ${PAGE_TEXT_NAME} in the component list reaches it`,
      ).toBe(true);
    });
  });

  test.describe(`${overlay.compType} in the editor of an app (control)`, () => {
    test(`the insert panel opens while a ${overlay.compType} is open`, async ({ page, apiUser }) => {
      const { appId } = await createApp(page.request, { orgId: apiUser.orgId, name: HOST_NAME, dsl: appWithOverlay(overlay) });
      const editor = await openEditorWithOpenOverlay(page, appId, overlay, false);
      await expect(editor.insertTiles, "before: the insert panel is not open").toHaveCount(0);

      await clickAtCentre(page, editor.insertTab);

      await expect(editor.insertTiles.first(), "the insert panel lists components").toBeVisible();
    });

    test(`the component list is not covered by a ${overlay.compType} that is open`, async ({ page, apiUser }) => {
      const { appId } = await createApp(page.request, { orgId: apiUser.orgId, name: HOST_NAME, dsl: appWithOverlay(overlay) });
      const editor = await openEditorWithOpenOverlay(page, appId, overlay, false);

      expect(
        await receivesPointer(page.getByRole("treeitem", { name: PAGE_TEXT_NAME, exact: true })),
        `a pointer on ${PAGE_TEXT_NAME} in the component list reaches it`,
      ).toBe(true);
    });
  });

  test(`a module's ${overlay.compType} opens from the module's button in the published app and shows its content (control)`, async ({ page, apiUser }) => {
    const { appId: moduleId } = await createModule(page.request, {
      orgId: apiUser.orgId,
      name: MODULE_NAME,
      dsl: moduleWithOverlay(overlay, { withOpenButton: true }),
    });
    await publishApp(page.request, moduleId);
    const hostDsl = appDsl(stackItems([moduleInstance({ id: "m1", name: MODULE_INSTANCE_NAME, moduleId })]));
    const { appId } = await createApp(page.request, { orgId: apiUser.orgId, name: HOST_NAME, dsl: hostDsl });
    await publishApp(page.request, appId);
    const view = new AppViewPage(page);
    await view.open(appId);
    const open = view.inModule(MODULE_INSTANCE_NAME).getByTestId(OVERLAY_OPEN_BUTTON_ID).getByRole("button");
    await expect(open, "the module's button is shown").toBeVisible();
    await expect(page.getByTestId(OVERLAY_TEXT_ID), `the ${overlay.compType} is closed before the click`).toHaveCount(0);

    await open.click();

    await expect(page.getByTestId(OVERLAY_TEXT_ID), `the ${overlay.compType} shows its text once opened`).toHaveText(OVERLAY_TEXT);
  });
}
