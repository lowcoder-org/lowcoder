import { act, render } from "@testing-library/react";
import { Modal } from "antd";
import { default as AntdApp } from "antd/es/app";
import { ReactElement } from "react";
import { ApplicationMeta, AppTypeEnum, FolderMeta } from "constants/applicationConstants";
import { defaultUser, User } from "constants/userConstants";
import GlobalInstances, { messageInstance } from "lowcoder-design/src/components/GlobalInstances";
import history from "util/history";
import { stubMatchMedia } from "test/browser.test.helpers";
import { AnyAction } from "redux";
import { createTestStore, PreloadedState, renderPage } from "test/pageHarness.test.helpers";
import { registerRestorer, restoreLocalStorageItem, restoreProperty } from "test/teardown.test.helpers";

// Local helpers of phase 21 (pages/ApplicationV2: home, marketplace, app list), kept out of the source tree (P0c §4). They add
// only what the shared helpers do not: fixtures of the home domain, a signed-in user, the global message API, `window.open`, the
// shared `history`, `window.location` and the cleanup of antd's static confirm dialogs. Every spy registers its restorer with
// the shared teardown.

/** Scoped timeout of the cold antd renders (table, modal, select) of this phase: a per-test value, never a file-wide one. */
export const HOME_TEST_TIMEOUT_MS = 90000;

/** `test` with the scoped timeout of the cold antd renders. */
export const homeTest = (name: string, fn: jest.ProvidesCallback) => test(name, fn, HOME_TEST_TIMEOUT_MS);

/** `it.failing` (a known defect, COV-DEF-nnn in the name) with the same scoped timeout. */
export const homeFailing = (name: string, fn: jest.ProvidesCallback) => it.failing(name, fn, HOME_TEST_TIMEOUT_MS);

export const ORG_ID = "org-1";
export const OTHER_ORG_ID = "org-2";
export const USER_ID = "user-1";
export const USER_NAME = "alice";
export const USER_EMAIL = "alice@example.com";
/** The antd `messageInstance` is only filled while a `GlobalInstances` is mounted. */
export const NO_TOAST = () => (() => undefined) as unknown as ReturnType<typeof messageInstance.success>;

/** A signed-in user of `ORG_ID`; `orgDev` and the org role make it an admin by default. `overrides` wins. */
export function homeUser(overrides: Partial<User> = {}): User {
  return {
    ...defaultUser,
    id: USER_ID,
    username: USER_NAME,
    isAnonymous: false,
    currentOrgId: ORG_ID,
    orgs: [{ id: ORG_ID, name: "Org One", createdBy: USER_ID, commonSettings: {} } as unknown as User["orgs"][number]],
    orgRoleMap: new Map([[ORG_ID, "admin"]]),
    orgDev: true,
    createdTimeMs: 1,
    ...overrides,
  };
}

/** The slice of the real state that holds `user`, a current user and the finished user fetch; `extra` is merged on top. */
export function homeState(user: User = homeUser(), extra: PreloadedState = {}): PreloadedState {
  const extraUi = (extra.ui ?? {}) as Record<string, unknown>;
  return {
    ...extra,
    ui: {
      ...extraUi,
      users: {
        user,
        currentUser: {
          id: user.id,
          name: user.username,
          email: USER_EMAIL,
          avatarUrl: "",
          groups: [],
          extra: {},
          uiLanguage: "en",
          ip: "",
        },
        loadingStates: { fetchingUser: false, fetchUserFinished: true, fetchCurrentUser: "finished" },
        ...((extraUi.users as object) ?? {}),
      },
    } as PreloadedState["ui"],
  };
}

/** An app as the server lists it; tests override what they care about. */
export function appMeta(overrides: Partial<ApplicationMeta> = {}): ApplicationMeta {
  return {
    name: "Invoices",
    applicationType: AppTypeEnum.Application,
    applicationId: "app-1",
    createBy: USER_NAME,
    createAt: 1_700_000_000_000,
    creatorEmail: USER_EMAIL,
    orgId: ORG_ID,
    role: "owner",
    extra: {} as ApplicationMeta["extra"],
    lastModifyTime: 1_700_000_000_000,
    lastViewTime: 1_700_000_000_000,
    folderId: "",
    folder: false,
    applicationStatus: "NORMAL",
    editingUserId: null,
    lastEditedAt: 1_700_000_000_000,
    ...overrides,
  };
}

/** A folder as the server lists it. */
export function folderMeta(overrides: Partial<FolderMeta> = {}): FolderMeta {
  return {
    folderId: "folder-1",
    orgId: ORG_ID,
    name: "Finance",
    createBy: USER_NAME,
    createAt: 1_700_000_000_000,
    manageable: true,
    lastViewTime: 1_700_000_000_000,
    folder: true,
    ...overrides,
  };
}

/**
 * Mounts the antd `App` whose `GlobalInstances` fills `messageInstance`, and replaces its `success` and `error` by recorders
 * (no toast is drawn). Without the mount `messageInstance` is undefined and a `catch` block would replace the original rejection
 * with a TypeError. The spies are restored after the test.
 */
export function mountMessages() {
  const mounted = render(
    <AntdApp>
      <GlobalInstances />
    </AntdApp>
  );
  const success = jest.spyOn(messageInstance, "success").mockImplementation(NO_TOAST);
  const error = jest.spyOn(messageInstance, "error").mockImplementation(NO_TOAST);
  registerRestorer(() => {
    success.mockRestore();
    error.mockRestore();
  });
  return { success, error, unmount: mounted.unmount };
}

/** `window.open` replaced by a recorder (jsdom does not implement it); restored after the test. */
export function spyWindowOpen() {
  const spy = jest.spyOn(window, "open").mockImplementation(() => null);
  registerRestorer(() => spy.mockRestore());
  return spy;
}

/** The shared `history` object's `push` and `replace` replaced by recorders, so that no navigation happens; restored after the test. */
export function spyHistory() {
  const push = jest.spyOn(history, "push").mockImplementation(() => undefined);
  const replace = jest.spyOn(history, "replace").mockImplementation(() => undefined);
  registerRestorer(() => {
    push.mockRestore();
    replace.mockRestore();
  });
  return { push, replace };
}

/** A console method replaced by a recorder (the code under test logs expected failures); restored after the test. */
export function silenceConsole(method: "error" | "log" | "warn") {
  const spy = jest.spyOn(console, method).mockImplementation(() => undefined);
  registerRestorer(() => spy.mockRestore());
  return spy;
}

/** `window.location` replaced by `fields` (jsdom's cannot be assigned); the original descriptor is put back after the test. */
export function stubLocation(fields: Partial<Location>) {
  restoreProperty(window, "location", Object.getOwnPropertyDescriptor(window, "location"));
  Object.defineProperty(window, "location", {
    configurable: true,
    writable: true,
    value: { ...window.location, ...fields },
  });
}

/**
 * Switches to jest's fake timers from here on and returns `advance(ms)`, which moves the clock inside `act`. For the tests that
 * must show that something does NOT happen after a delay (a list refresh 200 ms after an action) without sleeping. Real timers
 * are back after the test. Call it after the interactions that need real timers (user-event with antd) and use `fireEvent`
 * afterwards.
 */
export function useFakeClockFromNow() {
  jest.useFakeTimers();
  registerRestorer(() => jest.useRealTimers());
  return {
    advance: (ms: number) =>
      act(() => {
        jest.advanceTimersByTime(ms);
      }),
  };
}

/** `window.innerWidth` set to `width` (the mobile checks of the lists read it); put back after the test. */
export function stubInnerWidth(width: number) {
  restoreProperty(window, "innerWidth", Object.getOwnPropertyDescriptor(window, "innerWidth"));
  Object.defineProperty(window, "innerWidth", { configurable: true, writable: true, value: width });
}

/**
 * antd's static `Modal.confirm` dialogs live outside the React tree of the test and their close animation never ends in jsdom:
 * after each test they are destroyed and the containers they left in the body are removed (only those of confirm dialogs).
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

type RenderHomeOptions = {
  user?: User;
  state?: PreloadedState;
  route?: string;
  path?: string;
};

/**
 * Renders `ui` like the home pages see it: real reducers with `user` signed in, a router (with `path` when the page reads route
 * params), the media-query stub antd's grid and table need, and the global message API. No saga runs. The store's `dispatch`
 * records every action (the real reducers still handle them), so a test can assert what the page dispatches and drive the
 * callbacks of an action the saga would have answered.
 */
export function renderHome(ui: ReactElement, options: RenderHomeOptions = {}) {
  stubMatchMedia(false);
  // every mount of the list layout removes this key (the editor's collision status), whatever the test stored before
  restoreLocalStorageItem("disableCollision");
  destroyStaticModalsAfterTest();
  const messages = mountMessages();
  const { store } = createTestStore({ preloadedState: homeState(options.user ?? homeUser(), options.state) });
  const actions: AnyAction[] = [];
  const dispatch = store.dispatch;
  store.dispatch = ((action: AnyAction) => {
    actions.push(action);
    return dispatch(action);
  }) as typeof store.dispatch;
  const rendered = renderPage(ui, { store, route: options.route, path: options.path });
  return Object.assign(rendered, {
    messages,
    /** Every action dispatched since the render, in order. */
    actions: () => [...actions],
    /** The dispatched actions of one type. */
    actionsOfType: (type: string) => actions.filter((action) => action.type === type),
  });
}

export type RecordedUpload = { method: string; url: string; withCredentials: boolean; headers: Record<string, string>; body: unknown };

/**
 * `XMLHttpRequest` replaced by a recorder that answers every request with `status` once the event loop turns (antd's upload
 * sends its files with it; jsdom would try the network). Put back after the test.
 */
export function stubXhr(status: number, responseText = "{}") {
  const uploads: RecordedUpload[] = [];
  class FakeXhr {
    upload = {};
    status = 0;
    responseText = "";
    withCredentials = false;
    onload?: () => void;
    onerror?: (event: unknown) => void;
    private request: RecordedUpload = { method: "", url: "", withCredentials: false, headers: {}, body: undefined };
    open(method: string, url: string) {
      this.request = { ...this.request, method, url };
    }
    setRequestHeader(name: string, value: string) {
      this.request.headers[name] = value;
    }
    send(body: unknown) {
      uploads.push({ ...this.request, withCredentials: this.withCredentials, body });
      setTimeout(() => {
        this.status = status;
        this.responseText = responseText;
        this.onload?.();
      }, 0);
    }
    abort() {}
  }
  restoreProperty(window, "XMLHttpRequest", Object.getOwnPropertyDescriptor(window, "XMLHttpRequest"));
  Object.defineProperty(window, "XMLHttpRequest", { configurable: true, writable: true, value: FakeXhr });
  return { uploads: () => [...uploads] };
}
