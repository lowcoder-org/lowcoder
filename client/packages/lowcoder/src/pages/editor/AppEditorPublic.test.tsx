import "@testing-library/jest-dom";
import { act, screen, waitFor } from "@testing-library/react";
import { Route } from "react-router-dom";
import { createTestStore, renderPage } from "test/pageHarness.test.helpers";
import { stubApi } from "test/httpBoundary.test.helpers";
import { interceptApplicationFetch, setLocationPath, stubPerformanceClearing } from "test/editorShell/editorShell.test.helpers";
import { DatasourceApi } from "api/datasourceApi";
import { ReduxActionTypes } from "constants/reduxActionConstants";
import { AppTypeEnum } from "constants/applicationConstants";
import { PUBLIC_APP_ID, PUBLIC_APP_ORG_ID } from "constants/publicApp";
import { ALL_APPLICATIONS_URL } from "constants/routesURL";
import { getGlobalSettings } from "comps/utils/globalSettings";
import history from "util/history";

import AppEditorPublic from "pages/editor/AppEditorPublic";

const mockInternalProps: any[] = [];
const mockRootInstance = jest.fn();
jest.mock("pages/editor/appEditorInternal", () => ({
  AppEditorInternalView: (props: any) => {
    mockInternalProps.push(props);
    return <button data-testid="internal" onClick={props.fetchApplication}>internal:{props.appInfo.id}</button>;
  },
}));
jest.mock("pages/editor/editorSkeletonView", () => ({ __esModule: true, default: () => <div data-testid="skeleton" /> }));
jest.mock("pages/editor/useRootCompInstance", () => ({
  useRootCompInstance: (...args: any[]) => mockRootInstance(...args),
}));

const COLD_TEST_TIMEOUT_MS = 20000;
const APP_ID = "app-pub-1";
const ROUTE_PATH = "/apps/:applicationId/:viewMode";
const JS_PLUGINS_URL = `${DatasourceApi.url}/jsDatasourcePlugins?appId=${APP_ID}`;
const APP_INFO = { id: APP_ID, appType: AppTypeEnum.Application, dsl: { ui: {} }, orgCommonSettings: { runJavaScriptInHost: false } };
const BACK_TO_HOME = "Back to Home";

function mountWithFetch(route: string, answer: { info?: any; error?: string; hold?: boolean }, preloadedState?: any) {
  const { store } = createTestStore({ preloadedState, register: true });
  const fetches = interceptApplicationFetch(store, answer);
  const view = renderPage(<Route path={ROUTE_PATH}><AppEditorPublic /></Route>, { route, store });
  return { ...view, fetches };
}

beforeEach(() => {
  stubPerformanceClearing();
  mockInternalProps.length = 0;
  mockRootInstance.mockReset();
  mockRootInstance.mockReturnValue({ comp: null, history: undefined, appId: APP_ID });
});

describe("AppEditorPublic", () => {
  it("loads the published app and hands it to the editor as read only and with editing blocked", async () => {
    stubApi({ get: { [JS_PLUGINS_URL]: { data: [], total: 0 } } });
    const view = mountWithFetch(`/apps/${APP_ID}/view`, { info: APP_INFO });
    expect(await screen.findByText(`internal:${APP_ID}`, undefined, { timeout: 5000 })).toBeInTheDocument();
    expect(view.fetches.requests[0]).toMatchObject({ type: "published", applicationId: APP_ID });
    await waitFor(() => expect(mockInternalProps.at(-1).readOnly).toBe(true));
    expect(mockInternalProps.at(-1).blockEditing).toBe(true);
    expect(getGlobalSettings().isViewMode).toBe(true);
    expect(getGlobalSettings().orgCommonSettings?.runJavaScriptInHost).toBe(false);
  }, COLD_TEST_TIMEOUT_MS);

  it("also loads the data source types of the public organisation and closes the snapshot browser", async () => {
    stubApi({ get: { [JS_PLUGINS_URL]: { data: [], total: 0 } } });
    const view = mountWithFetch(`/apps/${APP_ID}/view`, { info: APP_INFO });
    await screen.findByTestId("internal", undefined, { timeout: 5000 });
    const actions = view.fetches.otherActions();
    const types = actions.find((a: any) => a.type === ReduxActionTypes.FETCH_DATA_SOURCE_TYPES);
    expect(types?.payload).toEqual({ organizationId: PUBLIC_APP_ORG_ID });
    expect(actions.some((a: any) => a.type === ReduxActionTypes.SET_SHOW_APP_SNAPSHOT && a.payload?.show === false)).toBe(true);
  }, COLD_TEST_TIMEOUT_MS);

  it("opens the public app in edit mode as an editable app without asking the server for JavaScript data sources", async () => {
    const http = stubApi({});
    const view = mountWithFetch("/apps/public/edit", { info: { ...APP_INFO, id: PUBLIC_APP_ID } });
    await screen.findByTestId("internal", undefined, { timeout: 5000 });
    expect(view.fetches.requests[0]).toMatchObject({ type: "editing", applicationId: PUBLIC_APP_ID });
    await waitFor(() => expect(mockInternalProps.at(-1).loading).toBe(true));
    expect(mockInternalProps.at(-1).readOnly).toBe(false);
    expect(http.calls()).toHaveLength(0);
    expect(getGlobalSettings().isViewMode).toBe(false);
  }, COLD_TEST_TIMEOUT_MS);

  it("a normal app opened in view mode stays read only even when the editor says otherwise", async () => {
    stubApi({ get: { [JS_PLUGINS_URL]: { data: [], total: 0 } } });
    mountWithFetch(`/apps/${APP_ID}/preview`, { info: APP_INFO });
    await screen.findByTestId("internal", undefined, { timeout: 5000 });
    expect(mockInternalProps.at(-1).readOnly).toBe(true);
  }, COLD_TEST_TIMEOUT_MS);

  it.each([
    { mode: "view_marketplace", type: "view_marketplace" },
    { mode: "admin", type: "published" },
    { mode: "edit", type: "editing" },
  ])("maps the $mode route to the $type version of the app", async ({ mode, type }) => {
    stubApi({ get: { [JS_PLUGINS_URL]: { data: [], total: 0 } } });
    const view = mountWithFetch(`/apps/${APP_ID}/${mode}`, { info: APP_INFO });
    await screen.findByTestId("internal", undefined, { timeout: 5000 });
    expect(view.fetches.requests[0].type).toBe(type);
  }, COLD_TEST_TIMEOUT_MS);

  it("takes the sandbox switch from the build default when the app does not say", async () => {
    stubApi({ get: { [JS_PLUGINS_URL]: { data: [], total: 0 } } });
    mountWithFetch(`/apps/${APP_ID}/view`, { info: { ...APP_INFO, orgCommonSettings: undefined } });
    await screen.findByTestId("internal", undefined, { timeout: 5000 });
    expect(getGlobalSettings().orgCommonSettings?.runJavaScriptInHost).toBe(!!REACT_APP_DISABLE_JS_SANDBOX);
  }, COLD_TEST_TIMEOUT_MS);

  it("shows the failure of the application fetch with a way back to the application list", async () => {
    mountWithFetch(`/apps/${APP_ID}/view`, { error: "app is gone" });
    expect(await screen.findByRole("heading", { name: "app is gone" }, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.queryByTestId("internal")).not.toBeInTheDocument();
    const push = jest.spyOn(history, "push").mockImplementation(() => undefined);
    act(() => screen.getByRole("button", { name: BACK_TO_HOME }).click());
    expect(push).toHaveBeenCalledWith(ALL_APPLICATIONS_URL);
    push.mockRestore();
  }, COLD_TEST_TIMEOUT_MS);

  it("fetches the application again when the editor asks for it", async () => {
    stubApi({ get: { [JS_PLUGINS_URL]: { data: [], total: 0 } } });
    const view = mountWithFetch(`/apps/${APP_ID}/view`, { info: APP_INFO });
    const internal = await screen.findByTestId("internal", undefined, { timeout: 5000 });
    expect(view.fetches.requests).toHaveLength(1);
    act(() => internal.click());
    await waitFor(() => expect(view.fetches.requests).toHaveLength(2));
  }, COLD_TEST_TIMEOUT_MS);

  it("loads the groups of the public organisation when they are missing", async () => {
    stubApi({ get: { [JS_PLUGINS_URL]: { data: [], total: 0 } } });
    const view = mountWithFetch(`/apps/${APP_ID}/view`, { info: APP_INFO });
    await screen.findByTestId("internal", undefined, { timeout: 5000 });
    const groups = view.fetches.otherActions().find((a: any) => a.type === ReduxActionTypes.FETCH_ORG_GROUPS);
    expect(groups?.payload).toEqual({ orgId: PUBLIC_APP_ORG_ID });
  }, COLD_TEST_TIMEOUT_MS);

  it("clears the global settings when the page closes", async () => {
    stubApi({ get: { [JS_PLUGINS_URL]: { data: [], total: 0 } } });
    const view = mountWithFetch(`/apps/${APP_ID}/view`, { info: APP_INFO });
    await screen.findByTestId("internal", undefined, { timeout: 5000 });
    expect(getGlobalSettings().applicationId).toBe(APP_ID);
    view.unmount();
    expect(getGlobalSettings().applicationId).toBeUndefined();
  }, COLD_TEST_TIMEOUT_MS);
});

describe("AppEditorPublic readiness", () => {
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

describe("AppEditorPublic outside of a route with parameters", () => {
  function mountWithoutParams(pathname: string, answer: { info?: any; error?: string }) {
    setLocationPath(pathname);
    const { store } = createTestStore({ register: true });
    const fetches = interceptApplicationFetch(store, answer);
    const view = renderPage(<AppEditorPublic />, { store });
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

  it("asks for the published app when the address says view", async () => {
    stubApi({ get: { [JS_PLUGINS_URL]: { data: [], total: 0 } } });
    const view = mountWithoutParams(`/apps/${APP_ID}/view`, { info: APP_INFO });
    await screen.findByTestId("internal", undefined, { timeout: 5000 });
    expect(view.fetches.requests[0]).toMatchObject({ type: "published", applicationId: APP_ID });
  }, COLD_TEST_TIMEOUT_MS);
});
