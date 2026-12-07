import type { PanelStatus } from "pages/common/header";
import type { DisabledCollisionStatus as DisabledCollisionStatus } from "pages/editor/LeftLayersContent";
import type { EditorModeStatus } from "pages/common/header";
import log from "loglevel";
import { JSONValue } from "util/jsonTypes";
import { UI_LANGUAGE_KEY } from "util/uiLanguageStorage";

export type PanelStyle = {
  bottom: {
    h: number;
  };
  codeEditor: {
    w: number;
    h: number;
  };
  scriptsAndStyles: {
    w: number;
    h: number;
  };
};

export const DefaultPanelStatus: PanelStatus = {
  left: true,
  bottom: true,
  right: true,
};

const DefaultPanelStyle: PanelStyle = {
  bottom: {
    h: 285,
  },
  codeEditor: {
    w: 744,
    h: 468,
  },
  scriptsAndStyles: {
    w: 600,
    h: 560,
  },
};

export function savePanelStatus(panelStatus: PanelStatus) {
  localStorage.setItem("editor_panel_status", JSON.stringify(panelStatus));
}

export function getPanelStatus(): PanelStatus {
  const str = localStorage.getItem("editor_panel_status");
  if (!str) {
    return DefaultPanelStatus;
  }
  return { ...DefaultPanelStatus, ...JSON.parse(str) };
}

export function saveEditorModeStatus(editorModeStatus: EditorModeStatus) {
  localStorage.setItem("editor_mode_status", editorModeStatus);
}
//ADDED BY FRED TO SAVE enabledCollision
export function saveCollisionStatus(
  collisionStatus: boolean
) {
  localStorage.setItem("disableCollision", String(collisionStatus));
}

// export const DefaultCollisionStatus: DisabledCollisionStatus = "true";
export function getCollisionStatus(): boolean {
  const str = localStorage.getItem("disableCollision");
  if (str === 'true') {
    return true;
  }
  return false;
}

export function removeCollisionStatus() {
  localStorage.removeItem("disableCollision");
}

export const DefaultEditorModeStatus: EditorModeStatus = "both";
export function getEditorModeStatus(): EditorModeStatus {
  const str = localStorage.getItem("editor_mode_status");
  if (!str) {
    return DefaultEditorModeStatus;
  }
  return str as EditorModeStatus;
}

export function savePanelStyle(panelStyle: PanelStyle) {
  localStorage.setItem("editor_panel_style", JSON.stringify(panelStyle));
}

export function getPanelStyle(): PanelStyle {
  const str = localStorage.getItem("editor_panel_style");
  if (!str) {
    return DefaultPanelStyle;
  }
  return { ...DefaultPanelStyle, ...JSON.parse(str) };
}

export function saveMainComp(compJson: JSONValue) {
  localStorage.setItem("main_comp", JSON.stringify(compJson));
}

export function getMainCompValue(): object {
  const compStr = localStorage.getItem("main_comp");
  try {
    if (!compStr) {
      return {};
    }
    return JSON.parse(compStr);
  } catch (e) {
    log.error("get local comp fail", e);
    return {};
  }
}

export type HomeLayoutType = "list" | "card";

const HOME_LAYOUT_KEY = "lowcoder_home_layout";

export function saveHomeLayout(layout: HomeLayoutType) {
  localStorage.setItem(HOME_LAYOUT_KEY, layout);
}

export function getHomeLayout(): HomeLayoutType {
  const layout = localStorage.getItem(HOME_LAYOUT_KEY);
  return layout === "list" || layout === "card" ? layout : "card";
}

/** The columns of the app list table that can be sorted, as the `key` of each column. */
export const HOME_LIST_SORT_COLUMNS = ["name", "type", "creator", "description", "lastModifyTime"] as const;
export type HomeListSortColumn = typeof HOME_LIST_SORT_COLUMNS[number];
/** antd's `SortOrder` values. */
export type HomeListSortOrder = "ascend" | "descend";

export interface HomeListSort {
  column: HomeListSortColumn;
  order: HomeListSortOrder;
}

const HOME_LIST_SORT_KEY = "lowcoder_home_list_sort";

/** Stores the sort of the app list; `null`, a cleared sort, removes it. */
export function saveHomeListSort(sort: HomeListSort | null): void {
  if (sort === null) {
    localStorage.removeItem(HOME_LIST_SORT_KEY);
  } else {
    localStorage.setItem(HOME_LIST_SORT_KEY, JSON.stringify(sort));
  }
}

/** The stored sort of the app list; `null` when none is stored or the stored value is not one. */
export function getHomeListSort(): HomeListSort | null {
  const stored = localStorage.getItem(HOME_LIST_SORT_KEY);
  if (stored === null) {
    return null;
  }
  let value: unknown;
  try {
    value = JSON.parse(stored);
  } catch (error) {
    if (!(error instanceof SyntaxError)) {
      throw error;
    }
    log.warn(`unreadable value of ${HOME_LIST_SORT_KEY}`, error);
    return null;
  }
  const { column, order } = (value ?? {}) as Partial<HomeListSort>;
  return HOME_LIST_SORT_COLUMNS.includes(column!) && (order === "ascend" || order === "descend")
    ? { column: column!, order }
    : null;
}

/**
 * UI preferences, not session data, which a sign-out keeps (#887). Add a key only if it holds nothing about the
 * signed-in user or workspace.
 */
export const PRESERVED_PREFERENCE_KEYS: readonly string[] = [HOME_LAYOUT_KEY, HOME_LIST_SORT_KEY, UI_LANGUAGE_KEY];

/** Runs a storage access that the browser may refuse (blocked or full storage), and logs a refusal. */
function ignoringStorageRefusal(description: string, access: () => void): void {
  try {
    access();
  } catch (error) {
    if (!(error instanceof DOMException)) {
      throw error;
    }
    log.warn(`${description} failed`, error);
  }
}

/**
 * Empties localStorage but keeps the values of the given keys. A refusal of the browser (a `DOMException`) loses at
 * most the value concerned and never stops the caller; other errors propagate.
 */
export function clearLocalStorageKeeping(keep: readonly string[]): void {
  const kept = new Map<string, string>();
  keep.forEach((key) =>
    ignoringStorageRefusal(`reading ${key}`, () => {
      const value = localStorage.getItem(key);
      if (value !== null) {
        kept.set(key, value);
      }
    })
  );
  ignoringStorageRefusal("clearing localStorage", () => localStorage.clear());
  kept.forEach((value, key) => ignoringStorageRefusal(`restoring ${key}`, () => localStorage.setItem(key, value)));
}

export function getLocalThemeId() {
  return localStorage.getItem("theme_id");
}

export function setLocalThemeId(themeId: string) {
  return localStorage.setItem("theme_id", themeId);
}

const AIQueryStorageKey = "lc_ai_selected_query";

export function getSelectedAIQueryName(): string {
  return localStorage.getItem(AIQueryStorageKey) ?? "";
}

export function saveSelectedAIQueryName(queryName: string) {
  if (queryName) {
    localStorage.setItem(AIQueryStorageKey, queryName);
  } else {
    localStorage.removeItem(AIQueryStorageKey);
  }
}

/**
 * The workspace of the last page a signed-in user had open, or the one whose sign-in page a 401 last led to. A 401 that
 * names no other workspace leads to its sign-in page (#1189). An explicit sign-out clears it with the rest of the
 * storage (it is not one of `PRESERVED_PREFERENCE_KEYS`). Not covered: another tab that is still open writes it again
 * when its next request is answered 401.
 */
export const LAST_WORKSPACE_STORAGE_KEY = "lowcoder_last_workspace_id";

/** Remembers the workspace; an empty id (a user without a workspace) changes nothing. */
export function saveLastWorkspaceId(orgId: string): void {
  if (orgId) {
    ignoringStorageRefusal(`saving ${LAST_WORKSPACE_STORAGE_KEY}`, () =>
      localStorage.setItem(LAST_WORKSPACE_STORAGE_KEY, orgId)
    );
  }
}

/** The remembered workspace; `undefined` when there is none or the browser refuses to read it. */
export function getLastWorkspaceId(): string | undefined {
  let orgId: string | undefined;
  ignoringStorageRefusal(`reading ${LAST_WORKSPACE_STORAGE_KEY}`, () => {
    orgId = localStorage.getItem(LAST_WORKSPACE_STORAGE_KEY) || undefined;
  });
  return orgId;
}

/** Forgets the remembered workspace; given an id, only when that one is remembered. */
export function forgetLastWorkspaceId(orgId?: string): void {
  if (orgId === undefined || orgId === getLastWorkspaceId()) {
    ignoringStorageRefusal(`removing ${LAST_WORKSPACE_STORAGE_KEY}`, () =>
      localStorage.removeItem(LAST_WORKSPACE_STORAGE_KEY)
    );
  }
}
