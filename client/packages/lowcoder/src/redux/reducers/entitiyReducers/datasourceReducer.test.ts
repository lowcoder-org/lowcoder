import { ReduxActionErrorTypes, ReduxActionTypes } from "constants/reduxActionConstants";
import { datasourceRequest } from "api/datasourceFailureFixtures";
import datasourceReducer, { DatasourceDataState } from "./datasourceReducer";

// The reducer's initial state is one shared module object that the permission handlers write into, so every call
// takes a deep copy: a test that mutates its state must not leave anything behind for another test.
const initial = () => JSON.parse(JSON.stringify(datasourceReducer(undefined, { type: "@@init" } as any))) as DatasourceDataState;
const reduce = (state: DatasourceDataState, type: string, payload?: unknown) => datasourceReducer(state, { type, payload } as any) as DatasourceDataState;
const datasource = (id: string, name = `ds-${id}`) => ({ ...datasourceRequest(), id, name }) as any;
const info = (id: string, name?: string) => ({ datasource: datasource(id, name), edit: false });
const permission = (permissionId: string, role = "viewer") => ({ permissionId, type: "USER", id: `u-${permissionId}`, name: permissionId, role }) as any;
const permissions = () => ({ orgName: "org", creatorId: "me", userPermissions: [permission("pu1"), permission("pu2")], groupPermissions: [permission("pg1")] });
const withPermissions = (): DatasourceDataState => ({ ...initial(), permissionInfo: { d1: permissions() as any } });
const snapshot = (state: DatasourceDataState) => JSON.parse(JSON.stringify(state));

describe("the initial state and the listing", () => {
  test("starts empty with nothing loading, and an unknown action returns the same state", () => {
    const state = initial();

    expect(state).toEqual({ data: [], structure: {}, permissionInfo: {}, loadingStates: { fetchingDatasources: false, fetchingStructure: false } });
    expect(reduce(state, ReduxActionTypes.FETCH_USER_INIT)).toBe(state);
  });

  test("a fetch marks the loading; its success replaces the list and ends it; its error ends it and keeps the list", () => {
    const fetching = reduce({ ...initial(), data: [info("old")] }, ReduxActionTypes.FETCH_DATASOURCE_INIT);
    expect(fetching.loadingStates.fetchingDatasources).toBe(true);

    const done = reduce(fetching, ReduxActionTypes.FETCH_DATASOURCE_SUCCESS, [info("a")]);
    expect(done.data.map((entry) => entry.datasource.id)).toEqual(["a"]);
    expect(done.loadingStates.fetchingDatasources).toBe(false);

    const failed = reduce(fetching, ReduxActionErrorTypes.FETCH_DATASOURCE_ERROR);
    expect(failed.data.map((entry) => entry.datasource.id)).toEqual(["old"]);
    expect(failed.loadingStates.fetchingDatasources).toBe(false);
  });

  test("an error of the by-app listing also empties the list", () => {
    const state = { ...initial(), data: [info("old")], loadingStates: { fetchingDatasources: true } };

    const next = reduce(state, ReduxActionErrorTypes.FETCH_DATASOURCE_BY_APP_ERROR);

    expect(next.data).toEqual([]);
    expect(next.loadingStates.fetchingDatasources).toBe(false);
  });

  test("structures are merged by datasource id", () => {
    const state = { ...initial(), structure: { d1: [{ name: "old" }] as any } };

    const next = reduce(state, ReduxActionTypes.FETCH_DATASOURCE_STRUCTURE_SUCCESS, { d2: [{ name: "new" }] });

    expect(Object.keys(next.structure)).toEqual(["d1", "d2"]);
  });
});

describe("create, update and delete", () => {
  test("a created datasource is appended as editable", () => {
    const next = reduce({ ...initial(), data: [info("a")] }, ReduxActionTypes.CREATE_DATASOURCE_SUCCESS, datasource("b"));

    expect(next.data.map((entry) => [entry.datasource.id, entry.edit])).toEqual([["a", false], ["b", true]]);
  });

  test("an update replaces the entry with the same id and makes it editable, leaving the others", () => {
    const next = reduce({ ...initial(), data: [info("a"), info("b")] }, ReduxActionTypes.UPDATE_DATASOURCE_SUCCESS, datasource("a", "renamed"));

    expect(next.data.map((entry) => [entry.datasource.name, entry.edit])).toEqual([["renamed", true], ["ds-b", false]]);
  });

  test("a deletion removes the entry with that id, and a payload without an id removes nothing", () => {
    const state = { ...initial(), data: [info("a"), info("b")] };

    expect(reduce(state, ReduxActionTypes.DELETE_DATASOURCE_SUCCESS, { datasourceId: "a" }).data.map((entry) => entry.datasource.id)).toEqual(["b"]);
    expect(reduce(state, ReduxActionTypes.DELETE_DATASOURCE_SUCCESS, {}).data).toHaveLength(2);
    expect(reduce(state, ReduxActionTypes.DELETE_DATASOURCE_SUCCESS, undefined).data).toHaveLength(2);
  });
});

describe("permissions", () => {
  test("a fetch stores the info under the datasource id and leaves the other datasources", () => {
    const state = { ...initial(), permissionInfo: { other: permissions() as any } };

    const next = reduce(state, ReduxActionTypes.FETCH_DATASOURCE_PERMISSION_SUCCESS, { datasourceId: "d1", data: permissions() });

    expect(Object.keys(next.permissionInfo)).toEqual(["other", "d1"]);
  });

  test("an update changes the role of the user permission or of the group permission with that id", () => {
    const next = reduce(withPermissions(), ReduxActionTypes.UPDATE_DATASOURCE_PERMISSION_SUCCESS, { datasourceId: "d1", permissionId: "pg1", role: "owner" });
    const nextUser = reduce(withPermissions(), ReduxActionTypes.UPDATE_DATASOURCE_PERMISSION_SUCCESS, { datasourceId: "d1", permissionId: "pu2", role: "owner" });

    expect(next.permissionInfo.d1.groupPermissions.map((p) => p.role)).toEqual(["owner"]);
    expect(next.permissionInfo.d1.userPermissions.map((p) => p.role)).toEqual(["viewer", "viewer"]);
    expect(nextUser.permissionInfo.d1.userPermissions.map((p) => p.role)).toEqual(["viewer", "owner"]);
  });

  test("a deletion removes the permission with that id from both lists", () => {
    const next = reduce(withPermissions(), ReduxActionTypes.DELETE_DATASOURCE_PERMISSION_SUCCESS, { datasourceId: "d1", permissionId: "pu1" });

    expect(next.permissionInfo.d1.userPermissions.map((p) => p.permissionId)).toEqual(["pu2"]);
    expect(next.permissionInfo.d1.groupPermissions).toHaveLength(1);
  });

  // COV-DEF-130: the permission reducers write into their previous state (plans/coverage-defects.md).
  // The fixtures are built outside the inverted bodies; the regular tests prove each action changes the state it is given.
  describe("COV-DEF-130 the previous state", () => {
    let fresh: DatasourceDataState;
    let loaded: DatasourceDataState;
    let freshBefore: DatasourceDataState;
    let loadedBefore: DatasourceDataState;
    beforeEach(() => {
      fresh = initial();
      loaded = withPermissions();
      freshBefore = snapshot(fresh);
      loadedBefore = snapshot(loaded);
    });

    test("the fixtures start without leftovers of an earlier test, and the actions do change their result", () => {
      expect(fresh.permissionInfo).toEqual({});
      expect(Object.keys(loaded.permissionInfo)).toEqual(["d1"]);
      expect(Object.keys(reduce(fresh, ReduxActionTypes.FETCH_DATASOURCE_PERMISSION_SUCCESS, { datasourceId: "d1", data: permissions() }).permissionInfo)).toEqual(["d1"]);
      expect(reduce(loaded, ReduxActionTypes.UPDATE_DATASOURCE_PERMISSION_SUCCESS, { datasourceId: "d1", permissionId: "pu1", role: "owner" }).permissionInfo.d1.userPermissions[0].role).toBe("owner");
      expect(reduce(withPermissions(), ReduxActionTypes.DELETE_DATASOURCE_PERMISSION_SUCCESS, { datasourceId: "d1", permissionId: "pu1" }).permissionInfo.d1.userPermissions).toHaveLength(1);
    });

    it.failing("a fetch leaves the permission map of the previous state unchanged (datasourceReducer.ts:132)", () => {
      reduce(fresh, ReduxActionTypes.FETCH_DATASOURCE_PERMISSION_SUCCESS, { datasourceId: "d1", data: permissions() });

      expect(snapshot(fresh)).toEqual(freshBefore);
    });

    it.failing("an update leaves the permissions of the previous state unchanged (datasourceReducer.ts:144-156)", () => {
      reduce(loaded, ReduxActionTypes.UPDATE_DATASOURCE_PERMISSION_SUCCESS, { datasourceId: "d1", permissionId: "pu1", role: "owner" });

      expect(snapshot(loaded)).toEqual(loadedBefore);
    });

    it.failing("a deletion leaves the permissions of the previous state unchanged (datasourceReducer.ts:166-172)", () => {
      reduce(loaded, ReduxActionTypes.DELETE_DATASOURCE_PERMISSION_SUCCESS, { datasourceId: "d1", permissionId: "pu1" });

      expect(snapshot(loaded)).toEqual(loadedBefore);
    });
  });
});

describe("a permission change for a datasource whose permissions are not loaded", () => {
  let state: DatasourceDataState;
  beforeEach(() => {
    state = initial();
  });

  test("the fixture is a state with no permissions that the reducer accepts for other datasources", () => {
    expect(state.permissionInfo).toEqual({});
    expect(Object.keys(reduce(state, ReduxActionTypes.FETCH_DATASOURCE_PERMISSION_SUCCESS, { datasourceId: "other", data: permissions() }).permissionInfo)).toEqual(["other"]);
  });

  // COV-DEF-134: the fallback `?? {}` is followed by `.map` of undefined lists, so the reducer throws (plans/coverage-defects.md)
  it.failing("COV-DEF-134 an update returns the state unchanged (datasourceReducer.ts:143-144)", () => {
    expect(reduce(state, ReduxActionTypes.UPDATE_DATASOURCE_PERMISSION_SUCCESS, { datasourceId: "unknown", permissionId: "p", role: "owner" }).permissionInfo).toEqual({});
  });

  it.failing("COV-DEF-134 a deletion returns the state unchanged (datasourceReducer.ts:165-166)", () => {
    expect(reduce(state, ReduxActionTypes.DELETE_DATASOURCE_PERMISSION_SUCCESS, { datasourceId: "unknown", permissionId: "p" }).permissionInfo).toEqual({});
  });
});
