import type { Locator, Page } from "@playwright/test";
import type { RegisteredUser } from "../../src/api/client";
import { TAGS } from "../../src/constants";
import { appDsl, component, stackItems, text } from "../../src/dsl/builders";
import { expect, test } from "../../src/fixtures";
import { expectCountStays } from "../../src/logic/helpers";
import { EditorPage } from "../../src/pages/EditorPage";
import { openSeededApp } from "../../src/simple-components/seed";

/**
 * A floating button's place: in the published view it keeps its place on the screen while the app scrolls and a hidden one is
 * not drawn; in the editor it stays in the grid.
 */
const DEFECT = { tag: [TAGS.QUARANTINE], annotation: { type: "defect", description: "D-96 candidate" } };
/** How far the app is scrolled. */
const SCROLL_PX = 600;
/** Rows of the filler text below the button, enough for the app to scroll by SCROLL_PX at the test viewport. */
const SPACER_ROWS = 220;
/** Layout positions are fractions of a pixel. */
const POSITION_TOLERANCE_PX = 1;
const TEST_ID = "floating";
const VIEWPORT_TEST_ID = `${TEST_ID}-viewport`;
const TOP_MARKER = "Top marker";
const HIDDEN_ID = "floating-hidden";
const SHOWN_ID = "floating-shown";

function floatingApp(buttonCount: number) {
  const manual = Array.from({ length: buttonCount }, (_, id) => ({ id, label: `Option ${id + 1}`, badge: "0", description: "", icon: "/icon:antd/filetextoutlined" }));
  return stackItems([
    component("floatingButton", { id: "floating", testId: TEST_ID, comp: { buttonTheme: "primary", buttons: { manual } } }),
    text({ id: "top", name: "top", testId: "top", text: TOP_MARKER }),
    component("text", { id: "space", testId: "space", name: "space", h: SPACER_ROWS, comp: { text: "Scroll content", autoHeight: "fixed" } }),
  ]);
}

/** The button (or the group's trigger): inside the component's own test id, or inside the wrapper it may be moved to. */
const floatingButton = (page: Page): Locator => page.locator(`[data-testid="${TEST_ID}"], [data-testid="${VIEWPORT_TEST_ID}"]`).getByRole("button").first();

async function boxOf(target: Locator): Promise<{ x: number; y: number; width: number; height: number }> {
  await expect(target, "the element is shown").toBeAttached();
  return (await target.boundingBox())!;
}

/** Scrolls the element that owns the app's overflow, found from `inside` upwards; returns whether one scrolled. */
async function scrollApp(inside: Locator, px: number): Promise<boolean> {
  return inside.evaluate((element, distance) => {
    for (let node: HTMLElement | null = element as HTMLElement; node; node = node.parentElement) {
      if (node.scrollHeight > node.clientHeight) {
        node.scrollTop = distance;
        if (node.scrollTop > 0) return true;
      }
    }
    return false;
  }, px);
}

async function expectFixedInViewport(page: Page, apiUser: RegisteredUser, buttonCount: number): Promise<void> {
  await openSeededApp(page, page.request, { orgId: apiUser.orgId, name: "e2e-floating", dsl: appDsl(floatingApp(buttonCount)) });
  const marker = page.getByText(TOP_MARKER);
  const button = floatingButton(page);
  const markerBefore = await boxOf(marker);
  const before = await boxOf(button);

  expect(await scrollApp(marker, SCROLL_PX), "control: the app scrolled").toBe(true);
  await expect.poll(async () => markerBefore.y - (await boxOf(marker)).y, { message: "control: the content moved by the scroll" }).toBe(SCROLL_PX);

  const after = await boxOf(button);
  expect(Math.abs(after.y - before.y), `the button keeps its place (y ${before.y} before, ${after.y} after)`).toBeLessThanOrEqual(POSITION_TOLERANCE_PX);
  expect(after.y, "inside the viewport, at the top").toBeGreaterThanOrEqual(0);
  expect(after.y + after.height, "inside the viewport, at the bottom").toBeLessThanOrEqual(page.viewportSize()!.height);
}

test("a floating button keeps its place in the viewport while the app scrolls", DEFECT, async ({ page, apiUser }) => {
  await expectFixedInViewport(page, apiUser, 1);
});

test("a floating button group keeps its place in the viewport while the app scrolls", DEFECT, async ({ page, apiUser }) => {
  await expectFixedInViewport(page, apiUser, 2);
});

test("a hidden floating button component is not drawn in the published view and is drawn in the editor", async ({ page, apiUser }) => {
  const button = (id: string, testId: string, hidden: string) =>
    component("floatingButton", { id, name: id, testId, comp: { hidden, buttons: { manual: [{ id: 0, label: testId, badge: "0", description: "", icon: "/icon:antd/filetextoutlined" }] } } });
  // the shown button comes second: it is the control that the app has rendered when the hidden one is looked for
  const dsl = appDsl(stackItems([button("hiddenOne", HIDDEN_ID, "true"), button("shownOne", SHOWN_ID, "false")]));
  const { appId } = await openSeededApp(page, page.request, { orgId: apiUser.orgId, name: "e2e-floating-hidden", dsl });

  await expect(page.getByTestId(SHOWN_ID).getByRole("button"), "control: the shown button is drawn").toBeAttached();
  await expectCountStays(page, page.getByTestId(HIDDEN_ID).getByRole("button"), 0, "the hidden button is not drawn");

  await new EditorPage(page).open(appId);

  await expect(page.getByTestId(HIDDEN_ID).getByRole("button"), "the editor still draws it").toBeAttached();
});

test("in the editor a floating button stays inside its grid item", async ({ page, apiUser }) => {
  const { appId } = await openSeededApp(page, page.request, { orgId: apiUser.orgId, name: "e2e-floating", dsl: appDsl(floatingApp(1)) });
  await new EditorPage(page).open(appId);
  const button = page.getByTestId(TEST_ID).getByRole("button").first();

  await expect(button, "the button is inside the component").toBeAttached();
  // the grid item has no role or test id: its class is the only handle (layout/gridItem.tsx)
  await expect(page.locator(".react-grid-item").filter({ has: page.getByTestId(TEST_ID) }).getByRole("button").first(), "inside its grid item").toBeAttached();
  await expectCountStays(page, page.getByTestId(VIEWPORT_TEST_ID), 0, "no viewport wrapper in the editor");
});
