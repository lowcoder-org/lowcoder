import log from "loglevel";
import {
  DefaultEditorModeStatus,
  DefaultPanelStatus,
  getCollisionStatus,
  getEditorModeStatus,
  getHomeListSort,
  getLocalThemeId,
  getMainCompValue,
  getPanelStatus,
  getPanelStyle,
  getSelectedAIQueryName,
  HOME_LIST_SORT_COLUMNS,
  PRESERVED_PREFERENCE_KEYS,
  removeCollisionStatus,
  saveCollisionStatus,
  saveEditorModeStatus,
  saveHomeListSort,
  saveMainComp,
  savePanelStatus,
  savePanelStyle,
  saveSelectedAIQueryName,
  setLocalThemeId,
} from "util/localStorageUtil";
import { UI_LANGUAGE_KEY } from "util/uiLanguageStorage";

const PANEL_STATUS_KEY = "editor_panel_status";
const PANEL_STYLE_KEY = "editor_panel_style";
const EDITOR_MODE_KEY = "editor_mode_status";
const COLLISION_KEY = "disableCollision";
const MAIN_COMP_KEY = "main_comp";
const THEME_KEY = "theme_id";
const AI_QUERY_KEY = "lc_ai_selected_query";
const HOME_SORT_KEY = "lowcoder_home_list_sort";

const DEFAULT_PANEL_STYLE = {
  bottom: { h: 285 },
  codeEditor: { w: 744, h: 468 },
  scriptsAndStyles: { w: 600, h: 560 },
};

afterEach(() => localStorage.clear());

describe("panel status", () => {
  it("is all panels open when nothing is stored", () => {
    expect(getPanelStatus()).toEqual({ left: true, bottom: true, right: true });
    expect(getPanelStatus()).toBe(DefaultPanelStatus);
  });

  it("is read back as it was saved", () => {
    savePanelStatus({ left: false, bottom: true, right: false });
    expect(getPanelStatus()).toEqual({ left: false, bottom: true, right: false });
    expect(JSON.parse(localStorage.getItem(PANEL_STATUS_KEY) as string)).toEqual({ left: false, bottom: true, right: false });
  });

  it("fills a panel missing from an older stored value with its default", () => {
    localStorage.setItem(PANEL_STATUS_KEY, JSON.stringify({ left: false }));
    expect(getPanelStatus()).toEqual({ left: false, bottom: true, right: true });
  });

  it("does not change the default object when merging", () => {
    localStorage.setItem(PANEL_STATUS_KEY, JSON.stringify({ left: false }));
    getPanelStatus();
    expect(DefaultPanelStatus).toEqual({ left: true, bottom: true, right: true });
  });
});

describe("panel style", () => {
  it("is the default size of every panel when nothing is stored", () => {
    expect(getPanelStyle()).toEqual(DEFAULT_PANEL_STYLE);
  });

  it("is read back as it was saved", () => {
    const style = { bottom: { h: 100 }, codeEditor: { w: 1, h: 2 }, scriptsAndStyles: { w: 3, h: 4 } };
    savePanelStyle(style);
    expect(getPanelStyle()).toEqual(style);
  });

  it("keeps the default of a panel the stored value does not mention (replacing a panel as a whole)", () => {
    localStorage.setItem(PANEL_STYLE_KEY, JSON.stringify({ bottom: { h: 50 } }));
    expect(getPanelStyle()).toEqual({ ...DEFAULT_PANEL_STYLE, bottom: { h: 50 } });
  });
});

describe("editor mode", () => {
  it("is 'both' when nothing is stored", () => {
    expect(getEditorModeStatus()).toBe("both");
    expect(DefaultEditorModeStatus).toBe("both");
  });

  it("is read back as it was saved, as plain text", () => {
    saveEditorModeStatus("logic");
    expect(localStorage.getItem(EDITOR_MODE_KEY)).toBe("logic");
    expect(getEditorModeStatus()).toBe("logic");
  });

  it("falls back to the default for an empty stored value", () => {
    localStorage.setItem(EDITOR_MODE_KEY, "");
    expect(getEditorModeStatus()).toBe("both");
  });
});

describe("collision status", () => {
  it("is false when nothing is stored", () => {
    expect(getCollisionStatus()).toBe(false);
  });

  it("is true only for the stored text 'true'", () => {
    saveCollisionStatus(true);
    expect(localStorage.getItem(COLLISION_KEY)).toBe("true");
    expect(getCollisionStatus()).toBe(true);
    saveCollisionStatus(false);
    expect(localStorage.getItem(COLLISION_KEY)).toBe("false");
    expect(getCollisionStatus()).toBe(false);
    localStorage.setItem(COLLISION_KEY, "TRUE");
    expect(getCollisionStatus()).toBe(false);
    localStorage.setItem(COLLISION_KEY, "1");
    expect(getCollisionStatus()).toBe(false);
  });

  it("can be removed, leaving no entry at all", () => {
    saveCollisionStatus(true);
    removeCollisionStatus();
    expect(localStorage.getItem(COLLISION_KEY)).toBeNull();
    expect(getCollisionStatus()).toBe(false);
  });
});

describe("main component", () => {
  it("is an empty object when nothing is stored", () => {
    expect(getMainCompValue()).toEqual({});
  });

  it("is read back as the JSON that was saved", () => {
    const dsl = { ui: { items: { a: 1 } }, hooks: [], n: null };
    saveMainComp(dsl);
    expect(JSON.parse(localStorage.getItem(MAIN_COMP_KEY) as string)).toEqual(dsl);
    expect(getMainCompValue()).toEqual(dsl);
  });

  it("is an empty object, with a logged error, for a stored value that is not JSON", () => {
    const error = jest.spyOn(log, "error").mockImplementation(() => undefined);
    localStorage.setItem(MAIN_COMP_KEY, "{broken");
    expect(getMainCompValue()).toEqual({});
    expect(error).toHaveBeenCalledWith("get local comp fail", expect.any(SyntaxError));
  });

  it("does not log anything for a missing value", () => {
    const error = jest.spyOn(log, "error").mockImplementation(() => undefined);
    getMainCompValue();
    expect(error).not.toHaveBeenCalled();
  });
});

describe("theme id", () => {
  it("is null before it is set, then the value that was set", () => {
    expect(getLocalThemeId()).toBeNull();
    setLocalThemeId("theme-7");
    expect(getLocalThemeId()).toBe("theme-7");
    expect(localStorage.getItem(THEME_KEY)).toBe("theme-7");
  });
});

describe("selected AI query", () => {
  it("is an empty string when nothing is stored", () => {
    expect(getSelectedAIQueryName()).toBe("");
  });

  it("is read back as it was saved", () => {
    saveSelectedAIQueryName("query1");
    expect(localStorage.getItem(AI_QUERY_KEY)).toBe("query1");
    expect(getSelectedAIQueryName()).toBe("query1");
  });

  it("saving an empty name removes the entry", () => {
    saveSelectedAIQueryName("query1");
    saveSelectedAIQueryName("");
    expect(localStorage.getItem(AI_QUERY_KEY)).toBeNull();
    expect(getSelectedAIQueryName()).toBe("");
  });
});

describe("home list sort validation", () => {
  it.each(HOME_LIST_SORT_COLUMNS)("accepts the column %s in both orders", (column) => {
    saveHomeListSort({ column, order: "ascend" });
    expect(getHomeListSort()).toEqual({ column, order: "ascend" });
    saveHomeListSort({ column, order: "descend" });
    expect(getHomeListSort()).toEqual({ column, order: "descend" });
  });

  it.each([
    ["an unknown column", { column: "size", order: "ascend" }],
    ["an unknown order", { column: "name", order: "up" }],
    ["a missing order", { column: "name" }],
    ["a missing column", { order: "ascend" }],
    ["an empty object", {}],
    ["null", null],
    ["a number", 5],
    ["a string", "name"],
    ["an array", ["name", "ascend"]],
  ])("is none for %s", (_label, stored) => {
    localStorage.setItem(HOME_SORT_KEY, JSON.stringify(stored));
    expect(getHomeListSort()).toBeNull();
  });

  it("drops extra fields from a stored value", () => {
    localStorage.setItem(HOME_SORT_KEY, JSON.stringify({ column: "type", order: "descend", extra: 1 }));
    expect(getHomeListSort()).toStrictEqual({ column: "type", order: "descend" });
  });
});

describe("PRESERVED_PREFERENCE_KEYS", () => {
  it("lists the layout, the list sort and the interface language, which a sign-out keeps", () => {
    expect(PRESERVED_PREFERENCE_KEYS).toEqual(["lowcoder_home_layout", HOME_SORT_KEY, UI_LANGUAGE_KEY]);
  });

  it("does not list anything about the signed-in user or workspace", () => {
    for (const key of [MAIN_COMP_KEY, THEME_KEY, AI_QUERY_KEY, "lowcoder_last_workspace_id"]) {
      expect(PRESERVED_PREFERENCE_KEYS).not.toContain(key);
    }
  });
});
