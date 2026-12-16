import { ReduxActionTypes } from "constants/reduxActionConstants";
import { initialAppState } from "test/pageHarness.test.helpers";
import { reduceAll } from "redux/reduxTestHarness.test.helpers";
import { jsLibrarySelector, recommendJSLibrarySelector } from "./jsLibrarySelector";

test("on the initial state there are no metas and no recommendations", () => {
  expect(jsLibrarySelector(initialAppState())).toEqual({});
  expect(recommendJSLibrarySelector(initialAppState())).toEqual([]);
});

test("the metas are read by library name, and the recommendations as a list", () => {
  const state = reduceAll([
    { type: ReduxActionTypes.FETCH_JS_LIB_METAS_SUCCESS, payload: [{ name: "lodash", latestVersion: "4" }] },
    { type: ReduxActionTypes.FETCH_JS_LIB_RECOMMENDS_SUCCESS, payload: [{ name: "moment", latestVersion: "2", downloadUrl: "u" }] },
  ]);

  expect(jsLibrarySelector(state).lodash.latestVersion).toBe("4");
  expect(recommendJSLibrarySelector(state).map((entry) => entry.name)).toEqual(["moment"]);
});
