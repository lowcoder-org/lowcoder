import type { Page } from "@playwright/test";
import { createApp } from "../../src/api/client";
import { BUTTON_COMP_TYPE, BUTTON_SEARCH_TEXT } from "../../src/constants";
import { appDsl, containerOf, table, text, type DslItem } from "../../src/dsl/builders";
import { expect, test } from "../../src/fixtures";
import { EditorPage } from "../../src/pages/EditorPage";
import { PropertyPanel } from "../../src/pages/PropertyPanel";

/**
 * Issue #2219: the "Configure Expanded View" modal of a table closed whenever a component was added to it, removed from it
 * or one of its properties was changed, and its width did not fit the editor: it was as wide as the table, then 75% of the window,
 * which is wider than the space between the side panels, so the modal was cut off at the edges of the canvas container
 * (`CanvasContainer` has `contain: paint`). It fills the container. The modal is `ModalConfigView`
 * (`client/packages/lowcoder/src/comps/controls/slotControl.tsx`); its open state lives in the slot's per-row instance, which
 * `withMultiContext` replaced by the template on every edit of the expanded view.
 */
const TABLE_NAME = "table1";
const CONFIGURE_BUTTON = "Configure Expanded View";
const SEEDED_TEXT_NAME = "expandedText";
const SEEDED_TEXT_ID = "e2e-expanded-text";
const SEEDED_TEXT = "before";
const EDITED_TEXT = "after";
/** The container the editor draws overlays into (`CanvasContainerID`, client/packages/lowcoder/src/constants/domLocators.ts). */
const CANVAS_CONTAINER = "#__canvas_container__";
/** Pixels the measured boxes may differ: they are rounded to whole pixels. */
const WIDTH_ROUNDING_PX = 2;
/** Where in the modal's grid a component is dropped. */
const DROP_IN_MODAL = { x: 60, y: 120 } as const;
const DATA = "{{[{ id: 1, name: 'first' }, { id: 2, name: 'second' }]}}";
const MODAL = ".ant-modal";

/** A table whose expanded view is on; `expandedChildren` is what the view holds when the app is saved. */
function expandableTable(expandedChildren: DslItem[]): DslItem {
  const base = table({ id: "tb1", name: TABLE_NAME, data: DATA, columns: ["id", "name"], testId: "e2e-table" });
  const comp = base.item.comp as Record<string, unknown>;
  return {
    ...base,
    item: {
      ...base.item,
      comp: { ...comp, expansion: { expandable: true, slot: { container: containerOf(expandedChildren) } } },
    },
  };
}

async function openConfigureModal(page: Page, appId: string): Promise<EditorPage> {
  const editor = new EditorPage(page);
  await editor.open(appId);
  await editor.selectInComponentList(TABLE_NAME);
  await expect(page.locator(MODAL), "before: the modal is closed").toHaveCount(0);
  await page.getByRole("button", { name: CONFIGURE_BUTTON }).click();
  await expect(page.locator(MODAL), "the click opens the modal").toBeVisible();
  return editor;
}

test("the expanded view modal fills the canvas container and fits between the side panels (#2219)", async ({ page, apiUser }) => {
  const { appId } = await createApp(page.request, { orgId: apiUser.orgId, name: "e2e-expanded-width", dsl: appDsl([expandableTable([])]) });
  await openConfigureModal(page, appId);
  const container = page.locator(CANVAS_CONTAINER);
  const modal = page.locator(`${MODAL} .ant-modal-content`);
  /** left and right edge of the modal and of the container, and the width of the container */
  const measure = async () => {
    const [m, c] = await Promise.all([modal.boundingBox(), container.boundingBox()]);
    return { m: m!, c: c! };
  };

  // antd scales the modal up from a small size when it opens; a box measured during that animation is smaller than the final one
  await expect
    .poll(async () => {
      const { m, c } = await measure();
      return c.width - m.width;
    }, { message: "the container's width minus the modal's width, in pixels, once the modal has opened" })
    .toBeLessThanOrEqual(WIDTH_ROUNDING_PX);
  const { m, c } = await measure();
  expect(m.x, "the modal starts at or after the container's left edge").toBeGreaterThanOrEqual(c.x - WIDTH_ROUNDING_PX);
  expect(m.x + m.width, "the modal ends at or before the container's right edge").toBeLessThanOrEqual(c.x + c.width + WIDTH_ROUNDING_PX);
});

test("the expanded view modal stays open while a component is added to it (#2219)", async ({ page, apiUser }) => {
  const { appId } = await createApp(page.request, { orgId: apiUser.orgId, name: "e2e-expanded-add", dsl: appDsl([expandableTable([])]) });
  const editor = await openConfigureModal(page, appId);
  await expect(page.locator(`${MODAL} .lowcoder-${BUTTON_COMP_TYPE}`), "before: the modal holds no button").toHaveCount(0);

  await editor.dragFromInsertPanelTo(BUTTON_COMP_TYPE, BUTTON_SEARCH_TEXT, page.locator(`${MODAL} .react-grid-layout`).first(), DROP_IN_MODAL);

  await expect(page.locator(`${MODAL} .lowcoder-${BUTTON_COMP_TYPE}`), "the button is in the modal").toHaveCount(1);
  await expect(page.locator(MODAL), "the modal is still open after the drop").toBeVisible();
});

test("the expanded view modal stays open while a property of a component in it is changed (#2219)", async ({ page, apiUser }) => {
  const seeded = text({ id: "tx1", name: SEEDED_TEXT_NAME, testId: SEEDED_TEXT_ID, text: SEEDED_TEXT });
  const { appId } = await createApp(page.request, { orgId: apiUser.orgId, name: "e2e-expanded-edit", dsl: appDsl([expandableTable([seeded])]) });
  await openConfigureModal(page, appId);
  const properties = new PropertyPanel(page);
  const inModal = page.locator(MODAL).getByTestId(SEEDED_TEXT_ID);
  await expect(inModal, "before: the modal shows the seeded text").toHaveText(SEEDED_TEXT);

  // the item named like the component is a zero-size wrapper (AppViewPage.byCompName): click the text inside it
  await inModal.click();
  await properties.setValue("Text", EDITED_TEXT);

  await expect(inModal, "the component in the modal shows the new text").toHaveText(EDITED_TEXT);
  await expect(page.locator(MODAL), "the modal is still open after the change").toBeVisible();
});
