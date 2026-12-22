import { messageInstance } from "lowcoder-design/src/components/GlobalInstances";
import { ReduxActionTypes } from "constants/reduxActionConstants";
import { trans } from "i18n";
import {
  createSnapshotAction,
  fetchSnapshotDslAction,
  fetchSnapshotsAction,
  recoverSnapshotAction,
} from "redux/reduxActions/appSnapshotActions";
import { appSnapshotCountSelector, appSnapshotsSelector, isAppSnapshotsFetching } from "redux/selectors/appSnapshotSelector";
import { stubApi } from "test/httpBoundary.test.helpers";
import { createTestStore } from "test/pageHarness.test.helpers";
import { runWorker, settle, stubLocation } from "redux/reduxTestHarness.test.helpers";
import appSnapshotSagas, {
  createAppSnapshotSaga,
  fetchAppSnapshotDslSaga,
  fetchAppSnapshotsSaga,
  recoverAppSnapshotSaga,
} from "./appSnapshotSagas";

jest.mock("lowcoder-design/src/components/GlobalInstances", () => ({
  messageInstance: { open: jest.fn(), destroy: jest.fn(), error: jest.fn() },
  notificationInstance: {},
  modalInstance: {},
}));

const APP_ID = "app-1";
const SNAPSHOT_ID = "snap-1";
const SNAPSHOT_TIME = 1234;
const DSL = { ui: { restored: true } };
const refused = { success: false, message: "snapshot refused" };
const ok = (data?: unknown) => ({ success: true, data });
const snapshot = (snapshotId: string) => ({ snapshotId, context: { operations: [] }, userId: "u", userName: "n", userAvatar: "", createTime: 1 });
const SNAPSHOTS_URL = `/application/history-snapshots/${APP_ID}`;
const ARCHIVE_URL = `/application/history-snapshots/archive/${APP_ID}`;
const DSL_URL = `/application/history-snapshots/${APP_ID}/${SNAPSHOT_ID}`;
const ARCHIVE_DSL_URL = `/application/history-snapshots/archive/${APP_ID}/${SNAPSHOT_ID}`;

describe("createAppSnapshotSaga", () => {
  const payload = { applicationId: APP_ID, dsl: DSL, context: { operations: [] } };

  test("posts the snapshot and ends the creating state", async () => {
    const api = stubApi({ post: { "/application/history-snapshots": ok() } });

    const { dispatched, state } = await runWorker(createAppSnapshotSaga, createSnapshotAction(payload), {
      ui: { appSnapshot: { snapshotCreating: true } },
    });

    expect(api.calls()[0]).toMatchObject({ method: "post", body: payload });
    expect(dispatched).toEqual([{ type: ReduxActionTypes.CREATE_APP_SNAPSHOT_SUCCESS }]);
    expect(state.ui.appSnapshot.snapshotCreating).toBe(false);
  });

  test("a refused snapshot ends the creating state through the error action", async () => {
    stubApi({ post: { "/application/history-snapshots": refused } });

    const { dispatched, state } = await runWorker(createAppSnapshotSaga, createSnapshotAction(payload), {
      ui: { appSnapshot: { snapshotCreating: true } },
    });

    expect(dispatched).toEqual([{ type: "CREATE_APP_SNAPSHOT_ERROR" }]);
    expect(state.ui.appSnapshot.snapshotCreating).toBe(false);
  });
});

describe("fetchAppSnapshotsSaga", () => {
  const list = { count: 2, list: [snapshot("a"), snapshot("b")] };

  test.each([
    ["the live list", false, SNAPSHOTS_URL],
    ["the archive", true, ARCHIVE_URL],
  ])("reads %s with the page and the size, stores the answer", async (_name, archived, url) => {
    const api = stubApi({ get: { [url]: ok(list) } });
    const onSuccess = jest.fn();

    const { state } = await runWorker(
      fetchAppSnapshotsSaga,
      fetchSnapshotsAction({ applicationId: APP_ID, archived, page: 2, size: 10, onSuccess } as any),
      { ui: { appSnapshot: { snapshotsFetching: true } } }
    );

    expect(api.calls()[0]).toMatchObject({ method: "get", url, params: { page: 2, size: 10 } });
    expect(onSuccess).toHaveBeenCalledWith(list);
    expect(appSnapshotsSelector(state)).toEqual(list.list);
    expect(appSnapshotCountSelector(state)).toBe(2);
    expect(isAppSnapshotsFetching(state)).toBe(false);
  });

  test("works without onSuccess", async () => {
    stubApi({ get: { [SNAPSHOTS_URL]: ok(list) } });

    const { state } = await runWorker(fetchAppSnapshotsSaga, fetchSnapshotsAction({ applicationId: APP_ID, archived: false, page: 1, size: 5 } as any));

    expect(appSnapshotsSelector(state)).toHaveLength(2);
  });

  test("a refused listing ends the fetching state through the error action and never calls onSuccess", async () => {
    stubApi({ get: { [SNAPSHOTS_URL]: refused } });
    const onSuccess = jest.fn();

    const { dispatched, state } = await runWorker(
      fetchAppSnapshotsSaga,
      fetchSnapshotsAction({ applicationId: APP_ID, archived: false, page: 1, size: 5, onSuccess } as any),
      { ui: { appSnapshot: { snapshotsFetching: true } } }
    );

    expect(dispatched).toEqual([{ type: "FETCH_APP_SNAPSHOTS_ERROR" }]);
    expect(isAppSnapshotsFetching(state)).toBe(false);
    expect(onSuccess).not.toHaveBeenCalled();
  });
});

describe("fetchAppSnapshotDslSaga", () => {
  test.each([
    ["the live snapshot", false, DSL_URL],
    ["the archived snapshot", true, ARCHIVE_DSL_URL],
  ])("reads the dsl of %s, hands it to onSuccess and ends the fetching state", async (_name, archived, url) => {
    stubApi({ get: { [url]: ok({ applicationsDsl: DSL, moduleDSL: {} }) } });
    const onSuccess = jest.fn();

    const { dispatched, state } = await runWorker(
      fetchAppSnapshotDslSaga,
      fetchSnapshotDslAction(APP_ID, SNAPSHOT_ID, archived, onSuccess),
      { ui: { appSnapshot: { snapshotDslFetching: true } } }
    );

    expect(onSuccess).toHaveBeenCalledWith({ applicationsDsl: DSL, moduleDSL: {} });
    expect(dispatched).toEqual([{ type: ReduxActionTypes.FETCH_APP_SNAPSHOT_DSL_SUCCESS }]);
    expect(state.ui.appSnapshot.snapshotDslFetching).toBe(false);
  });

  test("a refused dsl fetch dispatches the error action and never calls onSuccess", async () => {
    stubApi({ get: { [DSL_URL]: refused } });
    const onSuccess = jest.fn();

    const { dispatched } = await runWorker(fetchAppSnapshotDslSaga, fetchSnapshotDslAction(APP_ID, SNAPSHOT_ID, false, onSuccess));

    expect(dispatched).toEqual([{ type: "FETCH_APP_SNAPSHOT_DSL_ERROR" }]);
    expect(onSuccess).not.toHaveBeenCalled();
  });
});

describe("recoverAppSnapshotSaga", () => {
  const dslAnswer = ok({ applicationsDsl: DSL, moduleDSL: {} });

  test("reads the snapshot, records the recovery as a new snapshot, saves the dsl and reloads the page", async () => {
    const api = stubApi({
      get: { [DSL_URL]: dslAnswer },
      post: { "/application/history-snapshots": ok() },
      put: { [`/applications/${APP_ID}`]: ok() },
    });
    const location = stubLocation();

    await runWorker(recoverAppSnapshotSaga, recoverSnapshotAction(APP_ID, SNAPSHOT_ID, SNAPSHOT_TIME));

    expect(api.calls().map((call) => `${call.method} ${call.url}`)).toEqual([
      `get ${DSL_URL}`,
      "post /application/history-snapshots",
      `put /applications/${APP_ID}`,
    ]);
    expect(api.calls()[1].body).toEqual({
      applicationId: APP_ID,
      dsl: DSL,
      context: { operations: [{ compName: "rootComp", operation: "recover", snapshotCreateTime: SNAPSHOT_TIME }] },
    });
    expect(api.calls()[2].body).toEqual({ editingApplicationDSL: DSL });
    expect(location.reloaded).toHaveLength(1);
    expect(messageInstance.error).not.toHaveBeenCalled();
  });

  test("an archived snapshot is read from the archive", async () => {
    const api = stubApi({
      get: { [ARCHIVE_DSL_URL]: dslAnswer },
      post: { "/application/history-snapshots": ok() },
      put: { [`/applications/${APP_ID}`]: ok() },
    });
    stubLocation();

    await runWorker(recoverAppSnapshotSaga, recoverSnapshotAction(APP_ID, SNAPSHOT_ID, SNAPSHOT_TIME, true));

    expect(api.calls()[0].url).toBe(ARCHIVE_DSL_URL);
  });

  test("a refused save of the dsl does not reload the page", async () => {
    stubApi({
      get: { [DSL_URL]: dslAnswer },
      post: { "/application/history-snapshots": ok() },
      put: { [`/applications/${APP_ID}`]: refused },
    });
    const location = stubLocation();

    await runWorker(recoverAppSnapshotSaga, recoverSnapshotAction(APP_ID, SNAPSHOT_ID, SNAPSHOT_TIME));

    expect(location.reloaded).toEqual([]);
    expect(messageInstance.error).toHaveBeenCalledWith(trans("api.recoverFailed"));
  });

  test("a snapshot that cannot be read shows the recover failure, records and saves nothing", async () => {
    const api = stubApi({ get: { [DSL_URL]: refused } });
    const location = stubLocation();

    await runWorker(recoverAppSnapshotSaga, recoverSnapshotAction(APP_ID, SNAPSHOT_ID, SNAPSHOT_TIME));

    expect(api.calls()).toHaveLength(1);
    expect(location.reloaded).toEqual([]);
    expect(messageInstance.error).toHaveBeenCalledWith(trans("api.recoverFailed"));
  });
});

describe("the watchers of appSnapshotSagas", () => {
  test("create, list and dsl actions reach their sagas, and the real reducers end the flags", async () => {
    stubApi({
      post: { "/application/history-snapshots": ok() },
      get: { [SNAPSHOTS_URL]: ok({ count: 1, list: [snapshot("a")] }), [DSL_URL]: ok({ applicationsDsl: DSL, moduleDSL: {} }) },
    });
    const { store } = createTestStore({ sagas: [appSnapshotSagas] });
    const onDsl = jest.fn();

    store.dispatch(createSnapshotAction({ applicationId: APP_ID, dsl: DSL, context: { operations: [] } }));
    store.dispatch(fetchSnapshotsAction({ applicationId: APP_ID, archived: false, page: 1, size: 5 } as any));
    store.dispatch(fetchSnapshotDslAction(APP_ID, SNAPSHOT_ID, false, onDsl));
    expect(store.getState().ui.appSnapshot.snapshotCreating).toBe(true);
    await settle();

    expect(store.getState().ui.appSnapshot.snapshotCreating).toBe(false);
    expect(appSnapshotsSelector(store.getState())).toHaveLength(1);
    expect(onDsl).toHaveBeenCalledTimes(1);
  });

  test("the recover action reaches the recover saga", async () => {
    const api = stubApi({
      get: { [DSL_URL]: ok({ applicationsDsl: DSL, moduleDSL: {} }) },
      post: { "/application/history-snapshots": ok() },
      put: { [`/applications/${APP_ID}`]: ok() },
    });
    const location = stubLocation();
    const { store } = createTestStore({ sagas: [appSnapshotSagas] });

    store.dispatch(recoverSnapshotAction(APP_ID, SNAPSHOT_ID, SNAPSHOT_TIME));
    await settle();

    expect(api.calls()).toHaveLength(3);
    expect(location.reloaded).toHaveLength(1);
  });
});
