import { default as AntdApp } from "antd/es/app";
import { Modal } from "antd";
import { configure, getConfig } from "@testing-library/react";
import { ReactElement, Suspense } from "react";
import { Saga } from "redux-saga";
import { AnyAction } from "redux";
import { ThemeDetail, ThemeType } from "api/commonSettingApi";
import { defaultUser, User } from "constants/userConstants";
import history from "util/history";
import GlobalInstances, { messageInstance } from "lowcoder-design/src/components/GlobalInstances";
import { stubMatchMedia } from "test/browser.test.helpers";
import { createTestStore, PreloadedState, renderPage } from "test/pageHarness.test.helpers";
import { stubApi } from "test/httpBoundary.test.helpers";
import { registerRestorer } from "test/teardown.test.helpers";

// Local helpers of phase 26 (pages/setting/theme and pages/setting/branding). Kept out of the source tree (P0c §4). They add
// what the P0c page harness lacks for these pages: an antd `App` whose `GlobalInstances` fills the global message API, spies on
// that API, a recorder of every dispatched action, and an opt-in saga so that a page that only dispatches is observed through
// the HTTP boundary.

/** Scoped timeout of the cold antd renders (table, modal, form): the full suite runs under heavy load. */
export const SETTING_TIMEOUT_MS = 20000;
/** Scoped timeout of a multi-step flow (several cold selects and dialogs in one test), same reason. */
export const SETTING_FLOW_TIMEOUT_MS = 60000;
/**
 * `findBy*` and `waitFor` wait this long while a test that rendered through `renderThemePage` runs (Testing Library's default
 * is 1 s): the first render of an antd table or modal after a fetch takes longer than that on loaded workers. It is set and
 * put back per test, never for the file.
 */
export const SETTING_ASYNC_TIMEOUT_MS = 10000;

export const ORG_ID = "org-1";
export const ADMIN_ID = "user-admin";
export const MEMBER_ID = "user-member";

type OrgRole = "admin" | "super_admin" | "member";

/** A signed-in user of `ORG_ID` with the given role there; `overrides` wins. */
export function makeUser(role: OrgRole = "admin", overrides: Partial<User> = {}): User {
  return {
    ...defaultUser,
    id: role === "member" ? MEMBER_ID : ADMIN_ID,
    username: role === "member" ? "Bob Member" : "Alice Admin",
    isAnonymous: false,
    currentOrgId: ORG_ID,
    orgs: [{ id: ORG_ID, name: "Org One", createdBy: ADMIN_ID, commonSettings: {} as any }],
    orgRoleMap: new Map([[ORG_ID, role]]),
    orgDev: role !== "member",
    ...overrides,
  };
}

/** The slice of the real state that holds `user` (and a current-user profile), the fetch marked finished. */
export function userSlice(user: User = makeUser()): PreloadedState {
  return {
    ui: {
      users: {
        user,
        currentUser: { id: user.id, name: user.username, email: "alice@example.com", avatarUrl: "", groups: [], extra: {}, uiLanguage: "en", ip: "" },
        loadingStates: { fetchingUser: false, fetchUserFinished: true, fetchCurrentUser: "finished" },
      },
    },
  } as unknown as PreloadedState;
}

/** The shared `history.push` replaced by a recorder (no navigation happens); restored after the test. */
export function spyHistoryPush() {
  const spy = jest.spyOn(history, "push").mockImplementation(() => undefined);
  registerRestorer(() => spy.mockRestore());
  return spy;
}

/** A console method replaced by a recorder (the code under test logs expected failures); restored after the test. */
export function silenceConsole(method: "error" | "log" | "warn") {
  const spy = jest.spyOn(console, method).mockImplementation(() => undefined);
  registerRestorer(() => spy.mockRestore());
  return spy;
}

/**
 * antd's static confirm dialogs (`CustomModal.confirm` goes through the global modal instance) live outside the React tree
 * of the test, and their close animation never ends in jsdom: after each test they are destroyed and their containers
 * removed (only those of confirm dialogs, never the rest of the body).
 */
export function destroyStaticModalsAfterTest() {
  registerRestorer(() => {
    Modal.destroyAll();
    document.querySelectorAll(".ant-modal-confirm").forEach((dialog) => {
      let container: HTMLElement | null = dialog.closest(".ant-modal-root");
      while (container?.parentElement && container.parentElement !== document.body) {
        container = container.parentElement;
      }
      container?.remove();
    });
  });
}

export const COMMON_SETTINGS_URL = `/organizations/${ORG_ID}/common-settings`;
export const OK_BOOLEAN_RESPONSE = { success: true, code: 1, message: "", data: true };

/** A complete theme detail; `overrides` wins. */
export function makeThemeDetail(overrides: Partial<ThemeDetail> = {}): ThemeDetail {
  return {
    primary: "#3377FF",
    textDark: "#222222",
    textLight: "#FFFFFF",
    canvas: "#F5F5F6",
    primarySurface: "#FFFFFF",
    radius: "4px",
    ...overrides,
  };
}

export function makeTheme(id: string, name: string, overrides: Partial<ThemeDetail> = {}): ThemeType {
  return { id, name, updateTime: 1700000000000, theme: makeThemeDetail(overrides) };
}

/** The slice of the real state holding the organization's common settings (what the pages read with `mapStateToProps`). */
export function settingsSlice(themeList: ThemeType[] | undefined, defaultTheme?: string | null): PreloadedState {
  return { ui: { commonSettings: { settings: { themeList, defaultTheme } } } } as PreloadedState;
}

export function mergeSlices(...slices: PreloadedState[]): PreloadedState {
  return slices.reduce<any>(
    (merged, slice) => ({
      ...merged,
      ...slice,
      ui: {
        ...merged.ui,
        ...(slice as any).ui,
        users: { ...merged.ui?.users, ...(slice as any).ui?.users },
        commonSettings: { ...merged.ui?.commonSettings, ...(slice as any).ui?.commonSettings },
        enterprise: { ...merged.ui?.enterprise, ...(slice as any).ui?.enterprise },
      },
    }),
    {}
  );
}

/**
 * `renderPage` inside an antd `App` whose `GlobalInstances` gives the page the global message API (media-query stub for antd's
 * grid). `messageInstance.success/error/warning/info` are spied (recorded, no toast). The store's `dispatch` records every
 * action; the real reducers handle them, and `sagas` (opt-in) run against the store.
 */
export function renderThemePage(
  ui: ReactElement,
  options: { preloadedState?: PreloadedState; route?: string; path?: string; sagas?: Saga[] } = {}
) {
  stubMatchMedia(false);
  const previousAsyncTimeout = getConfig().asyncUtilTimeout;
  configure({ asyncUtilTimeout: SETTING_ASYNC_TIMEOUT_MS });
  registerRestorer(() => configure({ asyncUtilTimeout: previousAsyncTimeout }));
  const { store } = createTestStore({ preloadedState: options.preloadedState, sagas: options.sagas });
  const dispatched: AnyAction[] = [];
  const dispatch = store.dispatch;
  store.dispatch = ((action: AnyAction) => {
    dispatched.push(action);
    return dispatch(action);
  }) as typeof store.dispatch;
  const rendered = renderPage(
    <AntdApp>
      <GlobalInstances />
      {/* the detail page lazy-loads its chart editor; the application has a Suspense boundary above its pages */}
      <Suspense fallback={null}>{ui}</Suspense>
    </AntdApp>,
    { route: options.route, path: options.path, store }
  );
  const noToast = () => (() => undefined) as unknown as ReturnType<typeof messageInstance.success>;
  const spies = {
    success: jest.spyOn(messageInstance, "success").mockImplementation(noToast),
    error: jest.spyOn(messageInstance, "error").mockImplementation(noToast),
    warning: jest.spyOn(messageInstance, "warning").mockImplementation(noToast),
    info: jest.spyOn(messageInstance, "info").mockImplementation(noToast),
  };
  registerRestorer(() => Object.values(spies).forEach((spy) => spy.mockRestore()));
  return Object.assign(rendered, {
    store,
    messages: spies,
    /** Every action dispatched since the render, in order. */
    actionsOfType: (type: string) => dispatched.filter((action) => action.type === type),
  });
}

/**
 * A fake organization settings endpoint behind `stubApi`: GET answers the current settings, PUT `{key, value}` stores the value
 * and answers success (a PUT in `refuse` answers an unsuccessful body instead and stores nothing). The stub is the P0c one, so
 * a call to any other URL fails the test.
 */
export function stubCommonSettingsServer(initial: { themeList?: ThemeType[]; defaultTheme?: string | null }, refuse: string[] = []) {
  const settings: { themeList?: ThemeType[]; defaultTheme?: string | null } = { ...initial };
  const api = stubApi({
    get: { [COMMON_SETTINGS_URL]: () => ({ success: true, code: 1, message: "", data: { ...settings } }) },
    put: {
      [COMMON_SETTINGS_URL]: (request) => {
        const { key, value } = request.body as { key: "themeList" | "defaultTheme"; value: any };
        if (refuse.includes(key)) {
          return { success: false, code: 5, message: `refused ${key}`, data: false };
        }
        (settings as Record<string, unknown>)[key] = value;
        return OK_BOOLEAN_RESPONSE;
      },
    },
  });
  return { settings, api, puts: () => api.callsTo("put", COMMON_SETTINGS_URL).map((call) => call.body as { key: string; value: any }) };
}
