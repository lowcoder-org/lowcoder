import "@testing-library/jest-dom";
import { act, screen, waitFor } from "@testing-library/react";
import { Route } from "react-router-dom";
import { createTestStore, renderPage } from "test/pageHarness.test.helpers";
import { stubApi } from "test/httpBoundary.test.helpers";
import { interceptApplicationFetch, setLocationPath, stubPerformanceClearing } from "test/editorShell/editorShell.test.helpers";
import { DatasourceApi } from "api/datasourceApi";
import { ReduxActionTypes } from "constants/reduxActionConstants";
import { AppTypeEnum } from "constants/applicationConstants";
import { getGlobalSettings } from "comps/utils/globalSettings";

import AppEditor from "pages/editor/AppEditor";

const mockInternalProps: any[] = [];
const mockSnapshotProps: any[] = [];
const mockRootInstance = jest.fn();
jest.mock("pages/editor/appEditorInternal", () => ({
  AppEditorInternalView: (props: any) => {
    mockInternalProps.push(props);
    return <button data-testid="internal" onClick={props.fetchApplication}>internal:{props.appInfo.id}</button>;
  },
}));
jest.mock("pages/editor/appSnapshot", () => ({
  AppSnapshot: (props: any) => {
    mockSnapshotProps.push(props);
    return <div data-testid="snapshot">snapshot</div>;
  },
}));
jest.mock("pages/editor/editorSkeletonView", () => ({ __esModule: true, default: () => <div data-testid="skeleton" /> }));
jest.mock("pages/editor/useRootCompInstance", () => ({
  useRootCompInstance: (...args: any[]) => mockRootInstance(...args),
}));

const COLD_TEST_TIMEOUT_MS = 20000;
const APP_ID = "app-ed-1";
const ME = "user-me";
const OTHER_USER = "user-other";
const ROUTE_PATH = "/apps/:applicationId/:viewMode";
const JS_PLUGINS_URL = `${DatasourceApi.url}/jsDatasourcePlugins?appId=${APP_ID}`;
const APP_INFO = { id: APP_ID, appType: AppTypeEnum.Application, dsl: { ui: {} }, orgCommonSettings: { runJavaScriptInHost: true } };
const MINUTES = 60 * 1000;

function mountWithFetch(route: string, answer: { info?: any; error?: string; hold?: boolean }, preloadedState?: any) {
  const { store } = createTestStore({ preloadedState, register: true });
  const fetches = interceptApplicationFetch(store, answer);
  const view = renderPage(<Route path={ROUTE_PATH}><AppEditor /></Route>, { route, store });
  return { ...view, fetches };
}

beforeEach(() => {
  stubPerformanceClearing();
  mockInternalProps.length = 0;
  mockSnapshotProps.length = 0;
  mockRootInstance.mockReset();
  mockRootInstance.mockReturnValue({ comp: { toJsonValue: () => ({ ui: { edited: true } }) }, history: undefined, appId: APP_ID });
});

describe("AppEditor", () => {
  it("asks for the published app in view mode and hands the loaded app to the editor as read only", async () => {
    stubApi({ get: { [JS_PLUGINS_URL]: { data: [], total: 0 } } });
    const view = mountWithFetch(`/apps/${APP_ID}/view`, { info: APP_INFO });
    expect(await screen.findByText(`internal:${APP_ID}`, undefined, { timeout: 5000 })).toBeInTheDocument();
    expect(view.fetches.requests[0]).toMatchObject({ type: "published", applicationId: APP_ID });
    await waitFor(() => expect(mockInternalProps.at(-1).readOnly).toBe(true));
    expect(mockInternalProps.at(-1).appInfo).toBe(APP_INFO);
    expect(getGlobalSettings().orgCommonSettings?.runJavaScriptInHost).toBe(true);
    expect(getGlobalSettings().isViewMode).toBe(true);
  }, COLD_TEST_TIMEOUT_MS);

  it("asks for the editable app in edit mode, with the data sources and the query library of the app", async () => {
    stubApi({ get: { [JS_PLUGINS_URL]: { data: [], total: 0 } } });
    const view = mountWithFetch(`/apps/${APP_ID}/edit`, { info: APP_INFO });
    await screen.findByText(`internal:${APP_ID}`, undefined, { timeout: 5000 });
    expect(view.fetches.requests[0]).toMatchObject({ type: "editing", applicationId: APP_ID });
    const types = view.fetches.otherActions().map((a: any) => a.type);
    expect(types).toContain(ReduxActionTypes.FETCH_DATASOURCE_BY_APP_INIT);
    expect(types).toContain(ReduxActionTypes.FETCH_QUERY_LIBRARY_DROPDOWN_INIT);
    expect(mockInternalProps.at(-1).readOnly).toBe(false);
    expect(getGlobalSettings().isViewMode).toBe(false);
  }, COLD_TEST_TIMEOUT_MS);

  it("in view mode loads neither the data sources nor the query library", async () => {
    stubApi({ get: { [JS_PLUGINS_URL]: { data: [], total: 0 } } });
    const view = mountWithFetch(`/apps/${APP_ID}/view`, { info: APP_INFO }, { ui: { users: { user: { currentOrgId: "org-1" } } } });
    await screen.findByTestId("internal", undefined, { timeout: 5000 });
    const types = view.fetches.otherActions().map((a: any) => a.type);
    expect(types).not.toContain(ReduxActionTypes.FETCH_DATASOURCE_BY_APP_INIT);
    expect(types).not.toContain(ReduxActionTypes.FETCH_QUERY_LIBRARY_DROPDOWN_INIT);
    expect(types).not.toContain(ReduxActionTypes.FETCH_DATA_SOURCE_TYPES);
    expect(types).not.toContain(ReduxActionTypes.FETCH_FOLDER_ELEMENTS_INIT);
  }, COLD_TEST_TIMEOUT_MS);

  it("in edit mode of an organisation member also loads the data source types of that organisation", async () => {
    stubApi({ get: { [JS_PLUGINS_URL]: { data: [], total: 0 } } });
    const view = mountWithFetch(`/apps/${APP_ID}/edit`, { info: APP_INFO }, { ui: { users: { user: { currentOrgId: "org-1" } } } });
    await screen.findByTestId("internal", undefined, { timeout: 5000 });
    const types = view.fetches.otherActions().map((a: any) => a.type);
    expect(types).toContain(ReduxActionTypes.FETCH_DATA_SOURCE_TYPES);
    expect(types).toContain(ReduxActionTypes.FETCH_FOLDER_ELEMENTS_INIT);
  }, COLD_TEST_TIMEOUT_MS);

  it.each([
    { mode: "view_marketplace", type: "view_marketplace" },
    { mode: "admin", type: "published" },
    { mode: "preview", type: "editing" },
  ])("maps the $mode route to the $type version of the app", async ({ mode, type }) => {
    stubApi({ get: { [JS_PLUGINS_URL]: { data: [], total: 0 } } });
    const view = mountWithFetch(`/apps/${APP_ID}/${mode}`, { info: APP_INFO });
    await screen.findByText(`internal:${APP_ID}`, undefined, { timeout: 5000 });
    expect(view.fetches.requests[0].type).toBe(type);
  }, COLD_TEST_TIMEOUT_MS);

  it("takes the sandbox switch of the organisation over the build default when the app does not say", async () => {
    stubApi({ get: { [JS_PLUGINS_URL]: { data: [], total: 0 } } });
    mountWithFetch(`/apps/${APP_ID}/view`, { info: { ...APP_INFO, orgCommonSettings: undefined } });
    await screen.findByText(`internal:${APP_ID}`, undefined, { timeout: 5000 });
    expect(getGlobalSettings().orgCommonSettings?.runJavaScriptInHost).toBe(!!REACT_APP_DISABLE_JS_SANDBOX);
  }, COLD_TEST_TIMEOUT_MS);

  it("shows the error page with the message of a failed application fetch", async () => {
    mountWithFetch(`/apps/${APP_ID}/view`, { error: "no such app" });
    expect(await screen.findByText("no such app", undefined, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.queryByTestId("internal")).not.toBeInTheDocument();
  }, COLD_TEST_TIMEOUT_MS);

  it("names the failure itself when the fetch gives no message", async () => {
    mountWithFetch(`/apps/${APP_ID}/view`, { error: "" });
    expect(await screen.findByText("Failed to fetch application info", undefined, { timeout: 5000 })).toBeInTheDocument();
  }, COLD_TEST_TIMEOUT_MS);

  describe("when the JavaScript data sources cannot be listed", () => {
    beforeEach(() => {
      stubApi({ get: { [JS_PLUGINS_URL]: () => { throw new Error("plugin list down"); } } });
      mountWithFetch(`/apps/${APP_ID}/view`, { info: APP_INFO });
    });

    it("shows the error page instead of the editor", async () => {
      expect(await screen.findByRole("heading", { level: 2 }, { timeout: 5000 })).toBeInTheDocument();
      expect(screen.queryByTestId("internal")).not.toBeInTheDocument();
    }, COLD_TEST_TIMEOUT_MS);

    // COV-DEF-333: a failed JavaScript data source listing is reported as a TypeError about `undefined` (plans/coverage-defects.md)
    it.failing("COV-DEF-333: the error page does not show a TypeError text about undefined", async () => {
      const heading = await screen.findByRole("heading", { level: 2 }, { timeout: 5000 });
      expect(heading.textContent).not.toMatch(/undefined|forEach/);
    }, COLD_TEST_TIMEOUT_MS);
  });

  it("opens the snapshot browser with the current content of the app instead of the editor", async () => {
    stubApi({ get: { [JS_PLUGINS_URL]: { data: [], total: 0 } } });
    mountWithFetch(`/apps/${APP_ID}/edit`, { info: APP_INFO }, { ui: { appSnapshot: { showAppSnapshot: true } } });
    expect(await screen.findByTestId("snapshot", undefined, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.queryByTestId("internal")).not.toBeInTheDocument();
    expect(mockSnapshotProps.at(-1).currentAppInfo.dsl).toEqual({ ui: { edited: true } });
  }, COLD_TEST_TIMEOUT_MS);

  it("fetches the application again when the editor asks for it", async () => {
    stubApi({ get: { [JS_PLUGINS_URL]: { data: [], total: 0 } } });
    const view = mountWithFetch(`/apps/${APP_ID}/edit`, { info: APP_INFO });
    const internal = await screen.findByTestId("internal", undefined, { timeout: 5000 });
    expect(view.fetches.requests).toHaveLength(1);
    act(() => internal.click());
    await waitFor(() => expect(view.fetches.requests).toHaveLength(2));
  }, COLD_TEST_TIMEOUT_MS);

  describe("editing lock", () => {
    const lockedAt = (minutesAgo: number, editingUserId: string) => ({
      ui: {
        users: { user: { id: ME, currentOrgId: "org-1" } },
        application: { currentApplication: { editingUserId, lastEditedAt: Date.now() - minutesAgo * MINUTES } },
      },
    });

    it.each([
      { label: "another user edited a minute ago", user: OTHER_USER, minutes: 1, blocked: true },
      { label: "another user edited ten minutes ago", user: OTHER_USER, minutes: 10, blocked: false },
      { label: "the current user is the editor", user: ME, minutes: 1, blocked: false },
      { label: "nobody is editing", user: "", minutes: 1, blocked: false },
    ])("when $label, blocking is $blocked", async ({ user, minutes, blocked }) => {
      stubApi({ get: { [JS_PLUGINS_URL]: { data: [], total: 0 } } });
      mountWithFetch(`/apps/${APP_ID}/edit`, { info: APP_INFO }, lockedAt(minutes, user));
      await screen.findByTestId("internal", undefined, { timeout: 5000 });
      await waitFor(() => expect(mockInternalProps.at(-1).blockEditing).toBe(blocked));
    }, COLD_TEST_TIMEOUT_MS);
  });

  it("loads the groups of the organisation once when they are missing", async () => {
    stubApi({ get: { [JS_PLUGINS_URL]: { data: [], total: 0 } } });
    const view = mountWithFetch(`/apps/${APP_ID}/view`, { info: APP_INFO }, { ui: { users: { user: { currentOrgId: "org-9" } } } });
    await screen.findByTestId("internal", undefined, { timeout: 5000 });
    const groups = view.fetches.otherActions().filter((a: any) => a.type === ReduxActionTypes.FETCH_ORG_GROUPS);
    expect(groups.length).toBeGreaterThan(0);
  }, COLD_TEST_TIMEOUT_MS);

  it("clears the global settings when the editor closes", async () => {
    stubApi({ get: { [JS_PLUGINS_URL]: { data: [], total: 0 } } });
    const view = mountWithFetch(`/apps/${APP_ID}/view`, { info: APP_INFO });
    await screen.findByTestId("internal", undefined, { timeout: 5000 });
    expect(getGlobalSettings().applicationId).toBe(APP_ID);
    view.unmount();
    expect(getGlobalSettings().applicationId).toBeUndefined();
  }, COLD_TEST_TIMEOUT_MS);
});

describe("AppEditor readiness", () => {
  it("shows the loading skeleton until the application arrives, then an editor that is ready once the data sources are registered", async () => {
    stubApi({ get: { [JS_PLUGINS_URL]: { data: [], total: 0 } } });
    const view = mountWithFetch(`/apps/${APP_ID}/view`, { info: APP_INFO, hold: true }, { ui: { org: { fetchOrgGroupsFinished: true } } });
    expect(await screen.findByTestId("skeleton", undefined, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.queryByTestId("internal")).not.toBeInTheDocument();
    expect(mockRootInstance.mock.calls.at(-1)?.[2]).toBe(false);
    act(() => view.fetches.release());
    await screen.findByTestId("internal", undefined, { timeout: 5000 });
    await waitFor(() => expect(mockInternalProps.at(-1).loading).toBe(false));
    expect(mockRootInstance.mock.calls.at(-1)?.[2]).toBe(true);
  }, COLD_TEST_TIMEOUT_MS);

  it("the editor keeps loading while the groups of the organisation are not known", async () => {
    stubApi({ get: { [JS_PLUGINS_URL]: { data: [], total: 0 } } });
    mountWithFetch(`/apps/${APP_ID}/view`, { info: APP_INFO }, { ui: { org: { fetchOrgGroupsFinished: false } } });
    await screen.findByTestId("internal", undefined, { timeout: 5000 });
    await waitFor(() => expect(mockRootInstance.mock.calls.at(-1)?.[2]).toBe(true));
    expect(mockInternalProps.at(-1).loading).toBe(true);
  }, COLD_TEST_TIMEOUT_MS);
});

describe("AppEditor outside of a route with parameters", () => {
  function mountWithoutParams(pathname: string, answer: { info?: any; error?: string }) {
    setLocationPath(pathname);
    const { store } = createTestStore({ register: true });
    const fetches = interceptApplicationFetch(store, answer);
    const view = renderPage(<AppEditor />, { store });
    return { ...view, fetches };
  }

  it("takes the application and the mode from the address of the page, and is read only", async () => {
    stubApi({ get: { [JS_PLUGINS_URL]: { data: [], total: 0 } } });
    const view = mountWithoutParams(`/apps/${APP_ID}/edit`, { info: APP_INFO });
    await screen.findByTestId("internal", undefined, { timeout: 5000 });
    expect(view.fetches.requests[0]).toMatchObject({ type: "editing", applicationId: APP_ID });
    expect(mockInternalProps.at(-1).readOnly).toBe(true);
    expect(getGlobalSettings().isViewMode).toBe(false);
  }, COLD_TEST_TIMEOUT_MS);

  describe("on a view address", () => {
    let fetches: ReturnType<typeof interceptApplicationFetch>;

    beforeEach(async () => {
      stubApi({ get: { [JS_PLUGINS_URL]: { data: [], total: 0 } } });
      fetches = mountWithoutParams(`/apps/${APP_ID}/view`, { info: APP_INFO }).fetches;
      await screen.findByTestId("internal", undefined, { timeout: 5000 });
    }, COLD_TEST_TIMEOUT_MS);

    it("takes the application and the view mode from the address", () => {
      expect(fetches.requests[0].applicationId).toBe(APP_ID);
      expect(getGlobalSettings().isViewMode).toBe(true);
    });

    // COV-DEF-338: the application type to fetch is derived from the route parameter only, while the view flag falls back to the address; a view address without route parameters fetches the editing version (plans/coverage-defects.md)
    it.failing("COV-DEF-338: asks for the published version of the app", () => {
      expect(fetches.requests[0].type).toBe("published");
    });
  });
});
