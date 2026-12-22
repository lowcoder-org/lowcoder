import { default as AntdApp } from "antd/es/app";
import { Modal } from "antd";
import { configure, getConfig } from "@testing-library/react";
import { Component, ReactElement, ReactNode } from "react";
import { defaultUser, User } from "constants/userConstants";
import history from "util/history";
import GlobalInstances, { messageInstance } from "lowcoder-design/src/components/GlobalInstances";
import { stubMatchMedia } from "test/browser.test.helpers";
import { AnyAction } from "redux";
import { createTestStore, PreloadedState, renderPage } from "test/pageHarness.test.helpers";
import { registerRestorer } from "test/teardown.test.helpers";

// Local helpers of phase 16 (pages/setting: advanced, idSource, organization, permission, profile, subscriptions and the
// files of the setting root). Kept out of the source tree (P0c §4). They add only what the P0c page harness lacks: an antd
// `App` whose `GlobalInstances` fills the global message/modal API, a signed-in admin or member, and recorders for the
// browser boundaries these pages touch (`history.push`, `window.open`, `window.location`). Every spy registers its restorer
// with the shared teardown.

/** Scoped timeout of the cold antd renders (table, modal, form): the full suite runs under heavy load. */
export const SETTING_TIMEOUT_MS = 20000;

/**
 * `findBy*` and `waitFor` wait this long (Testing Library's default is 1 s): the first render of an antd table or modal after a
 * fetch takes longer than that when the whole suite runs on loaded workers. Set while a suite that imports this module runs
 * and put back after it; a test's own timeout still bounds it.
 */
export const SETTING_ASYNC_TIMEOUT_MS = 10000;
const previousAsyncUtilTimeout = getConfig().asyncUtilTimeout;
configure({ asyncUtilTimeout: SETTING_ASYNC_TIMEOUT_MS });
afterAll(() => {
  configure({ asyncUtilTimeout: previousAsyncUtilTimeout });
});

/** Scoped timeout of a multi-step flow (several cold selects and dialogs in one test), same reason. */
export const SETTING_FLOW_TIMEOUT_MS = 60000;

export const ORG_ID = "org-1";
export const OTHER_ORG_ID = "org-2";
export const ADMIN_ID = "user-admin";
export const MEMBER_ID = "user-member";
export const ADMIN_NAME = "Alice Admin";

type OrgRole = "admin" | "super_admin" | "member";

/** A signed-in user of `ORG_ID` with the given role there; `overrides` wins. */
export function makeUser(role: OrgRole = "admin", overrides: Partial<User> = {}): User {
  return {
    ...defaultUser,
    id: role === "member" ? MEMBER_ID : ADMIN_ID,
    username: role === "member" ? "Bob Member" : ADMIN_NAME,
    isAnonymous: false,
    currentOrgId: ORG_ID,
    orgs: [{ id: ORG_ID, name: "Org One", createdBy: ADMIN_ID, commonSettings: {} as any }],
    orgRoleMap: new Map([[ORG_ID, role]]),
    orgDev: role !== "member",
    ...overrides,
  };
}

/** The slice of the real state that holds `user` (and a current-user profile), the fetch marked finished. */
export function userSlice(user: User = makeUser(), extra: PreloadedState = {}): PreloadedState {
  return {
    ...extra,
    ui: {
      ...(extra.ui as object),
      users: {
        ...(extra.ui as any)?.users,
        user,
        currentUser: { id: user.id, name: user.username, email: "alice@example.com", avatarUrl: "", groups: [], extra: {}, uiLanguage: "en", ip: "" },
        loadingStates: { fetchingUser: false, fetchUserFinished: true, fetchCurrentUser: "finished" },
      },
    } as any,
  };
}

/**
 * `renderPage` inside an antd `App` whose `GlobalInstances` gives the page the global message and modal API, with the
 * media-query stub antd's grid needs. `messageInstance.success/error/warning/info` are spied (recorded, no toast).
 * The store's `dispatch` records every action (the real reducers still handle them; no saga runs), so a test asserts what
 * the page dispatches.
 */
export function renderSettingPage(
  ui: ReactElement,
  options: { preloadedState?: PreloadedState; route?: string; path?: string } = {}
) {
  stubMatchMedia(false);
  const { store } = createTestStore({ preloadedState: options.preloadedState });
  const dispatched: AnyAction[] = [];
  const dispatch = store.dispatch;
  store.dispatch = ((action: AnyAction) => {
    dispatched.push(action);
    return dispatch(action);
  }) as typeof store.dispatch;
  const rendered = renderPage(
    <AntdApp>
      <GlobalInstances />
      {ui}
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
    messages: spies,
    /** Every action dispatched since the render, in order. */
    actions: () => [...dispatched],
    /** The dispatched actions of one type. */
    actionsOfType: (type: string) => dispatched.filter((action) => action.type === type),
  });
}

/** The shared `history.push` replaced by a recorder (no navigation happens); restored after the test. */
export function spyHistoryPush() {
  const spy = jest.spyOn(history, "push").mockImplementation(() => undefined);
  registerRestorer(() => spy.mockRestore());
  return spy;
}

/** `window.open` replaced by a recorder (jsdom has none); restored after the test. */
export function spyWindowOpen() {
  const spy = jest.spyOn(window, "open").mockImplementation(() => null);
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

export const RENDER_CRASH_TEST_ID = "render-crash";

/**
 * A test-only error boundary: a render error then shows `RENDER_CRASH_TEST_ID` instead of unmounting the whole tree and
 * reaching the runner as an uncaught error, which `it.failing` cannot invert. It records the errors it caught.
 */
export class RenderCrashBoundary extends Component<{ children: ReactNode; caught?: Error[] }, { crashed: boolean }> {
  state = { crashed: false };
  static getDerivedStateFromError() {
    return { crashed: true };
  }
  componentDidCatch(error: Error) {
    this.props.caught?.push(error);
  }
  render() {
    return this.state.crashed ? <div data-testid={RENDER_CRASH_TEST_ID} /> : this.props.children;
  }
}

/**
 * `CustomModal.confirm` keeps its dialog open when `onConfirm` returns a rejected promise, and the footer chains
 * `.then(destroy).finally(...)` on it without a catch (lowcoder-design `CustomModal.tsx`, `ModalFooter`), so a refusal such as
 * "wrong name" is an unhandled promise rejection in the browser. The runner fails the running test on one, which a test of the
 * refusal cannot assert on. This gives every promise made by `.finally` a no-op catch for the rest of the test, so the refusal
 * can be driven; it hides that unhandled rejection (recorded as a defect without a Jest reproduction). Restored after the test.
 */
export function absorbFinallyRejections() {
  const original = Promise.prototype.finally;
  Promise.prototype.finally = function (this: Promise<unknown>, ...args: Parameters<typeof original>) {
    const chained = original.apply(this, args);
    chained.catch(() => undefined);
    return chained;
  } as typeof original;
  registerRestorer(() => {
    Promise.prototype.finally = original;
  });
}

type FakeXhrOutcome = "success" | "error";

/**
 * Replaces `XMLHttpRequest` (the transport of antd's upload, jsdom would try the real network) by a fake that finishes every
 * request with `outcome`, in a microtask. Returns the opened requests (method, url). Restored after the test.
 */
export function stubXhr(outcome: FakeXhrOutcome) {
  const requests: Array<{ method: string; url: string }> = [];
  class FakeXhr {
    status = 200;
    responseText = "{}";
    response = "{}";
    upload = {};
    onload: (() => void) | null = null;
    onerror: ((event: unknown) => void) | null = null;
    open(method: string, url: string) {
      requests.push({ method, url });
    }
    setRequestHeader() {}
    abort() {}
    send() {
      queueMicrotask(() => {
        if (outcome === "success") {
          this.onload?.();
        } else {
          this.onerror?.(new Error("network"));
        }
      });
    }
  }
  const original = Object.getOwnPropertyDescriptor(window, "XMLHttpRequest");
  Object.defineProperty(window, "XMLHttpRequest", { configurable: true, writable: true, value: FakeXhr });
  registerRestorer(() => {
    if (original) {
      Object.defineProperty(window, "XMLHttpRequest", original);
    }
  });
  return { requests: () => [...requests] };
}
