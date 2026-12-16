import { act, renderHook, screen } from "@testing-library/react";
import { ReactNode } from "react";
import { Provider, useSelector } from "react-redux";
import { useParams } from "react-router-dom";
import { Task } from "redux-saga";
import { put, takeEvery } from "redux-saga/effects";
import { getAppPermissionInfo } from "redux/selectors/applicationSelector";
import { updateAppPermission, updateAppPermissionInfo } from "redux/reduxActions/applicationActions";
import { stubApi } from "test/httpBoundary.test.helpers";
import { runTeardown } from "test/teardown.test.helpers";
import StoreRegistry from "redux/store/storeRegistry";
import { createTestStore, initialAppState, renderPage, RESET_TEST_STORE } from "test/pageHarness.test.helpers";

const APP_ID = "app-42";
const ROUTE = `/apps/${APP_ID}/view`;
const ROUTE_PATH = "/apps/:appId/view";
const PING = "@@test/PING";
const ORG_NAME = "org one";
const PERMISSION_INFO = {
  orgName: ORG_NAME,
  creatorId: "u1",
  permissions: [],
  invitationCodes: [],
  publicToAll: false,
  publicToMarketplace: false,
};

function PermissionView() {
  const info = useSelector(getAppPermissionInfo);
  return <span>{info ? `${info.orgName}:${info.publicToAll}` : "no info"}</span>;
}

function RouteView() {
  const { appId } = useParams<{ appId: string }>();
  return <span>app:{appId}</span>;
}

function* pingSaga() {
  yield takeEvery(PING, function* () {
    yield put(updateAppPermissionInfo({ publicToAll: true }));
  });
}

describe("initialAppState", () => {
  it("is what the real reducers hold, overlaid with the preloaded slice", () => {
    const state = initialAppState({ ui: { application: { appPermissionInfo: PERMISSION_INFO } } });
    expect(state.ui.application.appPermissionInfo).toEqual(PERMISSION_INFO);
    expect(state.entities).toBeDefined();
    expect(state.ui.users).toBeDefined();
  });
});

describe("renderPage", () => {
  it("renders inside a Provider whose store holds the preloaded state, read through the real selectors", () => {
    renderPage(<PermissionView />, { preloadedState: { ui: { application: { appPermissionInfo: PERMISSION_INFO } } } });
    expect(screen.getByText(`${ORG_NAME}:false`)).toBeInTheDocument();
  });

  it("re-renders when the real reducer handles an action dispatched on the returned store", () => {
    const { store } = renderPage(<PermissionView />, {
      preloadedState: { ui: { application: { appPermissionInfo: PERMISSION_INFO } } },
    });
    act(() => {
      store.dispatch(updateAppPermissionInfo({ publicToAll: true }));
    });
    expect(screen.getByText(`${ORG_NAME}:true`)).toBeInTheDocument();
  });

  it("starts at the route and gives the page its route parameters", () => {
    renderPage(<RouteView />, { route: ROUTE, path: ROUTE_PATH });
    expect(screen.getByText(`app:${APP_ID}`)).toBeInTheDocument();
  });

  it("makes its store the registry store for code that dispatches outside React", () => {
    const { store } = renderPage(<span>page</span>);
    expect(StoreRegistry.getStore()).toBe(store);
  });

  it("gives the registry its previous store back for the next test", () => {
    console.log(`[pageHarness] registry store at the start of the second test: ${String(StoreRegistry.getStore())}`);
    expect(StoreRegistry.getStore()).toBeUndefined();
  });

  it("does not run sagas unless asked: a dispatch that only a saga handles changes nothing", () => {
    const { store } = renderPage(<PermissionView />, {
      preloadedState: { ui: { application: { appPermissionInfo: PERMISSION_INFO } } },
    });
    act(() => {
      store.dispatch({ type: PING });
    });
    expect(screen.getByText(`${ORG_NAME}:false`)).toBeInTheDocument();
  });

  it("does not start the production sagas: a real saga-backed action reaches no API", () => {
    const api = stubApi({});
    const { store } = renderPage(<PermissionView />);
    act(() => {
      store.dispatch(updateAppPermission({ applicationId: APP_ID, role: "viewer" as any, permissionId: "p1" }));
    });
    expect(api.calls()).toEqual([]);
    api.assertNoUnexpectedCalls();
  });

  it("renders against a store the caller built, and that store drives the page", () => {
    const { store } = createTestStore({ preloadedState: { ui: { application: { appPermissionInfo: PERMISSION_INFO } } } });
    const rendered = renderPage(<PermissionView />, { store });
    expect(rendered.store).toBe(store);
    act(() => {
      store.dispatch(updateAppPermissionInfo({ publicToAll: true }));
    });
    expect(screen.getByText(`${ORG_NAME}:true`)).toBeInTheDocument();
  });

  it("rejects a store combined with options that would build another one", () => {
    const { store } = createTestStore();
    expect(() => renderPage(<span>page</span>, { store, sagas: [pingSaga] })).toThrow(/cannot be combined/);
    expect(() => renderPage(<span>page</span>, { store, preloadedState: {} })).toThrow(/cannot be combined/);
  });

  it("registers a supplied store for the render and restores the previous one", () => {
    const sentinel = createTestStore().store;
    const { store } = createTestStore();
    StoreRegistry.registerStore(sentinel);
    try {
      renderPage(<span>page</span>, { store });
      expect(StoreRegistry.getStore()).toBe(store);
      runTeardown();
      expect(StoreRegistry.getStore()).toBe(sentinel);
    } finally {
      StoreRegistry.registerStore(undefined as any);
    }
  });

  it("puts back a store that was registered before the test, not just the empty registry", () => {
    const sentinel = createTestStore().store;
    StoreRegistry.registerStore(sentinel);
    try {
      const { store } = renderPage(<span>page</span>);
      expect(StoreRegistry.getStore()).toBe(store);
      runTeardown();
      expect(StoreRegistry.getStore()).toBe(sentinel);
    } finally {
      StoreRegistry.registerStore(undefined as any);
    }
  });

  let sagaTasksOfPreviousTest: Task[] = [];

  it("runs the named sagas when asked, against the same store", () => {
    const { store, tasks } = renderPage(<PermissionView />, {
      preloadedState: { ui: { application: { appPermissionInfo: PERMISSION_INFO } } },
      sagas: [pingSaga],
    });
    sagaTasksOfPreviousTest = tasks;
    expect(tasks.every((task) => task.isRunning())).toBe(true);
    act(() => {
      store.dispatch({ type: PING });
    });
    expect(screen.getByText(`${ORG_NAME}:true`)).toBeInTheDocument();
  });

  it("cancels those sagas after the test", () => {
    console.log(`[pageHarness] saga tasks of the previous test: ${sagaTasksOfPreviousTest.length}, running: ${sagaTasksOfPreviousTest.filter((task) => task.isRunning()).length}`);
    expect(sagaTasksOfPreviousTest).toHaveLength(1);
    expect(sagaTasksOfPreviousTest.every((task) => task.isCancelled())).toBe(true);
  });
});

describe("createTestStore (reducer-only entry for renderHook tests)", () => {
  it("serves a hook with the real selectors and reducers", () => {
    const { store } = createTestStore({ preloadedState: { ui: { application: { appPermissionInfo: PERMISSION_INFO } } } });
    const wrapper = ({ children }: { children: ReactNode }) => <Provider store={store}>{children}</Provider>;
    const { result } = renderHook(() => useSelector(getAppPermissionInfo), { wrapper });
    expect(result.current?.publicToAll).toBe(false);
    act(() => {
      store.dispatch(updateAppPermissionInfo({ publicToAll: true }));
    });
    expect(result.current?.publicToAll).toBe(true);
  });

  it("does not register itself unless asked", () => {
    createTestStore();
    expect(StoreRegistry.getStore()).toBeUndefined();
  });

  it("goes back to its initial state on the reset action", () => {
    const { store } = createTestStore({ preloadedState: { ui: { application: { appPermissionInfo: PERMISSION_INFO } } } });
    store.dispatch(updateAppPermissionInfo({ publicToAll: true }));
    expect(getAppPermissionInfo(store.getState())?.publicToAll).toBe(true);
    store.dispatch({ type: RESET_TEST_STORE });
    expect(getAppPermissionInfo(store.getState())?.publicToAll).toBe(false);
  });
});
