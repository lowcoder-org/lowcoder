import { ReduxActionTypes } from "constants/reduxActionConstants";
import { initialAppState } from "test/pageHarness.test.helpers";
import { reduceAll } from "redux/reduxTestHarness.test.helpers";
import {
  appSnapshotCountSelector,
  appSnapshotsSelector,
  getSelectedAppSnapshot,
  isAppSnapshotDslFetching,
  isAppSnapshotsFetching,
  showAppSnapshotSelector,
} from "./appSnapshotSelector";

const snapshot = (snapshotId: string) => ({ snapshotId, context: { operations: [] }, userId: "u", userName: "n", userAvatar: "", createTime: 1 });
const listed = () =>
  reduceAll([{ type: ReduxActionTypes.FETCH_APP_SNAPSHOTS_SUCCESS, payload: { count: 9, list: [snapshot("s1"), snapshot("s2")] } }]);

test("on the initial state nothing is shown, listed, selected or fetching", () => {
  const state = initialAppState();

  expect(showAppSnapshotSelector(state)).toBe(false);
  expect(appSnapshotsSelector(state)).toEqual([]);
  expect(appSnapshotCountSelector(state)).toBe(0);
  expect(isAppSnapshotsFetching(state)).toBe(false);
  expect(isAppSnapshotDslFetching(state)).toBe(false);
  expect(getSelectedAppSnapshot(state)).toEqual({ selectedSnapshot: undefined, isArchivedSnapshot: false });
});

test("the list and the total count come from the fetched page, not from its length", () => {
  const state = listed();

  expect(appSnapshotsSelector(state).map((s) => s.snapshotId)).toEqual(["s1", "s2"]);
  expect(appSnapshotCountSelector(state)).toBe(9);
});

test("the selected snapshot is the listed one with the selected id, with the archived flag of the selection", () => {
  const state = reduceAll([{ type: ReduxActionTypes.SET_SELECT_SNAPSHOT_ID, payload: { snapshotId: "s2", archived: true } }], listed());

  expect(getSelectedAppSnapshot(state)).toEqual({ selectedSnapshot: snapshot("s2"), isArchivedSnapshot: true });
});

test("a selected id that is not listed selects no snapshot", () => {
  const state = reduceAll([{ type: ReduxActionTypes.SET_SELECT_SNAPSHOT_ID, payload: { snapshotId: "gone" } }], listed());

  expect(getSelectedAppSnapshot(state).selectedSnapshot).toBeUndefined();
});

test("the visibility and the fetching flags follow their actions", () => {
  const state = reduceAll([
    { type: ReduxActionTypes.SET_SHOW_APP_SNAPSHOT, payload: { show: true } },
    { type: ReduxActionTypes.FETCH_APP_SNAPSHOTS },
    { type: ReduxActionTypes.FETCH_APP_SNAPSHOT_DSL },
  ]);

  expect([showAppSnapshotSelector(state), isAppSnapshotsFetching(state), isAppSnapshotDslFetching(state)]).toEqual([true, true, true]);
});
