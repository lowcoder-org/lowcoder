import "@testing-library/jest-dom";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route } from "react-router-dom";
import React from "react";
import { mountAppRoot, MountedAppRoot } from "test/compHarness.test.helpers";
import { createTestStore } from "test/pageHarness.test.helpers";
import { stubAxios } from "test/httpBoundary.test.helpers";
import { resetEditorLayoutStore, TWO_TEXTS_DSL } from "test/editorShell/editorShell.test.helpers";
import { registerRestorer } from "test/teardown.test.helpers";
import { ExternalEditorContext } from "util/context/ExternalEditorContext";
import { useEditorLayoutStore } from "pages/editor/editorLayoutStore";
import { AppTypeEnum } from "constants/applicationConstants";
import { PUBLIC_APP_ID } from "constants/publicApp";
import { PreviewContainerID } from "constants/domLocators";
import { ReduxActionTypes } from "constants/reduxActionConstants";
import { trans } from "i18n";
import { draggingUtils } from "layout";
import EditorView from "pages/editor/editorView";

// the pieces around the view are covered by their own suites: here they are markers that show what the view hands them
jest.mock("pages/common/header", () => ({
  __esModule: true,
  default: (props: any) => (
    <div data-testid="header" data-mode={props.editorModeStatus}>
      <button onClick={() => props.toggleEditorModeStatus("layout")}>mode-layout</button>
      <button onClick={() => props.toggleEditorModeStatus(undefined)}>mode-default</button>
    </div>
  ),
}));
jest.mock("pages/common/previewHeader", () => ({ PreviewHeader: () => <div data-testid="preview-header" /> }));
jest.mock("pages/common/help", () => ({
  HelpDropdown: (props: any) => (
    <button data-testid="help" data-shown={String(props.showShortcutList)} onClick={() => props.setShowShortcutList(true)}>
      help
    </button>
  ),
}));
jest.mock("pages/editor/LeftContent", () => ({ LeftContent: () => <div data-testid="left-state" /> }));
jest.mock("pages/editor/LeftLayersContent", () => ({ LeftLayersContent: () => <div data-testid="left-layers" /> }));
jest.mock("pages/editor/bottom/BottomPanel", () => ({ __esModule: true, default: () => <div data-testid="bottom" /> }));
jest.mock("pages/editor/bottom/BottomContent", () => ({ BottomSkeleton: () => <div data-testid="bottom-skeleton" /> }));
jest.mock("pages/tutorials/editorTutorials", () => ({ __esModule: true, default: () => <div data-testid="tutorials" /> }));
jest.mock("pages/editor/right/RightPanel", () => ({
  __esModule: true,
  default: (props: any) => (
    <div data-testid="right" data-property={String(props.showPropertyPane)}>
      <button onClick={() => props.onCompDrag("dragged-comp")}>drag-comp</button>
      <button onClick={() => props.onTabChange("property")}>tab-property</button>
      <button onClick={() => props.onTabChange("insert")}>tab-insert</button>
    </div>
  ),
}));
jest.mock("pages/editor/editorHotKeys", () => ({
  CustomShortcutWrapper: (props: any) => <div data-testid="custom-shortcuts">{props.children}</div>,
  EditorGlobalHotKeys: (props: any) => (
    <div data-testid="global-hotkeys" data-disabled={String(!!props.disabled)}>
      <button onClick={props.toggleShortcutList}>toggle-shortcuts</button>
      {props.children}
    </div>
  ),
  EditorHotKeys: (props: any) => (
    <div data-testid="editor-hotkeys" data-disabled={String(!!props.disabled)}>
      {props.children}
    </div>
  ),
}));
jest.mock("react-device-mockup", () => ({
  IPadMockup: (props: any) => (
    <div data-testid="ipad" data-landscape={String(props.isLandscape)} data-width={props.screenWidth} className={props.className}>
      {props.children}
    </div>
  ),
  IPhoneMockup: (props: any) => (
    <div data-testid="iphone" data-landscape={String(props.isLandscape)} data-width={props.screenWidth} className={props.className}>
      {props.children}
    </div>
  ),
}));

const COLD_TEST_TIMEOUT_MS = 20000;
const APP_ID = "app-view-1";
const APP_NAME = "Quarterly report";
const APP_DESCRIPTION = "numbers of the quarter";
const SETTINGS_TITLE = "Title from the app settings";
const WINDOW_HEIGHT_PX = 701;
const OTHER_WINDOW_HEIGHT_PX = 555;
const SIDER_ITEMS_STANDARD = 5;
const SIDER_ITEMS_AGGREGATION = 4;
const SIDER_STATE = 0;
const SIDER_SETTING = 1;
const SIDER_CANVAS = 2;
const SIDER_JS = 3;
const SIDER_LAYOUT = 4;
const SIDEBAR_COLOR = "#123456";

type Options = {
  dsl?: object;
  route?: string;
  state?: object;
  readOnly?: boolean;
  hideHeader?: boolean;
  application?: Record<string, unknown> | null;
  commonSettings?: object;
  branding?: object;
  showAppSnapshot?: boolean;
};

async function mountView(options: Options = {}) {
  stubAxios({});
  resetEditorLayoutStore();
  const app = await mountAppRoot((options.dsl ?? TWO_TEXTS_DSL) as any);
  const application =
    options.application === null
      ? undefined
      : { applicationId: APP_ID, applicationType: AppTypeEnum.Application, name: APP_NAME, description: APP_DESCRIPTION, ...options.application };
  const { store } = createTestStore({
    preloadedState: {
      ui: {
        application: { currentApplication: application },
        commonSettings: { settings: options.commonSettings ?? {} },
        appSnapshot: { showAppSnapshot: !!options.showAppSnapshot },
        enterprise: options.branding ? { globalBranding: { config_set: options.branding } } : {},
      },
    } as any,
  });
  const dispatched: any[] = [];
  const original = store.dispatch.bind(store);
  jest.spyOn(store, "dispatch").mockImplementation(((a: any) => {
    dispatched.push(a);
    return original(a);
  }) as any);
  const view = app.render({
    reduxStore: store,
    views: (root) => (
      <MemoryRouter initialEntries={[{ pathname: (options.route ?? `/apps/${APP_ID}/edit`).split("?")[0], search: (options.route ?? "").split("?")[1] ? `?${(options.route ?? "").split("?")[1]}` : "", state: options.state }]}>
        <Route path="/apps/:applicationId/:viewMode">
          <ExternalEditorContext.Provider
            value={{ readOnly: !!options.readOnly, hideHeader: !!options.hideHeader, applicationId: APP_ID, appType: AppTypeEnum.Application } as any}
          >
            <React.Suspense fallback={<div data-testid="suspended" />}>
              <EditorView uiComp={root.children.ui as any} preloadComp={root.children.preload as any} />
            </React.Suspense>
          </ExternalEditorContext.Provider>
        </Route>
      </MemoryRouter>
    ),
  });
  return { app, view, store, dispatched };
}

const siderItems = () => Array.from(document.querySelectorAll(".ant-menu-item")) as HTMLElement[];
const hookViewCount = (app: MountedAppRoot) => Object.keys(app.editorState().getHooksComp().children).length;
const leftOpen = () => useEditorLayoutStore.getState().panelStatus.left;

afterEach(() => {
  document.title = "";
});

describe("EditorView in the editor", () => {
  it("lays out header, side bar, left panel, canvas, bottom panel and right panel of an editable app", async () => {
    const { app } = await mountView();
    expect(await screen.findByTestId("header", undefined, { timeout: 5000 })).toHaveAttribute("data-mode", "both");
    expect(screen.queryByTestId("preview-header")).not.toBeInTheDocument();
    expect(await screen.findByTestId("left-state")).toBeInTheDocument();
    expect(await screen.findByTestId("bottom")).toBeInTheDocument();
    expect(await screen.findByTestId("right")).toHaveAttribute("data-property", "false");
    expect(siderItems()).toHaveLength(SIDER_ITEMS_STANDARD);
    expect(document.getElementById("__canvas_container__")).toBeInTheDocument();
    expect(screen.getByTestId("global-hotkeys")).toHaveAttribute("data-disabled", "false");
    expect(screen.getByTestId("editor-hotkeys")).toHaveAttribute("data-disabled", "false");
    expect(screen.getByTestId("help")).toBeInTheDocument();
    expect(app.editorState()).toBeDefined();
  }, COLD_TEST_TIMEOUT_MS);

  it("shows the preview header instead of the header for the public application", async () => {
    await mountView({ application: { applicationId: PUBLIC_APP_ID } });
    expect(await screen.findByTestId("preview-header", undefined, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.queryByTestId("header")).not.toBeInTheDocument();
  }, COLD_TEST_TIMEOUT_MS);

  it("gives the header a toggle for the editor mode, defaulting to both", async () => {
    const { app } = await mountView();
    const header = await screen.findByTestId("header", undefined, { timeout: 5000 });
    fireEvent.click(screen.getByText("mode-layout"));
    await waitFor(() => expect(app.store.getState().editorModeStatus).toBe("layout"));
    await waitFor(() => expect(header).toHaveAttribute("data-mode", "layout"));
    fireEvent.click(screen.getByText("mode-default"));
    await waitFor(() => expect(app.store.getState().editorModeStatus).toBe("both"));
  }, COLD_TEST_TIMEOUT_MS);

  it("hides the left and bottom panel in the layout mode but keeps the right panel", async () => {
    await mountView();
    await screen.findByTestId("left-state", undefined, { timeout: 5000 });
    await screen.findByTestId("bottom");
    fireEvent.click(screen.getByText("mode-layout"));
    await waitFor(() => expect(screen.queryByTestId("left-state")).not.toBeInTheDocument());
    expect(screen.queryByTestId("bottom")).not.toBeInTheDocument();
    expect(screen.getByTestId("right")).toBeInTheDocument();
  }, COLD_TEST_TIMEOUT_MS);

  it("shows the panels the layout store has open and no others", async () => {
    await mountView();
    await screen.findByTestId("left-state", undefined, { timeout: 5000 });
    act(() => useEditorLayoutStore.getState().setPanel("left", false));
    act(() => useEditorLayoutStore.getState().setPanel("bottom", false));
    act(() => useEditorLayoutStore.getState().setPanel("right", false));
    await waitFor(() => expect(screen.queryByTestId("left-state")).not.toBeInTheDocument());
    expect(screen.queryByTestId("bottom")).not.toBeInTheDocument();
    expect(screen.queryByTestId("right")).not.toBeInTheDocument();
    expect(screen.getByTestId("editor-hotkeys")).toBeInTheDocument();
  }, COLD_TEST_TIMEOUT_MS);

  describe("side bar", () => {
    it.each([
      { name: "setting", index: SIDER_SETTING, expected: () => screen.getByText(trans("appSetting.title")) },
      { name: "canvas", index: SIDER_CANVAS, expected: () => screen.getByText(trans("appSetting.themeSettings")) },
      { name: "js", index: SIDER_JS, expected: () => screen.getByText(trans("leftPanel.toolbarTitle")) },
    ])("opens the $name tab of the left panel", async ({ index, expected }) => {
      await mountView();
      await screen.findByTestId("left-state", undefined, { timeout: 5000 });
      fireEvent.click(siderItems()[index]);
      await waitFor(() => expect(screen.queryByTestId("left-state")).not.toBeInTheDocument());
      expect(expected()).toBeInTheDocument();
    }, COLD_TEST_TIMEOUT_MS);

    it("opens the layers tab of the left panel", async () => {
      await mountView();
      await screen.findByTestId("left-state", undefined, { timeout: 5000 });
      fireEvent.click(siderItems()[SIDER_LAYOUT]);
      expect(await screen.findByTestId("left-layers")).toBeInTheDocument();
      expect(screen.queryByTestId("left-state")).not.toBeInTheDocument();
    }, COLD_TEST_TIMEOUT_MS);

    it("clicking the open tab again closes the left panel, clicking another tab opens it again", async () => {
      await mountView();
      await screen.findByTestId("left-state", undefined, { timeout: 5000 });
      fireEvent.click(siderItems()[SIDER_STATE]);
      await waitFor(() => expect(leftOpen()).toBe(false));
      expect(screen.queryByTestId("left-state")).not.toBeInTheDocument();
      fireEvent.click(siderItems()[SIDER_LAYOUT]);
      await waitFor(() => expect(leftOpen()).toBe(true));
      expect(await screen.findByTestId("left-layers")).toBeInTheDocument();
      // an open panel on another tab stays open when the first tab is clicked
      fireEvent.click(siderItems()[SIDER_STATE]);
      await waitFor(() => expect(screen.getByTestId("left-state")).toBeInTheDocument());
      expect(leftOpen()).toBe(true);
    }, COLD_TEST_TIMEOUT_MS);

    it("leaves the layers tab out for navigation and tab layout apps", async () => {
      await mountView({ application: { applicationType: AppTypeEnum.NavLayout } });
      await screen.findByTestId("left-state", undefined, { timeout: 5000 });
      expect(siderItems()).toHaveLength(SIDER_ITEMS_AGGREGATION);
    }, COLD_TEST_TIMEOUT_MS);

    it("offers only the shorter tab list while the application is not known yet", async () => {
      await mountView({ application: null });
      await screen.findByTestId("left-state", undefined, { timeout: 5000 });
      expect(siderItems()).toHaveLength(SIDER_ITEMS_AGGREGATION);
    }, COLD_TEST_TIMEOUT_MS);

    it("the script tab opens the scripts and styles dialog through the external editor state", async () => {
      const { dispatched } = await mountView();
      await screen.findByTestId("left-state", undefined, { timeout: 5000 });
      fireEvent.click(siderItems()[SIDER_JS]);
      fireEvent.click(await screen.findByText(trans("leftPanel.toolbarPreload")));
      const action = dispatched.find((a) => a.type === ReduxActionTypes.SET_EDITOR_EXTERNAL_STATE);
      expect(action.payload).toEqual({ showScriptsAndStyleModal: true });
    }, COLD_TEST_TIMEOUT_MS);

    it("shows the shortcut list state in the help button", async () => {
      await mountView();
      const help = await screen.findByTestId("help", undefined, { timeout: 5000 });
      expect(help).toHaveAttribute("data-shown", "false");
      fireEvent.click(help);
      await waitFor(() => expect(screen.getByTestId("help")).toHaveAttribute("data-shown", "true"));
      fireEvent.click(screen.getByText("toggle-shortcuts"));
      await waitFor(() => expect(screen.getByTestId("help")).toHaveAttribute("data-shown", "false"));
    }, COLD_TEST_TIMEOUT_MS);

    it("takes its colours from the branding of the workspace", async () => {
      await mountView({ branding: { editorSidebarColor: SIDEBAR_COLOR } });
      await screen.findByTestId("left-state", undefined, { timeout: 5000 });
      const css = Array.from(document.querySelectorAll("style")).map((s) => s.textContent ?? "").join("\n");
      expect(css).toMatch(new RegExp(`background-color:\\s*${SIDEBAR_COLOR}`));
    }, COLD_TEST_TIMEOUT_MS);
  });

  describe("right panel", () => {
    it("tells the editor which component is dragged and whether the property pane is shown", async () => {
      const { app } = await mountView();
      await screen.findByTestId("right", undefined, { timeout: 5000 });
      fireEvent.click(screen.getByText("drag-comp"));
      expect(app.store.getState().draggingCompType).toBe("dragged-comp");
      fireEvent.click(screen.getByText("tab-property"));
      await waitFor(() => expect(screen.getByTestId("right")).toHaveAttribute("data-property", "true"));
      fireEvent.click(screen.getByText("tab-insert"));
      await waitFor(() => expect(screen.getByTestId("right")).toHaveAttribute("data-property", "false"));
    }, COLD_TEST_TIMEOUT_MS);
  });

  it("ends a drag by clearing the dragging state of the editor and of the layout", async () => {
    const { app } = await mountView();
    const clear = jest.spyOn(draggingUtils, "clearData");
    registerRestorer(() => clear.mockRestore());
    const hotkeys = await screen.findByTestId("global-hotkeys", undefined, { timeout: 5000 });
    act(() => app.editorState().setDraggingCompType("button"));
    expect(app.store.getState().isDragging).toBe(true);
    fireEvent.dragEnd(hotkeys);
    expect(app.store.getState().isDragging).toBe(false);
    expect(clear).toHaveBeenCalledTimes(1);
  }, COLD_TEST_TIMEOUT_MS);

  it("starts a new user guide from the default layout and shows the tutorials", async () => {
    await mountView({ state: { showNewUserGuide: true } });
    expect(await screen.findByTestId("tutorials", undefined, { timeout: 5000 })).toBeInTheDocument();
  }, COLD_TEST_TIMEOUT_MS);

  it("resets the panels to their defaults for the new user guide", async () => {
    stubAxios({});
    resetEditorLayoutStore();
    act(() => useEditorLayoutStore.getState().setPanel("bottom", false));
    expect(useEditorLayoutStore.getState().panelStatus.bottom).toBe(false);
    const app = await mountAppRoot(TWO_TEXTS_DSL as any);
    const { store } = createTestStore({ preloadedState: { ui: { application: { currentApplication: { applicationId: APP_ID } }, commonSettings: { settings: {} } } } as any });
    app.render({
      reduxStore: store,
      views: (root) => (
        <MemoryRouter initialEntries={[{ pathname: `/apps/${APP_ID}/edit`, state: { showNewUserGuide: true } }]}>
          <Route path="/apps/:applicationId/:viewMode">
            <React.Suspense fallback={null}>
              <EditorView uiComp={root.children.ui as any} preloadComp={root.children.preload as any} />
            </React.Suspense>
          </Route>
        </MemoryRouter>
      ),
    });
    await screen.findByTestId("tutorials", undefined, { timeout: 5000 });
    expect(useEditorLayoutStore.getState().panelStatus.bottom).toBe(true);
  }, COLD_TEST_TIMEOUT_MS);

  describe("devices", () => {
    it.each([
      { type: "tablet", orientation: "portrait", id: "ipad", width: "850", landscape: "false", cls: "portrait" },
      { type: "tablet", orientation: "landscape", id: "ipad", width: "1100", landscape: "true", cls: "portrait" },
      { type: "mobile", orientation: "portrait", id: "iphone", width: "450", landscape: "false", cls: "portrait" },
      { type: "mobile", orientation: "landscape", id: "iphone", width: "1200", landscape: "true", cls: "landscape" },
    ] as const)("shows the previewed canvas in a $type frame in $orientation", async ({ type, orientation, id, width, landscape, cls }) => {
      const { app } = await mountView({ readOnly: true, route: `/apps/${APP_ID}/preview` });
      await screen.findByTestId("preview-header", undefined, { timeout: 5000 });
      act(() => {
        app.store.getState().setDeviceType(type);
        app.store.getState().setDeviceOrientation(orientation);
      });
      const frame = await screen.findByTestId(id);
      expect(frame).toHaveAttribute("data-width", width);
      expect(frame).toHaveAttribute("data-landscape", landscape);
      expect(frame.className).toContain(`device-mockup ${cls}`);
      expect(frame.querySelector(`#${PreviewContainerID}`)).toBeInTheDocument();
    }, COLD_TEST_TIMEOUT_MS);

    it("shows the canvas without a frame on the desktop", async () => {
      await mountView({ readOnly: true, route: `/apps/${APP_ID}/preview` });
      await screen.findByTestId("preview-header", undefined, { timeout: 5000 });
      expect(document.getElementById(PreviewContainerID)).toBeInTheDocument();
      expect(screen.queryByTestId("ipad")).not.toBeInTheDocument();
      expect(screen.queryByTestId("iphone")).not.toBeInTheDocument();
    }, COLD_TEST_TIMEOUT_MS);

    it("takes the frame away again when the device goes back to desktop", async () => {
      const { app } = await mountView({ readOnly: true, route: `/apps/${APP_ID}/preview` });
      await screen.findByTestId("preview-header", undefined, { timeout: 5000 });
      act(() => app.store.getState().setDeviceType("mobile"));
      await screen.findByTestId("iphone");
      act(() => app.store.getState().setDeviceType("desktop"));
      await waitFor(() => expect(screen.queryByTestId("iphone")).not.toBeInTheDocument());
      expect(document.getElementById(PreviewContainerID)).toBeInTheDocument();
    }, COLD_TEST_TIMEOUT_MS);
  });

  describe("page head", () => {
    it("titles the page with the title of the app settings, else with the name of the application", async () => {
      await mountView({ dsl: { ...TWO_TEXTS_DSL, settings: { title: SETTINGS_TITLE } } });
      await waitFor(() => expect(document.title).toBe(SETTINGS_TITLE));
    }, COLD_TEST_TIMEOUT_MS);

    it("falls back to the application name when the settings have no title", async () => {
      await mountView();
      await waitFor(() => expect(document.title).toBe(APP_NAME));
    }, COLD_TEST_TIMEOUT_MS);

    it("on localhost adds the embedding meta data for the application", async () => {
      await mountView();
      await waitFor(() => expect(document.title).toBe(APP_NAME));
      expect(document.querySelector('meta[property="iframely:title"]')).toHaveAttribute("content", APP_NAME);
      expect(document.querySelector('meta[property="iframely:description"]')).toHaveAttribute("content", APP_DESCRIPTION);
    }, COLD_TEST_TIMEOUT_MS);

    it("on localhost uses the product name for the embedding meta data of an unnamed application", async () => {
      await mountView({ application: { name: "" } });
      await waitFor(() =>
        expect(document.querySelector('meta[property="iframely:title"]')).toHaveAttribute("content", "Lowcoder 3")
      );
    }, COLD_TEST_TIMEOUT_MS);
  });

  describe("window size", () => {
    it("follows the window height for the history view and stops listening when it closes", async () => {
      const original = window.innerHeight;
      registerRestorer(() => {
        Object.defineProperty(window, "innerHeight", { value: original, configurable: true, writable: true });
      });
      Object.defineProperty(window, "innerHeight", { value: WINDOW_HEIGHT_PX, configurable: true, writable: true });
      const remove = jest.spyOn(window, "removeEventListener");
      const { view } = await mountView({ showAppSnapshot: true });
      await screen.findByTestId("right", undefined, { timeout: 5000 });
      const css = () => Array.from(document.querySelectorAll("style")).map((s) => s.textContent ?? "").join("\n");
      expect(css()).toContain(`calc(${WINDOW_HEIGHT_PX}px`);
      Object.defineProperty(window, "innerHeight", { value: OTHER_WINDOW_HEIGHT_PX, configurable: true, writable: true });
      act(() => {
        window.dispatchEvent(new Event("resize"));
        window.dispatchEvent(new Event("orientationchange"));
      });
      await waitFor(() => expect(css()).toContain(`calc(${OTHER_WINDOW_HEIGHT_PX}px`));
      view.unmount();
      expect(remove.mock.calls.some(([type]) => type === "resize" || type === "orientationchange")).toBe(true);
      remove.mockRestore();
    }, COLD_TEST_TIMEOUT_MS);
  });

  describe("history view", () => {
    it("keeps the right panel open and disables the side bar while a snapshot is shown", async () => {
      await mountView({ showAppSnapshot: true });
      await screen.findByTestId("right", undefined, { timeout: 5000 });
      act(() => useEditorLayoutStore.getState().setPanel("right", false));
      expect(screen.getByTestId("right")).toBeInTheDocument();
      expect(screen.queryByTestId("help")).not.toBeInTheDocument();
      siderItems().forEach((item) => expect(item).toHaveClass("ant-menu-item-disabled"));
    }, COLD_TEST_TIMEOUT_MS);
  });
});

describe("EditorView read only", () => {
  it("with a hidden header shows only the app and its hooks", async () => {
    const { app } = await mountView({ readOnly: true, hideHeader: true });
    const wrapper = await screen.findByTestId("custom-shortcuts", undefined, { timeout: 5000 });
    expect(screen.queryByTestId("header")).not.toBeInTheDocument();
    expect(screen.queryByTestId("preview-header")).not.toBeInTheDocument();
    expect(screen.queryByTestId("left-state")).not.toBeInTheDocument();
    const hooks = Array.from(wrapper.children).at(-1) as HTMLElement;
    expect(hooks.children).toHaveLength(hookViewCount(app));
    expect(hookViewCount(app)).toBeGreaterThan(0);
  }, COLD_TEST_TIMEOUT_MS);

  it("with a header shows the preview header, the app and its hooks, and no panels", async () => {
    await mountView({ readOnly: true });
    expect(await screen.findByTestId("preview-header", undefined, { timeout: 5000 })).toBeInTheDocument();
    expect(document.getElementById(PreviewContainerID)).toBeInTheDocument();
    expect(screen.queryByTestId("header")).not.toBeInTheDocument();
    expect(screen.queryByTestId("right")).not.toBeInTheDocument();
    expect(screen.queryByTestId("global-hotkeys")).not.toBeInTheDocument();
  }, COLD_TEST_TIMEOUT_MS);

  it("titles the page with the application name", async () => {
    await mountView({ readOnly: true });
    await waitFor(() => expect(document.title).toBe(APP_NAME));
  }, COLD_TEST_TIMEOUT_MS);

  it("hides the preview header for a template", async () => {
    await mountView({ readOnly: true, route: `/apps/${APP_ID}/preview?template=1` });
    await screen.findByTestId("custom-shortcuts", undefined, { timeout: 5000 });
    await screen.findByTestId("custom-shortcuts");
    await waitFor(() => expect(document.getElementById(PreviewContainerID)).toBeInTheDocument());
    expect(screen.queryByTestId("preview-header")).not.toBeInTheDocument();
  }, COLD_TEST_TIMEOUT_MS);

  it.each([
    { label: "the app settings hide it", dsl: { ...TWO_TEXTS_DSL, settings: { showHeaderInPublic: false } }, commonSettings: { showHeaderInPublicApps: true } },
    { label: "the organisation hides it", dsl: TWO_TEXTS_DSL, commonSettings: { showHeaderInPublicApps: false } },
  ])("hides the preview header in the published view when $label", async ({ dsl, commonSettings }) => {
    await mountView({ readOnly: true, route: `/apps/${APP_ID}/view`, dsl, commonSettings });
    await screen.findByTestId("custom-shortcuts", undefined, { timeout: 5000 });
    await waitFor(() => expect(document.getElementById(PreviewContainerID)).not.toBeInTheDocument());
    expect(screen.queryByTestId("preview-header")).not.toBeInTheDocument();
  }, COLD_TEST_TIMEOUT_MS);

  it("shows the preview header in the published view when both the app and the organisation allow it", async () => {
    await mountView({ readOnly: true, route: `/apps/${APP_ID}/view`, commonSettings: { showHeaderInPublicApps: true } });
    expect(await screen.findByTestId("preview-header", undefined, { timeout: 5000 })).toBeInTheDocument();
  }, COLD_TEST_TIMEOUT_MS);

  it("opens the editor layout with a snapshot instead of the plain view", async () => {
    await mountView({ readOnly: true, showAppSnapshot: true });
    expect(await screen.findByTestId("right", undefined, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.getByTestId("global-hotkeys")).toHaveAttribute("data-disabled", "true");
    expect(screen.getByTestId("editor-hotkeys")).toHaveAttribute("data-disabled", "true");
  }, COLD_TEST_TIMEOUT_MS);
});
