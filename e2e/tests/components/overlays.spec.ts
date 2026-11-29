import type { Locator, Page } from "@playwright/test";
import { appDsl, button, component, containerOf, eventHandler, executeComp, hook, recordedHookOf, runScript, stackItems, text } from "../../src/dsl/builders";
import type { RecordedHook } from "../../src/dsl/recorded";
import { expect, test } from "../../src/fixtures";
import { openSeededApp } from "../../src/simple-components/seed";

/**
 * S9: `modal`, `drawer`, `toast` and `tour`. Modal and drawer
 * are DSL `hooks` (not on the grid) opened by a button's `executeComp`; toast runs from a script; a tour is started by
 * `tour1.startTour()`. Probes: probes/s9-overlays.spec.ts, probes/behaviour.spec.ts.
 */
const OPEN_BUTTON_ID = "e2e-open";
const INNER_TEXT_ID = "e2e-inner";
const INNER_TEXT = "inside-overlay";
const CLOSE_TIMEOUT_MS = 5_000;
const TOUR_PANEL = ".ant-tour";
const TOUR_ANCHOR_NAME = "button1";
const TOUR_STEPS = [
  { title: "Welcome", description: "Welcome to lowcoder" },
  { title: "Step 2", description: "This is a tutorial step" },
] as const;
const TOAST_TEXT = "hello-toast";

/** The text a modal or a drawer holds in its own container. */
function innerTextContainer(): ReturnType<typeof containerOf> {
  return containerOf([text({ id: "it", name: "innerText", text: INNER_TEXT, testId: INNER_TEXT_ID })]);
}

test.describe("S9 overlays", () => {
  for (const overlay of [
    { compType: "modal", name: "modal1", openMethod: "openModal" },
    { compType: "drawer", name: "drawer1", openMethod: "openDrawer" },
  ] as const) {
    test(`${overlay.compType} opens from a button and closes on Escape`, async ({ page, apiUser }) => {
      const dsl = appDsl(
        stackItems([
          button({
            id: "b1",
            name: "bOpen",
            text: "Open",
            testId: OPEN_BUTTON_ID,
            onEvent: [eventHandler("click", executeComp(overlay.name, overlay.openMethod))],
          }),
        ]),
        { hooks: [recordedHookOf(overlay.compType, { container: innerTextContainer() }, overlay.name)] },
      );
      const { view } = await openSeededApp(page, page.request, { orgId: apiUser.orgId, name: `e2e-s9-${overlay.compType}`, dsl });
      const open = view.buttonByTestId(OPEN_BUTTON_ID);
      await expect(open, "the button that opens the overlay is shown").toBeVisible();
      await expect(view.byTestId(INNER_TEXT_ID), `the ${overlay.compType}'s text is not on the page while it is closed`).toHaveCount(0);

      await open.click();

      await expect(view.byTestId(INNER_TEXT_ID), `the ${overlay.compType} shows its text once opened`).toHaveText(INNER_TEXT);

      // recorded: modal `maskClosable`, drawer `escapeClosable` true
      await page.keyboard.press("Escape");

      await expect(view.byTestId(INNER_TEXT_ID), `Escape closes the ${overlay.compType}`).toBeHidden({ timeout: CLOSE_TIMEOUT_MS });
    });
  }

  test("toast shows the message of toast.info() called from a script", async ({ page, apiUser }) => {
    const dsl = appDsl(
      stackItems([
        button({
          id: "b1",
          name: "bToast",
          text: "Toast",
          testId: OPEN_BUTTON_ID,
          onEvent: [eventHandler("click", runScript(`toast.info('${TOAST_TEXT}')`))],
        }),
      ]),
    );
    const { view } = await openSeededApp(page, page.request, { orgId: apiUser.orgId, name: "e2e-s9-toast", dsl });
    await expect(page.getByText(TOAST_TEXT), "the toast is not shown before the click").toHaveCount(0);

    await view.buttonByTestId(OPEN_BUTTON_ID).click();

    await expect(page.getByText(TOAST_TEXT), "the toast shows the message").toBeVisible();
  });

  const TWO_LINES = "first line\nsecond line";

  /** The top of the line that holds each word, measured on the element's own text node. */
  async function lineTops(target: Locator): Promise<{ first: number; second: number }> {
    await expect(target, "control: both lines are shown").toContainText(/first line\s+second line/);
    return target.evaluate((element) => {
      const node = document.createTreeWalker(element, NodeFilter.SHOW_TEXT).nextNode()!;
      const topOf = (word: string): number => {
        const range = document.createRange();
        const start = node.textContent!.indexOf(word);
        range.setStart(node, start);
        range.setEnd(node, start + word.length);
        return range.getBoundingClientRect().y;
      };
      return { first: topOf("first"), second: topOf("second") };
    });
  }

  /** Opens the app, clicks its button, and returns the notification the toast opened (antd gives it the role `alert`). */
  async function shownToast(page: Page, orgId: string, script: string, hooks: RecordedHook[] = []): Promise<Locator> {
    const items = stackItems([button({ id: "b1", name: "bToast", text: "Toast", testId: OPEN_BUTTON_ID, onEvent: [eventHandler("click", runScript(script))] })]);
    const { view } = await openSeededApp(page, page.request, { orgId, name: "e2e-s9-toast-lines", dsl: appDsl(items, { hooks }) });
    await view.buttonByTestId(OPEN_BUTTON_ID).click();
    return page.getByRole("alert").filter({ hasText: "first line" });
  }

  test("a toast shows a line break of its description as a new line", async ({ page, apiUser }) => {
    const toastHook = hook("toast", "notice", { title: "Title", description: TWO_LINES, duration: "0" });
    const notice = await shownToast(page, apiUser.orgId, "notice.show();", [toastHook]);

    // antd gives the title and description blocks no role of their own
    const tops = await lineTops(notice.locator(".ant-notification-notice-description"));

    expect(tops.second, "the second line is below the first").toBeGreaterThan(tops.first);
  });

  test("a toast message called from a script keeps a line break", async ({ page, apiUser }) => {
    const notice = await shownToast(page, apiUser.orgId, `toast.info(${JSON.stringify(TWO_LINES)});`);

    const tops = await lineTops(notice.locator(".ant-notification-notice-message"));

    expect(tops.second, "the second line is below the first").toBeGreaterThan(tops.first);
  });

  test("tour steps through its two steps with Next and closes with Finish", async ({ page, apiUser }) => {
    const manualSteps = TOUR_STEPS.map((step) => ({ target: TOUR_ANCHOR_NAME, ...step, placement: "", type: "" }));
    const dsl = appDsl(
      stackItems([
        // the steps look their `target` up by component name
        button({ id: "b0", name: TOUR_ANCHOR_NAME, text: "Anchor", testId: "e2e-anchor" }),
        button({
          id: "b1",
          name: "bTour",
          text: "StartTour",
          testId: OPEN_BUTTON_ID,
          onEvent: [eventHandler("click", runScript("tour1.startTour()"))],
        }),
        component("tour", { id: "t1", testId: "e2e-tour", comp: { options: { manual: { manual: manualSteps } } } }),
      ]),
    );
    const { view } = await openSeededApp(page, page.request, { orgId: apiUser.orgId, name: "e2e-s9-tour", dsl });
    const panel = page.locator(TOUR_PANEL);
    await expect(panel, "no tour panel before the tour is started").toHaveCount(0);

    await view.buttonByTestId(OPEN_BUTTON_ID).click();

    await expect(panel.getByText(TOUR_STEPS[0].title, { exact: true }), "step 1 is shown").toBeVisible();
    await expect(panel.getByText(TOUR_STEPS[0].description), "step 1's description is shown").toBeVisible();

    await panel.getByRole("button", { name: "Next" }).click();

    await expect(panel.getByText(TOUR_STEPS[1].title, { exact: true }), "step 2 is shown after Next").toBeVisible();
    await expect(panel.getByText(TOUR_STEPS[0].title, { exact: true }), "step 1 is gone after Next").toHaveCount(0);

    // Escape does not close a tour (probe), Finish does; the mask would intercept every other click while it is open.
    await panel.getByRole("button", { name: "Finish" }).click();

    await expect(panel, "Finish closes the tour").toHaveCount(0);
  });
});
