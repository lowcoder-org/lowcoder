import { render } from "@testing-library/react";
import { default as AntdApp } from "antd/es/app";
import { Component, ReactElement, ReactNode } from "react";
import { Redirect, Route, Switch } from "react-router-dom";
import { AnyAction } from "redux";
import { Saga } from "redux-saga";
import { AuthInviteInfo } from "constants/authConstants";
import { SystemConfig } from "constants/configConstants";
import { defaultUser, User } from "constants/userConstants";
import GlobalInstances, { messageInstance } from "lowcoder-design/src/components/GlobalInstances";
import { AuthContext } from "pages/userAuth/authUtils";
import history from "util/history";
import { stubMatchMedia } from "test/browser.test.helpers";
import { createTestStore, PreloadedState, renderPage } from "test/pageHarness.test.helpers";
import { registerRestorer, restoreProperty } from "test/teardown.test.helpers";

// Local helpers of phase 22 (pages/userAuth and pages/datasource), kept out of the source tree (P0c §4). They add what the shared
// helpers do not: fixtures of the sign-in and data source domain, the global message API, the shared `history`, `window.location`
// and `window.open`, the session storage the sign-in flow keeps its parameters in, and a page renderer that supplies the
// `AuthContext` the sign-in pages read. Every spy registers its restorer with the shared teardown.

/** Scoped timeout of the cold antd renders (form, table, modal) of this phase: a per-test value, never a file-wide one. */
export const AUTH_TEST_TIMEOUT_MS = 20000;

/** `test` with the scoped timeout of the cold antd renders. */
export const authTest = (name: string, fn: jest.ProvidesCallback) => test(name, fn, AUTH_TEST_TIMEOUT_MS);

/** `it.failing` (a known defect, COV-DEF-nnn in the name) with the same scoped timeout. */
export const authFailing = (name: string, fn: jest.ProvidesCallback) => it.failing(name, fn, AUTH_TEST_TIMEOUT_MS);

export const ORG_ID = "org-1";
export const OTHER_ORG_ID = "org-2";
export const USER_EMAIL = "alice@example.com";
export const USER_PASSWORD = "secret123";
export const FORM_AUTH_ID = "form-auth-1";
/** The texts of the design-package password input (its own i18n bundle, `lowcoder-design/src/i18n/design/locales/en.ts:56-59`). */
export const PASSWORD_PLACEHOLDER = "Please enter your password";
export const CONFIRM_PASSWORD_PLACEHOLDER = "Please enter your password again";

/** A message function that draws no toast: the recorders replace `success` and `error` with it. */
const noToast = (() => undefined) as unknown as typeof messageInstance.success;

/**
 * Mounts the antd `App` whose `GlobalInstances` fills `messageInstance`, and replaces its `success` and `error` by recorders (no
 * toast is drawn). Without the mount `messageInstance` is undefined. The spies are restored after the test.
 */
export function mountMessages() {
  const mounted = render(
    <AntdApp>
      <GlobalInstances />
    </AntdApp>
  );
  const success = jest.spyOn(messageInstance, "success").mockImplementation(noToast);
  const error = jest.spyOn(messageInstance, "error").mockImplementation(noToast);
  registerRestorer(() => {
    success.mockRestore();
    error.mockRestore();
  });
  return { success, error, unmount: mounted.unmount };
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

/** `window.open` replaced by a recorder (jsdom does not implement it); restored after the test. */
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
 * `window.location` replaced by an object holding `fields` over the real values (jsdom's cannot be assigned); the original
 * descriptor is put back after the test. `href` and `replace` of the stub only record, so no navigation happens.
 */
export function stubLocation(fields: Partial<Location> = {}) {
  const hrefs: string[] = [];
  const replaced: string[] = [];
  restoreProperty(window, "location", Object.getOwnPropertyDescriptor(window, "location"));
  const stub = {
    origin: window.location.origin,
    protocol: window.location.protocol,
    host: window.location.host,
    pathname: window.location.pathname,
    search: window.location.search,
    ...fields,
    replace: (url: string) => replaced.push(String(url)),
  } as Record<string, unknown>;
  Object.defineProperty(stub, "href", {
    configurable: true,
    get: () => hrefs[hrefs.length - 1] ?? "",
    set: (value: string) => hrefs.push(String(value)),
  });
  Object.defineProperty(window, "location", { configurable: true, writable: true, value: stub });
  return { assigned: () => [...hrefs], replaced: () => [...replaced] };
}

/** Session storage is the sign-in flow's scratch space; it is emptied after the test (and before, in case an earlier one left it). */
export function cleanSessionStorage() {
  sessionStorage.clear();
  registerRestorer(() => sessionStorage.clear());
}

/** A sign-in configuration; `overrides` wins. Form login is on and there is no third party provider by default. */
export function makeSystemConfig(overrides: Partial<SystemConfig> = {}): SystemConfig {
  return {
    form: { enableRegister: true, enableLogin: true, id: FORM_AUTH_ID, type: "EMAIL" },
    authConfigs: [],
    selfDomain: false,
    cloudHosting: false,
    workspaceMode: "SAAS",
    featureFlag: { enableCustomBranding: false, enableEnterpriseLogin: false, enableAuditLog: false },
    ...overrides,
  } as SystemConfig;
}

/** A third party provider as the sign-in config lists it (`transToSystemConfig` output). */
export function makeProvider(overrides: Record<string, unknown> = {}) {
  return {
    logo: "github.svg",
    icon: "",
    name: "GitHub",
    url: "https://github.example/authorize?state=$STATE&redirect=$REDIRECT_URL&client=$CLIENT_ID",
    sourceType: "GITHUB",
    authType: "OAUTH2",
    clientId: "client-1",
    id: "cfg-github",
    ...overrides,
  } as SystemConfig["authConfigs"][number];
}

/** A signed-in user; the default `defaultUser` is the anonymous one. */
export function signedInUser(overrides: Partial<User> = {}): User {
  return { ...defaultUser, id: "user-1", username: "alice", isAnonymous: false, currentOrgId: ORG_ID, ...overrides };
}

type RenderAuthOptions = {
  systemConfig?: SystemConfig;
  fetchingConfig?: boolean;
  inviteInfo?: AuthInviteInfo;
  thirdPartyAuthError?: boolean;
  serverSettings?: Record<string, string>;
  user?: User;
  state?: PreloadedState;
  route?: string;
  path?: string;
  /** Sagas to run against the store (opt-in): a page that only dispatches and leaves the work to a saga needs them. */
  sagas?: Saga[];
  /** Render the page without the `AuthContext` provider (the page under test renders its own, as `UserAuth` does). */
  withoutContext?: boolean;
};

/**
 * Renders `ui` like the sign-in pages see it: real reducers holding the sign-in configuration, the server settings and an
 * (anonymous by default) user, a router, the media query stub antd needs and the global message API. The `AuthContext` is supplied
 * unless `withoutContext`; its `fetchUserAfterAuthSuccess` is a recorder. No saga runs: the store's `dispatch` records every action.
 */
export function renderAuth(ui: ReactElement, options: RenderAuthOptions = {}) {
  stubMatchMedia(false);
  registerRestorer(() => sessionStorage.clear());
  const messages = mountMessages();
  const fetchUserAfterAuthSuccess = jest.fn();
  const preloaded: PreloadedState = {
    ...(options.state ?? {}),
    ui: {
      ...((options.state?.ui as object) ?? {}),
      config: { fetchingConfig: options.fetchingConfig ?? false, systemConfig: options.systemConfig },
      application: { ...(((options.state?.ui as any)?.application as object) ?? {}), serverSettings: options.serverSettings ?? {} },
      users: { ...(((options.state?.ui as any)?.users as object) ?? {}), user: options.user ?? defaultUser },
    } as PreloadedState["ui"],
  };
  const { store } = createTestStore({ preloadedState: preloaded, sagas: options.sagas });
  const actions: AnyAction[] = [];
  const dispatch = store.dispatch;
  store.dispatch = ((action: AnyAction) => {
    actions.push(action);
    return dispatch(action);
  }) as typeof store.dispatch;
  const wrapped = options.withoutContext ? (
    ui
  ) : (
    <AuthContext.Provider
      value={{
        systemConfig: options.systemConfig,
        inviteInfo: options.inviteInfo,
        thirdPartyAuthError: options.thirdPartyAuthError,
        fetchUserAfterAuthSuccess,
      }}
    >
      {ui}
    </AuthContext.Provider>
  );
  const rendered = renderPage(wrapped, { store, route: options.route, path: options.path });
  return Object.assign(rendered, {
    messages,
    fetchUserAfterAuthSuccess,
    /** Every action dispatched since the render, in order. */
    actions: () => [...actions],
    actionsOfType: (type: string) => actions.filter((action) => action.type === type),
  });
}

/**
 * `ui` shown at `/page` with `state` as its navigation state: `renderPage` only takes a route string, so the page is reached
 * through a redirect that carries the state (what the "Sign Up" and "Sign In" links of the sign-in pages do). Render with
 * `route: "/start"` and `withoutContext` off.
 */
export function withLocationState(ui: ReactElement, state: Record<string, unknown>) {
  return (
    <Switch>
      <Route exact path="/start">
        <Redirect to={{ pathname: "/page", state }} />
      </Route>
      <Route path="/page">{ui}</Route>
    </Switch>
  );
}

export const BOUNDARY_CAUGHT_TEXT = "the page crashed";

/**
 * An error boundary for tests of defects that crash a page: the crash becomes a visible fallback the test can assert on, instead
 * of an exception thrown outside the test. It reports nothing else.
 */
export class CrashBoundary extends Component<{ children: ReactNode }, { crashed: boolean }> {
  state = { crashed: false };
  static getDerivedStateFromError() {
    return { crashed: true };
  }
  render() {
    return this.state.crashed ? <div>{BOUNDARY_CAUGHT_TEXT}</div> : this.props.children;
  }
}

// ---- data sources ---------------------------------------------------------------------------------------------------------

export const DATASOURCE_ORG_ID = "org-1";

/** A data source type as `/organizations/:id/datasourceTypes` lists it; `overrides` wins. */
export function makeTypeInfo(overrides: Record<string, unknown> = {}) {
  return { id: "mysql", name: "MySQL", version: "1", hasStructureInfo: true, ...overrides } as any;
}

/** The built-in types the data source pages draw, plus one plugin type of the AI category. */
export const DATASOURCE_TYPES = [
  makeTypeInfo({ id: "mysql", name: "MySQL" }),
  makeTypeInfo({ id: "postgres", name: "PostgreSQL" }),
  makeTypeInfo({ id: "mongodb", name: "MongoDB" }),
  makeTypeInfo({ id: "snowflake", name: "Snowflake" }),
  makeTypeInfo({ id: "restApi", name: "REST API" }),
  makeTypeInfo({ id: "smtp", name: "SMTP" }),
  makeTypeInfo({ id: "googleSheets", name: "Google Sheets" }),
  makeTypeInfo({
    id: "openai",
    name: "OpenAI",
    definition: {
      id: "openai",
      icon: "openai.svg",
      category: "AI",
      dataSourceConfig: { type: "dataSource", params: [] },
      queryConfig: { type: "query", label: "q", actions: [] },
    },
  }),
];

/** A data source as the server lists it; `overrides` wins over the defaults of a MySQL source. */
export function makeDatasource(overrides: Record<string, unknown> = {}) {
  return {
    id: "ds-1",
    name: "Orders DB",
    type: "mysql",
    organizationId: DATASOURCE_ORG_ID,
    creationSource: 1,
    createTime: 1_700_000_000_000,
    datasourceStatus: "NORMAL",
    datasourceConfig: { host: "db.example.com", port: 3306, database: "orders", username: "app", usingSsl: false },
    ...overrides,
  } as any;
}

/** One row of the data source list (`DatasourceInfo`). */
export function makeDatasourceInfo(datasource: Record<string, unknown> = {}, extra: { edit?: boolean; creatorName?: string } = {}) {
  return { datasource: makeDatasource(datasource), edit: extra.edit ?? true, creatorName: "creatorName" in extra ? extra.creatorName : "alice" };
}

/** The slice of the real state that holds the data source types and a signed-in user of the data source organization. */
export function datasourceState(types: unknown[] = DATASOURCE_TYPES, extra: PreloadedState = {}): PreloadedState {
  const extraEntities = ((extra as { entities?: object }).entities ?? {}) as object;
  return {
    ...extra,
    entities: { ...extraEntities, plugins: { data: types, isDataSourceTypesFetched: true } },
  } as PreloadedState;
}

/** `renderAuth` for the data source pages: a signed-in user of `DATASOURCE_ORG_ID` and the data source types in the store. */
export function renderDatasourcePage(ui: ReactElement, options: RenderAuthOptions & { types?: unknown[]; sagas?: Saga[] } = {}) {
  const { types, ...rest } = options;
  return renderAuth(ui, {
    withoutContext: true,
    user: signedInUser({ currentOrgId: DATASOURCE_ORG_ID }),
    ...rest,
    state: datasourceState(types ?? DATASOURCE_TYPES, rest.state ?? {}),
  });
}

/** A global that the build defines (`REACT_APP_*`) set to `value` for one test; the original descriptor is put back after it. */
export function stubBuildVariable(name: string, value: string) {
  restoreProperty(globalThis, name, Object.getOwnPropertyDescriptor(globalThis, name));
  Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
}

/** The input of a field in a data source form (antd uses the field name as the element id when the form has no name). */
export const fieldInput = (name: string) => document.getElementById(name) as HTMLInputElement;
