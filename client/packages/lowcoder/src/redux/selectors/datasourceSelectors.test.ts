import { ReduxActionTypes } from "constants/reduxActionConstants";
import { datasourceRequest } from "api/datasourceFailureFixtures";
import { initialAppState } from "test/pageHarness.test.helpers";
import { reduceAll } from "redux/reduxTestHarness.test.helpers";
import {
  getDataSource,
  getDataSourceLoading,
  getDataSourcePermissionInfo,
  getDataSourceStructures,
  getDataSourceTypes,
  getDataSourceTypesMap,
  getIsDataSourceTypesFetched,
} from "./datasourceSelectors";

test("on the initial state everything is empty and the types are not fetched", () => {
  const state = initialAppState();

  expect(getDataSource(state)).toEqual([]);
  expect(getDataSourceLoading(state)).toBe(false);
  expect(getDataSourceTypes(state)).toEqual([]);
  expect(getIsDataSourceTypesFetched(state)).toBe(false);
  expect(getDataSourceTypesMap(state)).toEqual({});
  expect(getDataSourceStructures(state)).toEqual({});
  expect(getDataSourcePermissionInfo(state)).toEqual({});
});

test("the list and its loading flag follow the fetch", () => {
  const info = { datasource: { ...datasourceRequest(), id: "a" }, edit: true };
  const fetching = reduceAll([{ type: ReduxActionTypes.FETCH_DATASOURCE_INIT }]);
  const done = reduceAll([{ type: ReduxActionTypes.FETCH_DATASOURCE_SUCCESS, payload: [info] }], fetching);

  expect(getDataSourceLoading(fetching)).toBe(true);
  expect(getDataSource(done)).toEqual([info]);
  expect(getDataSourceLoading(done)).toBe(false);
});

test("the types map is indexed by id and leaves out the types without an id", () => {
  const state = reduceAll([{ type: ReduxActionTypes.FETCH_DATA_SOURCE_TYPES_SUCCESS, payload: [{ id: "mysql", name: "MySQL" }, { id: "", name: "unnamed" }, { name: "no id" }] }]);

  expect(getIsDataSourceTypesFetched(state)).toBe(true);
  expect(getDataSourceTypes(state)).toHaveLength(3);
  expect(getDataSourceTypesMap(state)).toEqual({ mysql: { id: "mysql", name: "MySQL" } });
});

test("structures and permission info are read as stored", () => {
  const state = reduceAll([
    { type: ReduxActionTypes.FETCH_DATASOURCE_STRUCTURE_SUCCESS, payload: { d1: [{ name: "users" }] } },
    { type: ReduxActionTypes.FETCH_DATASOURCE_PERMISSION_SUCCESS, payload: { datasourceId: "d1", data: { orgName: "o" } } },
  ]);

  expect(getDataSourceStructures(state)).toEqual({ d1: [{ name: "users" }] });
  expect(getDataSourcePermissionInfo(state)).toEqual({ d1: { orgName: "o" } });
});
