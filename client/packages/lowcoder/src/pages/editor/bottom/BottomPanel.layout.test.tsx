import "@testing-library/jest-dom";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { mountAppRoot, EMPTY_APP_DSL } from "test/compHarness.test.helpers";
import { createTestStore } from "test/pageHarness.test.helpers";
import { restoreLocalStorageItem, restoreProperty } from "test/teardown.test.helpers";
import { resetEditorLayoutStore } from "test/editorShell/editorShell.test.helpers";
import { JS_CODE_ID } from "constants/datasourceConstants";
import { useEditorLayoutStore } from "pages/editor/editorLayoutStore";
import { trans } from "i18n";
import { SUBSCRIPTION_SETTING } from "constants/routesURL";
import BottomPanel from "pages/editor/bottom/BottomPanel";

// What the panel hosts is another unit's UI, and what it needs from the browser is a layout: stand-ins that expose the
// props the panel gives them (a button per callback) keep this file on the panel's own behaviour.
jest.mock("pages/editor/bottom/BottomContent", () => ({ BottomContent: () => require("react").createElement("div", null, "data panel") }));
jest.mock("components/resultPanel/BottomResultPanel", () => ({
  BottomResultPanel: (props: any) => require("react").createElement("div", null, `result panel at ${props.bottom}`),
}));
jest.mock("react-resizable", () => ({
  ...jest.requireActual("react-resizable"),
  ResizableBox: (props: any) =>
    require("react").createElement(
      "div",
      { "data-testid": "resizable", "data-height": String(props.height), "data-max": String(props.maxConstraints?.[1]), "data-min": String(props.minConstraints?.[1]) },
      require("react").createElement("button", { onClick: () => props.onResizeStart?.({}, {}) }, "resize start"),
      require("react").createElement("button", { onClick: () => props.onResizeStop?.({}, { size: { height: 410, width: 800 } }) }, "resize stop"),
      props.children
    ),
}));
jest.mock("@lowcoder-ee/comps/comps/chatComp/components/ChatPanel", () => ({
  ChatPanel: (props: any) => require("react").createElement("div", null, `chat with ${props.chatQuery} in ${props.tableName}`),
}));
jest.mock("components/automator/AutomatorHeader", () => ({
  AutomatorHeader: (props: any) => {
    const React = require("react");
    return React.createElement(
      "div",
      null,
      React.createElement("span", null, `selected query: ${props.queryName ?? "none"}; options: ${props.queryOptions.map((o: any) => o.value).join(",")}; expanded: ${props.expanded}`),
      React.createElement("button", { onClick: () => props.onSelect("q2") }, "pick q2"),
      React.createElement("button", { onClick: props.onSetup }, "header setup"),
      React.createElement("button", { onClick: props.onLanguage }, "header language"),
      React.createElement("button", { onClick: props.onExpand }, "header expand")
    );
  },
}));
jest.mock("components/automator/AutomatorWelcome", () => ({
  AutomatorWelcome: (props: any) => require("react").createElement("div", null, `welcome subscribed=${props.subscribed}`),
}));
jest.mock("components/automator/AutomatorLanguageGuide", () => ({
  AutomatorLanguageGuide: (props: any) => require("react").createElement("button", { onClick: props.onClose }, "language guide open"),
}));
jest.mock("components/automator/GuidedModelSetup", () => ({
  AutomatorSetup: (props: any) =>
    require("react").createElement(
      "div",
      null,
      `setup ${props.accessStatus}`,
      require("react").createElement("button", { onClick: () => props.onSelect("q1") }, "setup selects q1"),
      require("react").createElement("button", { onClick: props.onClose }, "setup close")
    ),
}));
let mockAccess = true;
let mockLoaded = true;
let mockError: string | undefined;
jest.mock("redux/selectors/subscriptionSelectors", () => ({
  getAiRobotAccess: () => mockAccess,
  getFetchSubscriptionsFinished: () => mockLoaded,
  getSubscriptionsError: () => mockError,
}));

const COLD_TEST_TIMEOUT_MS = 20000;
const SELECTED_QUERY_KEY = "lc_ai_selected_query";
const ORG_ID = "org-1";
const WINDOW_HEIGHT_PX = 900;
/** The panel may grow up to the window minus the header (48) and the tab bar (40). */
const MAX_PANEL_HEIGHT_PX = 812;
/** Expanded, it leaves 104 px: the headers and the title of the panel. */
const EXPANDED_HEIGHT_PX = 796;
const QUERIES = [
  { id: "q1", name: "q1", compType: "js", datasourceId: JS_CODE_ID, comp: { script: "return 1" }, triggerType: "manual" },
  { id: "q2", name: "q2", compType: "js", datasourceId: JS_CODE_ID, comp: { script: "return 2" }, triggerType: "manual" },
];

async function mountPanel(options: { queries?: unknown[]; org?: string; access?: boolean; loaded?: boolean; error?: string; remembered?: string } = {}) {
  resetEditorLayoutStore();
  restoreLocalStorageItem(SELECTED_QUERY_KEY);
  restoreProperty(document.documentElement, "clientHeight", Object.getOwnPropertyDescriptor(document.documentElement, "clientHeight"));
  Object.defineProperty(document.documentElement, "clientHeight", { configurable: true, value: WINDOW_HEIGHT_PX });
  if (options.remembered !== undefined) {
    localStorage.setItem(SELECTED_QUERY_KEY, options.remembered);
  }
  mockAccess = options.access ?? true;
  mockLoaded = options.loaded ?? true;
  mockError = options.error;
  const app = await mountAppRoot({ ...(EMPTY_APP_DSL as object), queries: options.queries ?? QUERIES } as any);
  const { store } = createTestStore({ preloadedState: { ui: { users: { user: { currentOrgId: options.org ?? ORG_ID } } } } as any });
  const view = app.render({ reduxStore: store, views: () => <BottomPanel /> });
  return { app, view, store };
}
const goToAi = () => fireEvent.click(screen.getByText("Lowcoder AI"));
const height = () => useEditorLayoutStore.getState().panelStyle.bottom.h;

describe("BottomPanel data tab", () => {
  it("opens on the data panel with the result panel above it at the saved height", async () => {
    await mountPanel();
    expect(screen.getByText("data panel")).toBeInTheDocument();
    expect(screen.getByText(`result panel at ${height()}`)).toBeInTheDocument();
    expect(screen.getByTestId("resizable")).toHaveAttribute("data-height", String(height()));
  }, COLD_TEST_TIMEOUT_MS);

  it("limits the height to the window minus the headers", async () => {
    await mountPanel();
    expect(screen.getByTestId("resizable")).toHaveAttribute("data-max", String(MAX_PANEL_HEIGHT_PX));
    expect(screen.getByTestId("resizable")).toHaveAttribute("data-min", "285");
  }, COLD_TEST_TIMEOUT_MS);

  it("a resize keeps the browser from selecting text while it lasts and saves the new height at its end", async () => {
    await mountPanel();
    expect(fireEvent.mouseDown(window)).toBe(true);
    fireEvent.click(screen.getByText("resize start"));
    expect(fireEvent.mouseDown(window)).toBe(false);
    fireEvent.click(screen.getByText("resize stop"));
    expect(height()).toBe(410);
    expect(fireEvent.mouseDown(window)).toBe(true);
    expect(JSON.parse(localStorage.getItem("editor_panel_style")!).bottom.h).toBe(410);
  }, COLD_TEST_TIMEOUT_MS);
});

describe("BottomPanel AI tab", () => {
  it("switching to Lowcoder AI replaces the data panel", async () => {
    await mountPanel();
    goToAi();
    expect(screen.queryByText("data panel")).not.toBeInTheDocument();
    expect(screen.getByText(/selected query: none/)).toBeInTheDocument();
    fireEvent.click(screen.getByText("Data Queries"));
    expect(screen.getByText("data panel")).toBeInTheDocument();
  }, COLD_TEST_TIMEOUT_MS);

  it("offers the queries of the app and chats with the one that was remembered", async () => {
    await mountPanel({ remembered: "q1" });
    goToAi();
    expect(screen.getByText("selected query: q1; options: q1,q2; expanded: false")).toBeInTheDocument();
    expect(screen.getByText("chat with q1 in LC_AI")).toBeInTheDocument();
  }, COLD_TEST_TIMEOUT_MS);

  it("choosing a query remembers it and chats with it", async () => {
    await mountPanel();
    goToAi();
    expect(screen.getByText("welcome subscribed=true")).toBeInTheDocument();
    fireEvent.click(screen.getByText("pick q2"));
    expect(localStorage.getItem(SELECTED_QUERY_KEY)).toBe("q2");
    expect(screen.getByText("chat with q2 in LC_AI")).toBeInTheDocument();
  }, COLD_TEST_TIMEOUT_MS);

  it("a remembered query that the app no longer has is not used", async () => {
    await mountPanel({ remembered: "gone" });
    goToAi();
    expect(screen.getByText(/selected query: none/)).toBeInTheDocument();
    expect(screen.queryByText(/chat with/)).not.toBeInTheDocument();
  }, COLD_TEST_TIMEOUT_MS);

  it("expanding makes the panel as high as the window allows, and expanding again gives the old height back", async () => {
    await mountPanel();
    const before = height();
    goToAi();
    fireEvent.click(screen.getByText("header expand"));
    expect(height()).toBe(EXPANDED_HEIGHT_PX);
    expect(screen.getByText(/expanded: true/)).toBeInTheDocument();
    fireEvent.click(screen.getByText("header expand"));
    expect(height()).toBe(before);
    expect(screen.getByText(/expanded: false/)).toBeInTheDocument();
  }, COLD_TEST_TIMEOUT_MS);

  it("opens the language guide and closes it again", async () => {
    await mountPanel();
    goToAi();
    fireEvent.click(screen.getByText("header language"));
    fireEvent.click(screen.getByText("language guide open"));
    expect(screen.queryByText("language guide open")).not.toBeInTheDocument();
  }, COLD_TEST_TIMEOUT_MS);

  it("opens the model setup with the access status, lets it choose a query and closes it", async () => {
    await mountPanel();
    goToAi();
    fireEvent.click(screen.getByText("header setup"));
    expect(screen.getByText("setup ready")).toBeInTheDocument();
    fireEvent.click(screen.getByText("setup selects q1"));
    expect(localStorage.getItem(SELECTED_QUERY_KEY)).toBe("q1");
    fireEvent.click(screen.getByText("setup close"));
    expect(screen.queryByText(/^setup /)).not.toBeInTheDocument();
  }, COLD_TEST_TIMEOUT_MS);

  it("tells a user without access that the subscription is missing, once the subscriptions are known", async () => {
    await mountPanel({ access: false });
    goToAi();
    expect(screen.getByText("welcome subscribed=false")).toBeInTheDocument();
    expect(screen.queryByText(/chat with/)).not.toBeInTheDocument();
  }, COLD_TEST_TIMEOUT_MS);

  it("says it is checking the access while the subscriptions load", async () => {
    await mountPanel({ access: false, loaded: false });
    goToAi();
    expect(screen.getByText(trans("automator.panel.checkingAccess"))).toBeInTheDocument();
    expect(screen.queryByText("welcome subscribed=false")).not.toBeInTheDocument();
  }, COLD_TEST_TIMEOUT_MS);

  it("shows the access error and a link to the subscription settings when the subscriptions cannot be read", async () => {
    await mountPanel({ access: false, error: "Network unavailable" });
    goToAi();
    expect(screen.getByText(trans("automator.panel.accessError"))).toBeInTheDocument();
    expect(screen.getByText(trans("automator.panel.retryAccess"))).toBeInTheDocument();
    const link = screen.getByText(trans("automator.panel.subscriptionSettings")).closest("a") as HTMLAnchorElement;
    expect(link).toHaveAttribute("href", SUBSCRIPTION_SETTING);
    expect(link).toHaveAttribute("target", "_blank");
  }, COLD_TEST_TIMEOUT_MS);

  it("the model setup of a user whose access is still being checked says so", async () => {
    await mountPanel({ access: false, loaded: false });
    goToAi();
    fireEvent.click(screen.getByText("header setup"));
    expect(screen.getByText("setup checking")).toBeInTheDocument();
  }, COLD_TEST_TIMEOUT_MS);

  it("the model setup of a user without a subscription says it is unavailable", async () => {
    await mountPanel({ access: false, loaded: true });
    goToAi();
    fireEvent.click(screen.getByText("header setup"));
    expect(screen.getByText("setup unavailable")).toBeInTheDocument();
  }, COLD_TEST_TIMEOUT_MS);
});
