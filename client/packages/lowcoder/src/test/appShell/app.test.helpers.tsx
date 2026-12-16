import { act } from "@testing-library/react";
import { useLocation } from "react-router-dom";
import dayjs from "dayjs";
import log from "loglevel";
import type { Store } from "redux";
import type * as ReactDomClient from "react-dom/client";
import { ReduxActionTypes } from "constants/reduxActionConstants";
import { defaultCurrentUser, defaultUser, User } from "constants/userConstants";
import history from "util/history";
import { registerRestorer, restoreLocalStorageItem, restoreProperty } from "test/teardown.test.helpers";
import { removeAfterTest } from "test/appShell/appShell.test.helpers";

// Local helpers of phase 29 for `app.tsx`: the lazy pages are replaced by stubs that name themselves, the real reducers are
// driven by real actions, and the roots the app creates are unmounted after the test.

export const PAGE_TEST_ID = "page";
export const ORG_ID = "org-1";
export const USER_ID = "user-1";
export const HOME_APP_ID = "home-app";

/**
 * The module a `jest.mock` factory of a lazy page returns: a component that shows its own name and the router location it was
 * mounted at. The page itself belongs to another phase; what `app.tsx` decides is which page a URL gets.
 * Used as `jest.mock("pages/x", () => require("test/appShell/app.test.helpers").pageStub("x"))`.
 */
export function pageStub(name: string) {
  function Page() {
    const location = useLocation();
    return (
      <div data-testid={PAGE_TEST_ID} data-page={name}>
        {location.pathname}
      </div>
    );
  }
  return { __esModule: true, default: Page };
}

/** The page the app currently shows (its stub name and the router path it received), or undefined when none. */
export function shownPage(): { name: string; path: string } | undefined {
  const node = document.querySelector(`[data-testid="${PAGE_TEST_ID}"]`);
  return node ? { name: node.getAttribute("data-page")!, path: node.textContent! } : undefined;
}

type SignIn = {
  anonymous?: boolean;
  orgDev?: boolean;
  orgAdmin?: boolean;
  uiLanguage?: string;
  orgId?: string;
  homeSettings?: Record<string, unknown>;
  /** When false the user is fetched but the home data is not: the app keeps loading. */
  homeData?: boolean;
};

export const memberUser = (overrides: Partial<User> = {}): User => ({
  ...defaultUser,
  id: USER_ID,
  username: "alice",
  isAnonymous: false,
  currentOrgId: ORG_ID,
  orgRoleMap: new Map([[ORG_ID, "member"]]),
  ...overrides,
});

/** Finishes the user fetch with the real reducers, as the user saga does: the user, the current user, then the home data. */
export function signIn(store: Store, options: SignIn = {}) {
  const anonymous = options.anonymous ?? false;
  const orgId = options.orgId ?? ORG_ID;
  const user = anonymous
    ? { ...defaultUser, uiLanguage: options.uiLanguage ?? defaultUser.uiLanguage }
    : memberUser({
        currentOrgId: orgId,
        orgDev: options.orgDev ?? false,
        uiLanguage: options.uiLanguage ?? "en",
        orgRoleMap: new Map([[orgId, options.orgAdmin ? "admin" : "member"]]),
      });
  act(() => {
    store.dispatch({ type: ReduxActionTypes.FETCH_USER_DETAILS_SUCCESS, payload: user });
    store.dispatch({
      type: ReduxActionTypes.FETCH_CURRENT_USER_SUCCESS,
      payload: anonymous ? defaultCurrentUser : { ...defaultCurrentUser, id: USER_ID, name: "alice" },
    });
    if (!anonymous && options.homeData !== false) {
      store.dispatch({
        type: ReduxActionTypes.FETCH_HOME_DATA_SUCCESS,
        payload: { organization: { id: orgId, name: "Org", commonSettings: options.homeSettings ?? {} } },
      });
    }
  });
  return user;
}

/** `initApp()` sets the dayjs locale and the log level (which loglevel also stores): all three are put back after the test. */
export function restoreAppInitState() {
  const dayjsLocale = dayjs.locale();
  const logLevel = log.getLevel();
  restoreLocalStorageItem("loglevel");
  registerRestorer(() => {
    dayjs.locale(dayjsLocale);
    log.setLevel(logLevel, false);
  });
}

/** Puts `<div id="root">` into the page for `bootstrap()`, and unmounts every root the app creates after the test. */
export function prepareRootElement() {
  const container = document.createElement("div");
  container.id = "root";
  document.body.appendChild(container);
  restoreAppInitState();
  // the roots are unmounted (registered below) before the element goes
  removeAfterTest(container);
  // the module's own exports object: a namespace import is a copy that a spy would not reach
  const client = require("react-dom/client") as typeof ReactDomClient;
  const created: ReactDomClient.Root[] = [];
  const createRoot = client.createRoot;
  const spy = jest.spyOn(client, "createRoot");
  spy.mockImplementation(((node: Element | DocumentFragment, options?: ReactDomClient.RootOptions) => {
    const root = createRoot(node, options);
    created.push(root);
    return root;
  }) as typeof ReactDomClient.createRoot);
  registerRestorer(() => {
    act(() => created.forEach((root) => root.unmount()));
    spy.mockRestore();
  });
  return container;
}

/** Moves the shared router history to `path` and puts it back to the root after the test. */
export function navigateTo(path: string) {
  registerRestorer(() => history.replace("/"));
  act(() => history.replace(path));
}

/** Replaces a global that is a plain value (the build-time `REACT_APP_*` ones) and puts it back after the test. */
export function setBuildGlobal(name: string, value: unknown) {
  const original = Object.getOwnPropertyDescriptor(globalThis, name);
  Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  restoreProperty(globalThis, name, original);
}
