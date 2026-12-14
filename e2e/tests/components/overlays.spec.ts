import type { Locator, Page } from "@playwright/test";
import { createApp } from "../../src/api/client";
import { boundText, boundTextTestId } from "../../src/components/scenario";
import { appDsl, button, component, containerOf, eventHandler, executeComp, executeQuery, hook, jsQuery, recordedHookOf, runScript, setTempState, showMessage, stackItems, tempState, text, type AppParts, type DslItem, type EventAction } from "../../src/dsl/builders";
import type { RecordedHook } from "../../src/dsl/recorded";
import { expect, test } from "../../src/fixtures";
import { expectCountStays } from "../../src/logic/helpers";
import { EditorPage } from "../../src/pages/EditorPage";
import { PropertyPanel } from "../../src/pages/PropertyPanel";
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
/** The toast hook of the id tests: its title (nothing is shown without a title or description) and notification id. */
const NOTICE = { name: "notice", title: "Order 42", id: "n-42" } as const;
const NOTICE_DEFECT = { annotation: { type: "defect", description: "D-125" } };
const MARKDOWN_DEFECT = { annotation: { type: "defect", description: "D-126" } };
/** Markdown, inline HTML, and what the sanitiser must remove: an event attribute, a script and a `javascript:` link. */
const MARKDOWN_DESCRIPTION = `**bold** <img src=x onerror="document.title='x'"><script>document.title='y'</script> [x](javascript:void(0)) <b>b</b><br>end`;
const TEXT_FORMAT_LABELS = ["Plain Text", "Markdown"];
const PLACEMENT_LABELS = ["Top", "Top Left", "Top Right", "Bottom", "Bottom Left", "Bottom Right"];
/** What a state holds before the toast writes to it, so the "before" text is not an empty one. */
const UNSET = "none";

/** The toast hook `notice`, open until it is closed, with `comp` merged over it. */
function noticeHook(comp: Record<string, unknown> = {}): RecordedHook {
  return hook("toast", NOTICE.name, { title: NOTICE.title, notificationId: NOTICE.id, duration: "0", ...comp });
}

/** A button of the toast tests; its test id is `e2e-<id>`. */
function actionButton(id: string, label: string, action: EventAction): DslItem {
  return button({ id, name: `b_${id}`, text: label, testId: `e2e-${id}`, onEvent: [eventHandler("click", action)] });
}

/** The app with the toast `notice` and a button that shows it. */
async function openNoticeApp(page: Page, orgId: string, toast: RecordedHook, items: DslItem[] = [], parts: AppParts = {}) {
  const show = actionButton("show", "Show", executeComp(NOTICE.name, "show"));
  const { view } = await openSeededApp(page, page.request, { orgId, name: "e2e-s9-notice", dsl: appDsl(stackItems([show, ...items]), { ...parts, hooks: [toast] }) });
  return { view, show: view.buttonByTestId("e2e-show") };
}

/** The open notification of the toast `notice` (antd gives it the role `alert`). */
function openNotice(page: Page): Locator {
  return page.getByRole("alert").filter({ hasText: NOTICE.title });
}

/** The notification's close button: antd renders it as an `a` with no role or name of its own. */
function noticeCloseButton(page: Page): Locator {
  return page.locator(".ant-notification-notice-close");
}

/** The editor of an app that holds the toast `notice`, with the toast selected, and its property panel. */
async function selectNoticeInEditor(page: Page, orgId: string): Promise<PropertyPanel> {
  const { appId } = await createApp(page.request, { orgId, name: "e2e-s9-notice-editor", dsl: appDsl([], { hooks: [noticeHook()] }) });
  const editor = new EditorPage(page);
  await editor.open(appId);
  await editor.selectInComponentList(NOTICE.name);
  return new PropertyPanel(page);
}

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

  test("a toast's close event lets a query read the closed notification's id", NOTICE_DEFECT, async ({ page, apiUser }) => {
    const toast = noticeHook({ onEvent: [eventHandler("close", executeQuery("readId"))] });
    const { view, show } = await openNoticeApp(page, apiUser.orgId, toast, [boundText({ id: "r", name: "read", expression: "id={{state1.value}}" })], {
      queries: [jsQuery({ id: "q1", name: "readId", script: `return state1.setValue(${NOTICE.name}.eventNotificationId);` })],
      tempStates: [tempState({ id: "s1", name: "state1", value: JSON.stringify(UNSET) })],
    });
    const read = view.byTestId(boundTextTestId("read"));
    await show.click();
    await expect(openNotice(page), "the toast is open").toBeVisible();
    await expect(read, "before: the query has not run").toHaveText(`id=${UNSET}`);

    await noticeCloseButton(page).click();

    await expect(read, "the query read the id of the closed notification").toHaveText(`id=${NOTICE.id}`);
  });

  test("a toast's show() resolves to the notification id", NOTICE_DEFECT, async ({ page, apiUser }) => {
    const { view } = await openNoticeApp(
      page,
      apiUser.orgId,
      noticeHook(),
      [actionButton("run", "Run", executeQuery("showIt")), boundText({ id: "r", name: "shown", expression: "shown={{state3.value}}" })],
      {
        // promise chaining: a JS query waits for the promise it returns
        queries: [jsQuery({ id: "q1", name: "showIt", script: `return ${NOTICE.name}.show().then((id) => state3.setValue(id));` })],
        tempStates: [tempState({ id: "s3", name: "state3", value: JSON.stringify(UNSET) })],
      },
    );
    const shown = view.byTestId(boundTextTestId("shown"));
    await expect(shown, "before: show() has not been called").toHaveText(`shown=${UNSET}`);

    await view.buttonByTestId("e2e-run").click();

    await expect(openNotice(page), "show() opened the toast").toBeVisible();
    await expect(shown, "show() resolved to the notification id").toHaveText(`shown=${NOTICE.id}`);
  });

  test("a toast's close event passes the id as a handler parameter", NOTICE_DEFECT, async ({ page, apiUser }) => {
    const toast = noticeHook({ onEvent: [eventHandler("close", setTempState("state2", `{{${NOTICE.name}.eventNotificationId}}`))] });
    const { view, show } = await openNoticeApp(page, apiUser.orgId, toast, [boundText({ id: "r", name: "param", expression: "param={{state2.value}}" })], {
      tempStates: [tempState({ id: "s2", name: "state2", value: JSON.stringify(UNSET) })],
    });
    const param = view.byTestId(boundTextTestId("param"));
    await show.click();
    await expect(openNotice(page), "the toast is open").toBeVisible();
    await expect(param, "before: the handler has not run").toHaveText(`param=${UNSET}`);

    await noticeCloseButton(page).click();

    await expect(param, "the handler's parameter held the id of the closed notification").toHaveText(`param=${NOTICE.id}`);
  });

  test("closing a toast by its id raises close once", NOTICE_DEFECT, async ({ page, apiUser }) => {
    const closedEvent = "closed-event";
    const toast = noticeHook({ onEvent: [eventHandler("close", showMessage(closedEvent))] });
    // opened with the option `key`, which was honoured before the toast had a "Notification ID" too: `close` then
    // matches the open notification, which is what raised the event a second time
    const { view } = await openNoticeApp(page, apiUser.orgId, toast, [
      actionButton("open-notice", "Open", runScript(`${NOTICE.name}.info("${NOTICE.title}", { key: "${NOTICE.id}" })`)),
      actionButton("close", "Close", runScript(`${NOTICE.name}.close("${NOTICE.id}")`)),
    ]);
    const messages = page.getByText(closedEvent, { exact: true });
    await view.buttonByTestId("e2e-open-notice").click();
    await expect(openNotice(page), "the toast is open").toBeVisible();
    await expect(messages, "before: close has not been raised").toHaveCount(0);

    await view.buttonByTestId("e2e-close").click();

    await expect(messages.first(), "close was raised").toBeVisible();
    await expectCountStays(page, messages, 1, "close was raised once");
    await expect(openNotice(page), "the toast is closed").toHaveCount(0);
  });

  test("the toast's placement dropdown offers all six placements", NOTICE_DEFECT, async ({ page, apiUser }) => {
    const panel = await selectNoticeInEditor(page, apiUser.orgId);

    const labels = await panel.selectOptionLabels("Placement");

    expect(labels, "the placements of the property panel").toEqual(PLACEMENT_LABELS);
  });

  test("a markdown toast shows bold text and drops a script", MARKDOWN_DEFECT, async ({ page, apiUser }) => {
    const { show } = await openNoticeApp(page, apiUser.orgId, noticeHook({ textFormat: "markdown", description: MARKDOWN_DESCRIPTION }));
    const notice = openNotice(page);
    await expect(show, "the app is drawn").toBeVisible();
    await expect(notice, "before: no toast").toHaveCount(0);
    const title = await page.title();

    await show.click();

    // `strong` shows that the lazily loaded renderer has drawn the description; the counts below are read after it
    await expect(notice.locator("strong"), "the Markdown is rendered").toHaveText("bold");
    await expect(notice.locator("b"), "the inline HTML is rendered").toHaveText("b");
    await expect(notice.locator("br"), "the inline line break is rendered").toHaveCount(1);
    await expect(notice.locator("script"), "no script element").toHaveCount(0);
    await expect(notice.locator("img[onerror]"), "no event attribute").toHaveCount(0);
    await expect(notice.locator('a[href^="javascript:"]'), "no javascript: link").toHaveCount(0);
    expect(await page.title(), "no injected code changed the page").toBe(title);
  });

  test("the toast's text format dropdown offers plain text and markdown", MARKDOWN_DEFECT, async ({ page, apiUser }) => {
    const panel = await selectNoticeInEditor(page, apiUser.orgId);

    const labels = await panel.selectOptionLabels("Text Format");

    expect(labels, "the text formats of the property panel").toEqual(TEXT_FORMAT_LABELS);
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
