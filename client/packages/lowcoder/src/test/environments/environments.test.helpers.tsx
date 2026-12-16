import { render } from "@testing-library/react";
import { default as AntdApp } from "antd/es/app";
import { Modal } from "antd";
import axios, { AxiosResponse, InternalAxiosRequestConfig } from "axios";
import { ReactElement } from "react";
import GlobalInstances, { messageInstance } from "lowcoder-design/src/components/GlobalInstances";
import history from "@lowcoder-ee/util/history";
import { stubMatchMedia } from "test/browser.test.helpers";
import { PreloadedState, renderPage } from "test/pageHarness.test.helpers";
import { registerRestorer } from "test/teardown.test.helpers";
import { DeployModalProvider } from "pages/setting/environments/context/DeployModalContext";
import { Environment } from "pages/setting/environments/types/environment.types";
import { Workspace } from "pages/setting/environments/types/workspace.types";
import { App } from "pages/setting/environments/types/app.types";
import { DataSource } from "pages/setting/environments/types/datasource.types";
import { Query } from "pages/setting/environments/types/query.types";
import { UserGroup } from "pages/setting/environments/types/userGroup.types";

// Local helpers of phase 9 (pages/setting/environments), kept out of the source tree (P0c §4). They cover what the shared
// helpers do not: the global message API, `window.open`, the shared `history`, antd's static confirm modals and fixtures of
// the environment domain. Every spy registers its restorer with the shared teardown.

/**
 * Scoped timeout of the cold antd renders of this phase: the whole suite runs under heavy load and antd's first render
 * of a table or modal takes seconds there (a per-test value, never a file-wide one).
 */
export const COMPONENT_TEST_TIMEOUT_MS = 20000;

/** `test` with the scoped timeout of the cold antd renders. */
export const componentTest = (name: string, fn: jest.ProvidesCallback) => test(name, fn, COMPONENT_TEST_TIMEOUT_MS);

/** `it.failing` (a known defect, COV-DEF-nnn in the name) with the same scoped timeout. */
export const componentFailing = (name: string, fn: jest.ProvidesCallback) => it.failing(name, fn, COMPONENT_TEST_TIMEOUT_MS);

export const ENVIRONMENT_ID = "env-1";
export const ENVIRONMENT_API_URL = "https://api.env-1.example.com";
export const ENVIRONMENT_API_KEY = "key-env-1";
export const TARGET_ENVIRONMENT_ID = "env-2";
export const WORKSPACE_ID = "ws-1";
export const WORKSPACE_GID = "ws-gid-1";

/** An environment that is fully configured and licensed; tests override what they care about. */
export function makeEnvironment(overrides: Partial<Environment> = {}): Environment {
  return {
    environmentId: ENVIRONMENT_ID,
    environmentName: "Staging",
    environmentDescription: "staging environment",
    environmentIcon: "",
    environmentType: "TEST",
    environmentApiServiceUrl: ENVIRONMENT_API_URL,
    environmentNodeServiceUrl: "https://node.env-1.example.com",
    environmentFrontendUrl: "https://app.env-1.example.com",
    environmentApikey: ENVIRONMENT_API_KEY,
    isMaster: false,
    createdAt: "2024-03-05T10:00:00.000Z",
    updatedAt: "2024-03-06T10:00:00.000Z",
    isLicensed: true,
    licenseStatus: "licensed",
    ...overrides,
  };
}

export function makeWorkspace(overrides: Partial<Workspace> = {}): Workspace {
  return {
    id: WORKSPACE_ID,
    name: "Sales",
    role: "admin",
    creationDate: 1700000000000,
    status: "ACTIVE",
    gid: WORKSPACE_GID,
    managed: false,
    ...overrides,
  };
}

export function makeApp(overrides: Partial<App> = {}): App {
  return {
    orgId: WORKSPACE_ID,
    applicationId: "app-1",
    applicationGid: "app-gid-1",
    name: "Invoices",
    createAt: 1,
    createBy: "u",
    role: "owner",
    applicationType: 1,
    applicationStatus: "NORMAL",
    folderId: null,
    lastViewTime: 1,
    lastModifyTime: 1,
    lastEditedAt: 1,
    publicToAll: false,
    publicToMarketplace: false,
    agencyProfile: false,
    editingUserId: null,
    title: "Invoices",
    description: "",
    category: "",
    icon: "",
    published: false,
    folder: false,
    id: "app-1",
    ...overrides,
  };
}

export function makeDataSource(overrides: Partial<DataSource> = {}): DataSource {
  return {
    id: "ds-1",
    createdBy: "u",
    gid: "ds-gid-1",
    name: "Orders DB",
    type: "postgres",
    organizationId: WORKSPACE_ID,
    creationSource: 1,
    datasourceStatus: "NORMAL",
    pluginDefinition: null,
    createTime: 1,
    datasourceConfig: {
      usingUri: false,
      srvMode: false,
      ssl: false,
      endpoints: [],
      host: null,
      port: 5432,
      database: null,
      username: "u",
      authMechanism: null,
    },
    ...overrides,
  };
}

export function makeQuery(overrides: Partial<Query> = {}): Query {
  return {
    id: "q-1",
    gid: "q-gid-1",
    organizationId: WORKSPACE_ID,
    name: "List orders",
    libraryQueryDSL: {} as Query["libraryQueryDSL"],
    createTime: 1,
    creatorName: "Ada",
    ...overrides,
  };
}

export function makeUserGroup(overrides: Partial<UserGroup> = {}): UserGroup {
  return {
    groupId: "g-1",
    groupGid: "g-gid-1",
    groupName: "Editors",
    allUsersGroup: false,
    visitorRole: "editor",
    createTime: 1700000000000,
    dynamicRule: null,
    stats: { users: [], adminUserCount: 1, userCount: 4 },
    syncDelete: false,
    devGroup: false,
    syncGroup: false,
    ...overrides,
  };
}

/**
 * Mounts what gives the app its global `message` API (`GlobalInstances` inside an antd `App`) and spies on `success` and
 * `error` (recording the call, no toast is drawn). Without the mount `messageInstance` is undefined and a service's `catch`
 * block would replace the original rejection with a TypeError. The spies are restored after the test.
 *
 * Limit: when the mounted tree is unmounted `GlobalInstances` keeps the last `messageInstance` in its module-level export (its
 * own behaviour, the export cannot be reset from outside). A test that forgets to call this helper therefore sees the
 * previous test's instance instead of `undefined`; every test that asserts on messages calls it itself, so none depends on that.
 */
export function mountMessages() {
  const mounted = render(
    <AntdApp>
      <GlobalInstances />
    </AntdApp>
  );
  const noToast = () => (() => undefined) as unknown as ReturnType<typeof messageInstance.success>;
  const success = jest.spyOn(messageInstance, "success").mockImplementation(noToast);
  const error = jest.spyOn(messageInstance, "error").mockImplementation(noToast);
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

/** The shared `history` object's `push` replaced by a recorder, so that no navigation happens; restored after the test. */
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
 * antd's static `Modal.confirm` dialogs live outside the React tree of the test and their close animation never ends in
 * jsdom: after each test they are destroyed and the containers they left in the body are removed (only those of confirm
 * dialogs, never the rest of the body).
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

type RenderEnvironmentsPageOptions = {
  environments?: Environment[];
  environmentsLoading?: boolean;
  environmentsError?: string | null;
  route?: string;
  path?: string;
  preloadedState?: PreloadedState;
};

/**
 * Renders `ui` like the settings pages see it: real reducers with `ui.enterprise` seeded, a router (with `path` when the
 * page reads route params), the media-query stub antd's grid needs, and the global message API. No saga runs.
 */
export function renderEnvironmentsPage(ui: ReactElement, options: RenderEnvironmentsPageOptions = {}) {
  stubMatchMedia(false);
  const messages = mountMessages();
  const enterprise = {
    environments: options.environments ?? [],
    environmentsLoading: options.environmentsLoading ?? false,
    environmentsError: options.environmentsError ?? null,
  };
  const rendered = renderPage(ui, {
    preloadedState: { ui: { enterprise }, ...options.preloadedState } as PreloadedState,
    route: options.route,
    path: options.path,
  });
  return Object.assign(rendered, { messages });
}

/**
 * Makes every response of the default axios instance carry `status` instead of the 200 that `stubAxios` always answers with
 * (the services compare `response.status === 200`). Call it BEFORE `stubAxios(...)`: request interceptors run in reverse order
 * of registration, so this one then runs last and wraps the stub's adapter. Removed after the test.
 */
export function stubResponseStatus(status: number) {
  const id = axios.interceptors.request.use((config: InternalAxiosRequestConfig) => {
    const inner = config.adapter as (request: InternalAxiosRequestConfig) => Promise<AxiosResponse>;
    config.adapter = async (request: InternalAxiosRequestConfig) => ({ ...(await inner(request)), status });
    return config;
  });
  registerRestorer(() => axios.interceptors.request.eject(id));
}

/** `HubspotModal` appends one script element to the body that nothing removes: take it out after the test. */
export function removeHubspotScriptAfterTest() {
  registerRestorer(() => document.getElementById("hubspot-script")?.remove());
}

/** Renders a tab of the workspace page inside the real deploy-modal provider (the tabs open the deploy dialog through it). */
export function renderTab(ui: ReactElement, options: Parameters<typeof renderEnvironmentsPage>[1] = {}) {
  removeHubspotScriptAfterTest();
  destroyStaticModalsAfterTest();
  return renderEnvironmentsPage(<DeployModalProvider>{ui}</DeployModalProvider>, options);
}

/**
 * Holds every request to exactly `url` of the default axios instance until `release()` (a request still held at teardown is never answered, it is not sent to the real adapter): the other
 * requests go through at once. Call it BEFORE `stubAxios(...)`, like `stubResponseStatus`: the held request is not recorded by
 * the stub until it is released, which is how a test sees that another request started while it was pending.
 */
export function holdRequestsTo(url: string) {
  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const id = axios.interceptors.request.use((config: InternalAxiosRequestConfig) => {
    if (config.url === url) {
      const inner = config.adapter as (request: InternalAxiosRequestConfig) => Promise<AxiosResponse>;
      config.adapter = async (request: InternalAxiosRequestConfig) => {
        await gate;
        return inner(request);
      };
    }
    return config;
  });
  registerRestorer(() => {
    // An unreleased request is left pending on purpose: releasing it here would run it after `stubAxios` is deactivated.
    axios.interceptors.request.eject(id);
  });
  return { release };
}
