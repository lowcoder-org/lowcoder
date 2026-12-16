import { ReduxActionErrorTypes, ReduxActionTypes } from "constants/reduxActionConstants";
import { setSelectSnapshotId, setShowAppSnapshot } from "redux/reduxActions/appSnapshotActions";
import appSnapshotReducer, { AppSnapshotState } from "./appSnapshotReducer";

const initial = () => appSnapshotReducer(undefined, { type: "@@init" } as any) as AppSnapshotState;
const reduce = (state: AppSnapshotState, type: string, payload?: unknown) => appSnapshotReducer(state, { type, payload } as any) as AppSnapshotState;
const snapshot = (snapshotId: string) => ({ snapshotId, context: { operations: [] }, userId: "u", userName: "n", userAvatar: "", createTime: 1 });

test("starts closed and idle, and an unknown action returns the same state", () => {
  const state = initial();

  expect(state).toEqual({
    snapshotCreating: false,
    snapshotsFetching: false,
    appSnapshots: [],
    appSnapshotCount: 0,
    showAppSnapshot: false,
    snapshotDslFetching: false,
    selectedSnapshotId: "",
    isSelectedSnapshotIdArchived: false,
  });
  expect(reduce(state, ReduxActionTypes.FETCH_USER_INIT)).toBe(state);
});

test("the panel is shown and hidden by SET_SHOW_APP_SNAPSHOT", () => {
  const shown = appSnapshotReducer(initial(), setShowAppSnapshot(true) as any) as AppSnapshotState;

  expect(shown.showAppSnapshot).toBe(true);
  expect((appSnapshotReducer(shown, setShowAppSnapshot(false) as any) as AppSnapshotState).showAppSnapshot).toBe(false);
});

test("selecting a snapshot stores its id and whether it is archived", () => {
  const live = appSnapshotReducer(initial(), setSelectSnapshotId("s1") as any) as AppSnapshotState;
  const archived = appSnapshotReducer(live, setSelectSnapshotId("s2", true) as any) as AppSnapshotState;

  expect(live).toMatchObject({ selectedSnapshotId: "s1", isSelectedSnapshotIdArchived: undefined });
  expect(archived).toMatchObject({ selectedSnapshotId: "s2", isSelectedSnapshotIdArchived: true });
});

test("creating a snapshot marks the flag; its success and its error clear it", () => {
  const creating = reduce(initial(), ReduxActionTypes.CREATE_APP_SNAPSHOT);

  expect(creating.snapshotCreating).toBe(true);
  expect(reduce(creating, ReduxActionTypes.CREATE_APP_SNAPSHOT_SUCCESS).snapshotCreating).toBe(false);
  expect(reduce(creating, ReduxActionErrorTypes.CREATE_APP_SNAPSHOT_ERROR).snapshotCreating).toBe(false);
});

test("fetching the list marks the flag; the success stores the list and the count; the error only clears the flag", () => {
  const fetching = reduce(initial(), ReduxActionTypes.FETCH_APP_SNAPSHOTS);
  expect(fetching.snapshotsFetching).toBe(true);

  const done = reduce(fetching, ReduxActionTypes.FETCH_APP_SNAPSHOTS_SUCCESS, { count: 7, list: [snapshot("a")] });
  expect(done).toMatchObject({ snapshotsFetching: false, appSnapshotCount: 7 });
  expect(done.appSnapshots).toHaveLength(1);

  const failed = reduce({ ...done, snapshotsFetching: true }, ReduxActionErrorTypes.FETCH_APP_SNAPSHOTS_ERROR);
  expect(failed.snapshotsFetching).toBe(false);
  expect(failed.appSnapshots).toHaveLength(1);
});

test("fetching a snapshot dsl marks the flag and its success clears it", () => {
  const fetching = reduce(initial(), ReduxActionTypes.FETCH_APP_SNAPSHOT_DSL);

  expect(fetching.snapshotDslFetching).toBe(true);
  expect(reduce(fetching, ReduxActionTypes.FETCH_APP_SNAPSHOT_DSL_SUCCESS).snapshotDslFetching).toBe(false);
});

// COV-DEF-131: the error of the dsl fetch clears the creating flag instead of the dsl flag (plans/coverage-defects.md)
describe("COV-DEF-131 the error of the dsl fetch", () => {
  const fetching = reduce(initial(), ReduxActionTypes.FETCH_APP_SNAPSHOT_DSL);
  const failed = reduce(fetching, ReduxActionErrorTypes.FETCH_APP_SNAPSHOT_DSL_ERROR);

  test("the fixture is fetching, and the error action reaches the reducer without changing the state of an idle one", () => {
    expect(fetching.snapshotDslFetching).toBe(true);
    expect(failed).not.toBe(fetching);
    expect(failed.snapshotCreating).toBe(false);
  });

  it.failing("clears the dsl fetching flag (appSnapshotReducer.ts:59)", () => {
    expect(failed.snapshotDslFetching).toBe(false);
  });
});
