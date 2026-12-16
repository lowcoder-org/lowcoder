import { ReduxActionTypes } from "constants/reduxActionConstants";
import pluginReducer, { PluginDataState } from "./pluginReducer";

const initial = () => pluginReducer(undefined, { type: "@@init" } as any) as PluginDataState;

test("starts with no types fetched, and an unknown action returns the same state", () => {
  const state = initial();

  expect(state).toEqual({ data: [], isDataSourceTypesFetched: false });
  expect(pluginReducer(state, { type: ReduxActionTypes.FETCH_USER_INIT } as any)).toBe(state);
});

test("the types success replaces the list and marks the types as fetched", () => {
  const next = pluginReducer(initial(), { type: ReduxActionTypes.FETCH_DATA_SOURCE_TYPES_SUCCESS, payload: [{ id: "mysql" }] } as any);

  expect(next).toEqual({ data: [{ id: "mysql" }], isDataSourceTypesFetched: true });
});
