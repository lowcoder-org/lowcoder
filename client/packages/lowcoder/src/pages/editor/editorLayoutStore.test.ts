import { restoreLocalStorageItem } from "test/teardown.test.helpers";
import { DefaultPanelStatus } from "util/localStorageUtil";
import { useEditorLayoutStore } from "./editorLayoutStore";

const LOG_TAG = "[editorLayoutStore]";
const PANEL_STATUS_KEY = "editor_panel_status";
const PANEL_STYLE_KEY = "editor_panel_style";
const ALL_CLOSED = { left: false, bottom: false, right: false };
const BOTTOM_HEIGHT_PX = 333;
const CODE_EDITOR_SIZE = { w: 801, h: 502 };
const SCRIPTS_SIZE = { w: 640, h: 590 };

const state = () => useEditorLayoutStore.getState();
const storedStatus = () => JSON.parse(localStorage.getItem(PANEL_STATUS_KEY) ?? "null");
const storedStyle = () => JSON.parse(localStorage.getItem(PANEL_STYLE_KEY) ?? "null");

let initial: ReturnType<typeof state>;

beforeAll(() => {
  initial = state();
});

beforeEach(() => {
  restoreLocalStorageItem(PANEL_STATUS_KEY);
  restoreLocalStorageItem(PANEL_STYLE_KEY);
  localStorage.removeItem(PANEL_STATUS_KEY);
  localStorage.removeItem(PANEL_STYLE_KEY);
  // the store is a module singleton: every test starts from the state the module created
  useEditorLayoutStore.setState(initial, true);
  useEditorLayoutStore.setState({ panelStatus: { ...DefaultPanelStatus }, prePanelStatus: { ...DefaultPanelStatus } });
});

afterAll(() => {
  useEditorLayoutStore.setState(initial, true);
});

describe("togglePanel", () => {
  it("flips only the named panel and saves the layout", () => {
    state().togglePanel("left");
    console.log(LOG_TAG, "after toggling left", state().panelStatus, storedStatus());
    expect(state().panelStatus).toEqual({ left: false, bottom: true, right: true });
    expect(storedStatus()).toEqual({ left: false, bottom: true, right: true });

    state().togglePanel("left");
    expect(state().panelStatus).toEqual({ left: true, bottom: true, right: true });
  });

  it("collapses every panel when one is open, and remembers the layout it replaced", () => {
    useEditorLayoutStore.setState({ panelStatus: { left: true, bottom: false, right: true } });
    state().togglePanel();
    expect(state().panelStatus).toEqual(ALL_CLOSED);
    expect(state().prePanelStatus).toEqual({ left: true, bottom: false, right: true });
    expect(storedStatus()).toEqual(ALL_CLOSED);
  });

  it("brings the remembered layout back when everything is closed", () => {
    useEditorLayoutStore.setState({ panelStatus: { left: false, bottom: true, right: true } });
    state().togglePanel();
    state().togglePanel();
    console.log(LOG_TAG, "after collapse and restore", state().panelStatus);
    expect(state().panelStatus).toEqual({ left: false, bottom: true, right: true });
    expect(storedStatus()).toEqual({ left: false, bottom: true, right: true });
  });

  it("opens the default layout when everything was closed one by one and nothing is remembered", () => {
    state().togglePanel("left");
    state().togglePanel("bottom");
    state().togglePanel("right");
    expect(state().panelStatus).toEqual(ALL_CLOSED);
    state().togglePanel();
    expect(state().panelStatus).toEqual(DefaultPanelStatus);
  });
});

describe("setPanel", () => {
  it("changes and saves the named panel", () => {
    state().setPanel("bottom", false);
    expect(state().panelStatus).toEqual({ left: true, bottom: false, right: true });
    expect(storedStatus()).toEqual({ left: true, bottom: false, right: true });
  });

  it("does nothing, and saves nothing, when the panel already has that state", () => {
    const before = state().panelStatus;
    state().setPanel("left", true);
    expect(state().panelStatus).toBe(before);
    expect(localStorage.getItem(PANEL_STATUS_KEY)).toBeNull();
  });
});

describe("resetPanelStatus", () => {
  it("opens every panel without overwriting the saved layout", () => {
    state().setPanel("left", false);
    const saved = localStorage.getItem(PANEL_STATUS_KEY);
    expect(state().panelStatus.left).toBe(false);
    state().resetPanelStatus();
    expect(state().panelStatus).toEqual(DefaultPanelStatus);
    expect(localStorage.getItem(PANEL_STATUS_KEY)).toBe(saved);
  });
});

describe("panel sizes", () => {
  it("setBottomHeight stores the height and keeps the other sizes", () => {
    const otherSizes = { codeEditor: state().panelStyle.codeEditor, scriptsAndStyles: state().panelStyle.scriptsAndStyles };
    state().setBottomHeight(BOTTOM_HEIGHT_PX);
    expect(state().panelStyle.bottom).toEqual({ h: BOTTOM_HEIGHT_PX });
    expect(state().panelStyle.codeEditor).toEqual(otherSizes.codeEditor);
    expect(state().panelStyle.scriptsAndStyles).toEqual(otherSizes.scriptsAndStyles);
    expect(storedStyle().bottom).toEqual({ h: BOTTOM_HEIGHT_PX });
  });

  it("setBottomHeight with the current height changes and saves nothing", () => {
    const before = state().panelStyle;
    state().setBottomHeight(before.bottom.h);
    expect(state().panelStyle).toBe(before);
    expect(localStorage.getItem(PANEL_STYLE_KEY)).toBeNull();
  });

  it("setCodeEditorSize stores both sides; a change of one side alone counts as a change", () => {
    state().setCodeEditorSize(CODE_EDITOR_SIZE);
    expect(state().panelStyle.codeEditor).toEqual(CODE_EDITOR_SIZE);
    expect(storedStyle().codeEditor).toEqual(CODE_EDITOR_SIZE);

    const afterFirst = state().panelStyle;
    state().setCodeEditorSize(CODE_EDITOR_SIZE);
    expect(state().panelStyle).toBe(afterFirst);

    state().setCodeEditorSize({ w: CODE_EDITOR_SIZE.w, h: CODE_EDITOR_SIZE.h + 1 });
    expect(state().panelStyle.codeEditor).toEqual({ w: CODE_EDITOR_SIZE.w, h: CODE_EDITOR_SIZE.h + 1 });
    state().setCodeEditorSize({ w: CODE_EDITOR_SIZE.w + 1, h: CODE_EDITOR_SIZE.h + 1 });
    expect(state().panelStyle.codeEditor).toEqual({ w: CODE_EDITOR_SIZE.w + 1, h: CODE_EDITOR_SIZE.h + 1 });
  });

  it("setScriptsAndStylesSize stores both sides; the same size is ignored", () => {
    state().setScriptsAndStylesSize(SCRIPTS_SIZE);
    expect(state().panelStyle.scriptsAndStyles).toEqual(SCRIPTS_SIZE);
    expect(storedStyle().scriptsAndStyles).toEqual(SCRIPTS_SIZE);

    const afterFirst = state().panelStyle;
    state().setScriptsAndStylesSize(SCRIPTS_SIZE);
    expect(state().panelStyle).toBe(afterFirst);

    state().setScriptsAndStylesSize({ w: SCRIPTS_SIZE.w + 1, h: SCRIPTS_SIZE.h });
    expect(state().panelStyle.scriptsAndStyles.w).toBe(SCRIPTS_SIZE.w + 1);
    state().setScriptsAndStylesSize({ w: SCRIPTS_SIZE.w + 1, h: SCRIPTS_SIZE.h + 1 });
    expect(state().panelStyle.scriptsAndStyles.h).toBe(SCRIPTS_SIZE.h + 1);
  });
});
