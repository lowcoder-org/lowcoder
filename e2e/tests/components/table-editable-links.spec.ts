import { randomBytes } from "node:crypto";
import type { Locator, Page } from "@playwright/test";
import { createApp, createModule, publishApp, setPublicToAll, setPublicToMarketplace, type RegisteredUser } from "../../src/api/client";
import { boundText, boundTextTestId, openSeededView } from "../../src/components/scenario";
import { APP_PAGE, NEGATIVE_EVENT_WINDOW_MS } from "../../src/constants";
import {
  appDsl,
  eventHandler,
  moduleApp,
  moduleInstance,
  setTempState,
  showMessage,
  stackItems,
  table,
  tempState,
  triggerModuleEvent,
  type EventBinding,
} from "../../src/dsl/builders";
import { expect, test } from "../../src/fixtures";
import { expectCountStays, expectTextStays } from "../../src/logic/helpers";
import { EditorPage } from "../../src/pages/EditorPage";
import { TableView } from "../../src/pages/TableView";

/**
 * A link in an editable table cell. In preview and view the link wins over the cell editor; in the editor (and the admin route) the
 * cell behaves as before. An editable cell lays an overlay over its content, so a link is clicked with the mouse at its position:
 * Playwright's `click()` on a covered element would wait for the overlay to go away and could not show what a user's click does.
 */
const TABLE = "table1";
const SEEN = "seen";
const DOUBLED = "doubled";
const INITIAL = "initial";
const PROBE = "probe";
const CONTROL = "control";
const MODULE_EVENT = "linkClicked";
const CONTROL_LINK = "Control link";
const PROBE_LINK = "Probe link";
const PLAYGROUND_MESSAGE = "e2e link action ran";
const DATA = '[{"id":1,"body":"alpha","flag":true,"doc":"d"}]';
/** The columns of the table under test. */
const COLUMN = { CONTROL: 0, PROBE: 1, SWITCH: 2, MARKDOWN: 3 } as const;
/** How far from a cell's right edge the "free area" click lands: past the link's text, inside the cell. */
const FREE_AREA_INSET_PX = 6;

type Clicks = "single" | "double";

const linkRender = (text: string, onClick: EventBinding[]) => ({ compType: "link", comp: { text, onClick } });
/** The link records a click in `seen` and a double click in `doubled`, as `value`. */
const stateLink = (text: string, value: string) =>
  linkRender(text, [eventHandler("click", setTempState(SEEN, value)), eventHandler("doubleClick", setTempState(DOUBLED, value))]);

function linkTable(editModeClicks: Clicks, probeRender = stateLink(PROBE_LINK, PROBE), extra: { docMarkdown?: string } = {}) {
  return table({
    id: "tbl",
    name: TABLE,
    testId: "tbl",
    data: DATA,
    selectionMode: "close",
    editModeClicks,
    columns: [
      { dataIndex: "id", title: "Control", render: stateLink(CONTROL_LINK, CONTROL) },
      { dataIndex: "body", title: "Probe", editable: true, render: probeRender },
      { dataIndex: "flag", title: "Flag", editable: true, render: { compType: "switch", comp: { switchState: "{{currentCell}}" } } },
      { dataIndex: "doc", title: "Doc", editable: true, render: { compType: "markdown", comp: { text: extra.docMarkdown ?? "{{currentCell}}" } } },
    ],
  });
}

const states = () => [tempState({ id: "s1", name: SEEN, value: INITIAL }), tempState({ id: "s2", name: DOUBLED, value: INITIAL })];
const stateTexts = () => [
  boundText({ id: "t1", name: "seenText", expression: `{{${SEEN}.value}}` }),
  boundText({ id: "t2", name: "doubledText", expression: `{{${DOUBLED}.value}}` }),
];
const appOf = (editModeClicks: Clicks, extra: { docMarkdown?: string } = {}) => ({
  items: stackItems([linkTable(editModeClicks, undefined, extra), ...stateTexts()]),
  parts: { tempStates: states() },
});

interface Opened {
  table: TableView;
  seen: Locator;
  doubled: Locator;
}

function opened(page: Page): Opened {
  return { table: new TableView(page, TABLE), seen: page.getByTestId(boundTextTestId("seenText")), doubled: page.getByTestId(boundTextTestId("doubledText")) };
}

/** The first assertion of every route: the table and its row are there, and the states are untouched. */
async function ready(page: Page): Promise<Opened> {
  const view = opened(page);
  await expect(view.table.cell(0, COLUMN.PROBE), "the table shows its row").toContainText(PROBE_LINK);
  await expect(view.seen, "no click yet").toHaveText(INITIAL);
  return view;
}

async function inView(page: Page, apiUser: RegisteredUser, editModeClicks: Clicks, extra: { docMarkdown?: string } = {}): Promise<Opened> {
  const { items, parts } = appOf(editModeClicks, extra);
  await openSeededView(page, apiUser.orgId, "e2e-links-view", items, parts);
  return ready(page);
}

async function savedApp(page: Page, apiUser: RegisteredUser, editModeClicks: Clicks, extra: { docMarkdown?: string } = {}): Promise<string> {
  const { items, parts } = appOf(editModeClicks, extra);
  const { appId } = await createApp(page.request, { orgId: apiUser.orgId, name: "e2e-links", dsl: appDsl(items, parts) });
  return appId;
}

async function inPreview(page: Page, apiUser: RegisteredUser, editModeClicks: Clicks): Promise<Opened> {
  await page.goto(APP_PAGE.PREVIEW(await savedApp(page, apiUser, editModeClicks)));
  return ready(page);
}

async function inEditor(page: Page, apiUser: RegisteredUser, editModeClicks: Clicks, extra: { docMarkdown?: string } = {}): Promise<Opened> {
  await new EditorPage(page).open(await savedApp(page, apiUser, editModeClicks, extra));
  return ready(page);
}

async function inAdmin(page: Page, apiUser: RegisteredUser, editModeClicks: Clicks): Promise<Opened> {
  const appId = await savedApp(page, apiUser, editModeClicks);
  await publishApp(page.request, appId);
  await page.goto(APP_PAGE.ADMIN(appId));
  return ready(page);
}

/** The mouse at the middle of the element: what a user's click reaches, overlay included. */
async function middleOf(target: Locator): Promise<{ x: number; y: number }> {
  await expect(target, "the click target is shown").toBeVisible();
  const box = (await target.boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

async function clickAt(page: Page, target: Locator, clicks: 1 | 2 = 1): Promise<void> {
  const { x, y } = await middleOf(target);
  await (clicks === 1 ? page.mouse.click(x, y) : page.mouse.dblclick(x, y));
}

const link = (view: Opened, column: number, text: string) => view.table.cell(0, column).getByText(text, { exact: true });
const probeLink = (view: Opened) => link(view, COLUMN.PROBE, PROBE_LINK);
const editorInput = (view: Opened) => view.table.cellEditor(0, COLUMN.PROBE).locator("input");
const noEditor = (page: Page, view: Opened, column: number = COLUMN.PROBE) =>
  expectCountStays(page, view.table.cellEditor(0, column), 0, "no cell editor");

/** The link of the column that is not editable works on every route. */
async function controlClick(page: Page, view: Opened): Promise<void> {
  await clickAt(page, link(view, COLUMN.CONTROL, CONTROL_LINK));
  await expect(view.seen, "control: the link of the non-editable column runs").toHaveText(CONTROL);
}

async function expectLinkRuns(page: Page, view: Opened): Promise<void> {
  await controlClick(page, view);
  await clickAt(page, probeLink(view));
  await expect(view.seen, "the editable link's action ran").toHaveText(PROBE);
  await noEditor(page, view);
}

async function expectDoubleClickRuns(page: Page, view: Opened): Promise<void> {
  await clickAt(page, link(view, COLUMN.CONTROL, CONTROL_LINK), 2);
  await expect(view.doubled, "control: a double click on the non-editable link").toHaveText(CONTROL);
  await clickAt(page, probeLink(view), 2);
  await expect(view.doubled, "the editable link's double-click action ran").toHaveText(PROBE);
  await expectTextStays(page, view.seen, INITIAL, "a double click is not a click");
  await noEditor(page, view);
}

/** Today's behaviour of a single click in double-click edit mode: neither the link nor the editor. */
async function expectNothingOnClick(page: Page, view: Opened): Promise<void> {
  await controlClick(page, view);
  await clickAt(page, probeLink(view));
  await expectTextStays(page, view.seen, CONTROL, "the editable link's action did not run");
  await noEditor(page, view);
}

async function expectEditorOpens(page: Page, view: Opened, clicks: 1 | 2, state: Locator): Promise<void> {
  await clickAt(page, probeLink(view), clicks);
  await expect(editorInput(view), "the cell editor opened").toHaveValue(PROBE_LINK);
  await expectTextStays(page, state, INITIAL, "the link's action did not run");
}

async function clickFreeArea(page: Page, view: Opened, clicks: 1 | 2): Promise<void> {
  const cell = view.table.cell(0, COLUMN.PROBE);
  await expect(cell, "the cell is shown").toBeVisible();
  const box = (await cell.boundingBox())!;
  const x = box.x + box.width - FREE_AREA_INSET_PX;
  const y = box.y + box.height / 2;
  await (clicks === 1 ? page.mouse.click(x, y) : page.mouse.dblclick(x, y));
}

test("in view, a single click on an editable link runs its action", async ({ page, apiUser }) => {
  await expectLinkRuns(page, await inView(page, apiUser, "double"));
});

test("in view, a single click on an editable link runs its action in single-click edit mode", async ({ page, apiUser }) => {
  await expectLinkRuns(page, await inView(page, apiUser, "single"));
});

test("in view, a double click on an editable link fires its double-click action and opens no editor", async ({ page, apiUser }) => {
  await expectDoubleClickRuns(page, await inView(page, apiUser, "double"));
});

test("in preview, a single click on an editable link runs its action", async ({ page, apiUser }) => {
  await expectLinkRuns(page, await inPreview(page, apiUser, "double"));
});

test("in preview, a double click on an editable link fires its double-click action", async ({ page, apiUser }) => {
  await expectDoubleClickRuns(page, await inPreview(page, apiUser, "double"));
});

test("in the editor, a single click on an editable link behaves as today", async ({ page, apiUser }) => {
  await expectNothingOnClick(page, await inEditor(page, apiUser, "double"));
});

test("in the editor, a single click on an editable link opens the editor as today", async ({ page, apiUser }) => {
  const view = await inEditor(page, apiUser, "single");
  await expectEditorOpens(page, view, 1, view.seen);
});

test("in the editor, a double click on an editable link opens the editor as today", async ({ page, apiUser }) => {
  const view = await inEditor(page, apiUser, "double");
  await expectEditorOpens(page, view, 2, view.doubled);
});

test("in view, a double click on the free area of an editable link cell opens its editor", async ({ page, apiUser }) => {
  const view = await inView(page, apiUser, "double");
  await clickFreeArea(page, view, 2);
  await expect(editorInput(view), "the cell editor opened").toHaveValue(PROBE_LINK);
});

test("in view, a single click on the free area opens the editor in single-click mode", async ({ page, apiUser }) => {
  const view = await inView(page, apiUser, "single");
  await clickFreeArea(page, view, 1);
  await expect(editorInput(view), "the cell editor opened").toHaveValue(PROBE_LINK);
});

/** A published module whose table's editable link raises the module's event; the host records it in `seen`. */
async function hostOfLinkModule(page: Page, apiUser: RegisteredUser) {
  const { appId: moduleId } = await createModule(page.request, {
    orgId: apiUser.orgId,
    name: "e2e-links-module",
    dsl: moduleApp({
      events: [MODULE_EVENT],
      items: [linkTable("double", linkRender(PROBE_LINK, [eventHandler("click", triggerModuleEvent(MODULE_EVENT))]))],
      containerSize: { height: 300, width: 700 },
    }),
  });
  await publishApp(page.request, moduleId);
  return {
    items: stackItems([
      moduleInstance({ id: "m1", name: "module1", moduleId, events: [eventHandler(MODULE_EVENT, setTempState(SEEN, PROBE))] }),
      boundText({ id: "t1", name: "seenText", expression: `{{${SEEN}.value}}` }),
    ]),
    parts: { tempStates: states() },
  };
}

test("in view, a link in a module's editable cell runs its action", async ({ page, apiUser }) => {
  const { items, parts } = await hostOfLinkModule(page, apiUser);
  await openSeededView(page, apiUser.orgId, "e2e-links-host", items, parts);
  const view = await ready(page);

  await clickAt(page, probeLink(view));

  await expect(view.seen, "the module's link raised its event").toHaveText(PROBE);
});

test("in the editor, a link in a module's editable cell behaves as today", async ({ page, apiUser }) => {
  const { items, parts } = await hostOfLinkModule(page, apiUser);
  const { appId } = await createApp(page.request, { orgId: apiUser.orgId, name: "e2e-links-host", dsl: appDsl(items, parts) });
  await new EditorPage(page).open(appId);
  const view = await ready(page);

  await clickAt(page, probeLink(view));

  await expectTextStays(page, view.seen, INITIAL, "the module's link did not run in the editor");
});

test("in the admin route, a single click on an editable link behaves as in the editor", async ({ page, apiUser }) => {
  await expectNothingOnClick(page, await inAdmin(page, apiUser, "double"));
});

test("in the admin route, a single click on an editable link opens the editor as in the editor", async ({ page, apiUser }) => {
  const view = await inAdmin(page, apiUser, "single");
  await expectEditorOpens(page, view, 1, view.seen);
});

test("in view_marketplace, a single click on an editable link runs its action", async ({ page, apiUser }) => {
  const appId = await savedApp(page, apiUser, "double");
  await publishApp(page.request, appId);
  await setPublicToAll(page.request, appId, true);
  await setPublicToMarketplace(page.request, appId, true);
  try {
    await page.goto(APP_PAGE.VIEW_MARKETPLACE(appId));
    await expectLinkRuns(page, await ready(page));
  } finally {
    await setPublicToMarketplace(page.request, appId, false);
  }
});

test("in view, a click on an editable switch cell opens its editor as today", async ({ page, apiUser }) => {
  const view = await inView(page, apiUser, "single");
  const shown = view.table.cell(0, COLUMN.SWITCH).locator(".ant-switch");
  await expect(view.table.cellEditor(0, COLUMN.SWITCH), "no editor before the click").toHaveCount(0);

  await clickAt(page, shown);

  await expect(view.table.cellEditor(0, COLUMN.SWITCH), "the cell editor opened").toBeVisible();
});

/** A markdown link to this app itself (the network guard allows no other origin), and the requests a click on it makes. */
function markdownTarget(page: Page, baseURL: string) {
  const marker = randomBytes(4).toString("hex");
  const target = new URL(`/apps?e2e-md=${marker}`, baseURL).href;
  const navigations: { url: string; fromThisPage: boolean }[] = [];
  page.context().on("request", (request) => {
    if (!request.isNavigationRequest() || !request.url().includes(`e2e-md=${marker}`)) return;
    let fromThisPage = false;
    try {
      fromThisPage = request.frame().page() === page;
    } catch {
      // a new tab's first request has no frame yet: it is not this page's
    }
    navigations.push({ url: request.url(), fromThisPage });
  });
  const closeNewTabs = async () => {
    for (const other of page.context().pages()) if (other !== page) await other.close();
  };
  return { text: `Docs ${marker}`, markdown: `[Docs ${marker}](${target})`, target, navigations, closeNewTabs };
}

test("in view, a click on a link in an editable markdown cell opens its target and no editor", async ({ page, apiUser, baseURL }) => {
  const docs = markdownTarget(page, baseURL!);
  const view = await inView(page, apiUser, "single", { docMarkdown: docs.markdown });
  try {
    await clickAt(page, view.table.cell(0, COLUMN.MARKDOWN).getByText(docs.text, { exact: true }));

    await expect.poll(() => docs.navigations, { message: "the link opened its target in a new tab" }).toEqual([{ url: docs.target, fromThisPage: false }]);
    await noEditor(page, view, COLUMN.MARKDOWN);
  } finally {
    await docs.closeNewTabs();
  }
});

test("in the editor, a click on a link in an editable markdown cell opens the editor as today", async ({ page, apiUser, baseURL }) => {
  const docs = markdownTarget(page, baseURL!);
  const view = await inEditor(page, apiUser, "single", { docMarkdown: docs.markdown });
  const editor = view.table.cellEditor(0, COLUMN.MARKDOWN);

  await clickAt(page, view.table.cell(0, COLUMN.MARKDOWN).getByText(docs.text, { exact: true }));

  await expect(editor, "the cell editor opened").toBeVisible();
  await expectCountStays(page, editor, 1, "the editor stays open", { windowMs: NEGATIVE_EVENT_WINDOW_MS });
  expect(docs.navigations, "the link was not followed").toEqual([]);
  expect(page.context().pages(), "no new tab").toEqual([page]);
});

test("in the component playground, a click on an editable link behaves as today", async ({ page, apiUser }) => {
  expect(apiUser.orgId, "the test is signed in").not.toBe("");
  // only what the case needs: the whole recorded table does not fit in a URL (the server answers 414)
  const comp = {
    data: DATA,
    editModeClicks: "single",
    columns: [{ dataIndex: "body", title: "Probe", editable: true, render: linkRender(PROBE_LINK, [eventHandler("click", showMessage(PLAYGROUND_MESSAGE))]) }],
  };
  await page.goto(`/playground/table/${encodeURIComponent(JSON.stringify(comp))}`);
  // the playground has no grid item around the component, so the cell is found by its link and the editor by its class
  const target = page.getByText(PROBE_LINK, { exact: true });

  await clickAt(page, target);

  await expect(page.locator(".editing-wrapper"), "the cell editor opened").toBeVisible();
  await expectCountStays(page, page.locator(".ant-message-notice").filter({ hasText: PLAYGROUND_MESSAGE }), 0, "the link's action did not run");
});
