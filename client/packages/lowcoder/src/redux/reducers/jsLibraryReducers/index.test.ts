import { ReduxActionTypes } from "constants/reduxActionConstants";
import jsLibraryReducer, { JSLibraryState } from "./index";

const initial = () => jsLibraryReducer(undefined, { type: "@@init" } as any) as JSLibraryState;
const reduce = (state: JSLibraryState, type: string, payload?: unknown) => jsLibraryReducer(state, { type, payload } as any) as JSLibraryState;
const meta = (name: string, latestVersion = "1.0.0") => ({ name, latestVersion });

test("starts empty, and an unknown action returns the same state", () => {
  const state = initial();

  expect(state).toEqual({ recommends: [], meta: {} });
  expect(reduce(state, ReduxActionTypes.FETCH_USER_INIT)).toBe(state);
});

test("the metas are indexed by name, merged with the known ones, and a newer meta of the same name wins", () => {
  const state = { ...initial(), meta: { lodash: meta("lodash", "1.0.0"), dayjs: meta("dayjs") } };

  const next = reduce(state, ReduxActionTypes.FETCH_JS_LIB_METAS_SUCCESS, [meta("lodash", "2.0.0"), meta("moment")]);

  expect(Object.keys(next.meta).sort()).toEqual(["dayjs", "lodash", "moment"]);
  expect(next.meta.lodash.latestVersion).toBe("2.0.0");
  expect(state.meta.lodash.latestVersion).toBe("1.0.0");
});

test("the recommendations are replaced", () => {
  const state = { ...initial(), recommends: [{ ...meta("old"), downloadUrl: "u" }] };

  const next = reduce(state, ReduxActionTypes.FETCH_JS_LIB_RECOMMENDS_SUCCESS, [{ ...meta("new"), downloadUrl: "n" }]);

  expect(next.recommends.map((entry) => entry.name)).toEqual(["new"]);
});
