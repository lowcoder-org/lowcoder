import { ReduxActionTypes } from "constants/reduxActionConstants";
import { initialAppState } from "test/pageHarness.test.helpers";
import { reduceAll } from "redux/reduxTestHarness.test.helpers";
import { getQueryLibrary, getQueryLibraryDropdownInfo, getQueryLibraryRecords, getQueryLibraryRecordsDSL } from "./queryLibrarySelectors";

test("on the initial state all four maps are empty", () => {
  const state = initialAppState();

  expect([getQueryLibrary(state), getQueryLibraryDropdownInfo(state), getQueryLibraryRecordsDSL(state), getQueryLibraryRecords(state)]).toEqual([{}, {}, {}, {}]);
});

test("each selector reads its own map: the four maps hold different ids, so a swapped selector fails", () => {
  const state = reduceAll([
    { type: ReduxActionTypes.FETCH_QUERY_LIBRARY_BY_ORG_SUCCESS, payload: [{ id: "info-q", name: "one", libraryQueryDSL: {} }] },
    { type: ReduxActionTypes.FETCH_QUERY_LIBRARY_DROPDOWN_SUCCESS, payload: [{ libraryQueryMetaView: { id: "dropdown-q", name: "two" } }] },
    { type: ReduxActionTypes.FETCH_QUERY_LIBRARY_RECORD_DSL_SUCCESS, payload: { libraryQueryId: "dsl-q", libraryQueryRecordId: "dsl-r", dsl: { a: 1 } } },
    { type: ReduxActionTypes.FETCH_QUERY_LIBRARY_RECORD_SUCCESS, payload: [{ id: "record-r", libraryQueryId: "record-q" }] },
  ]);

  expect(Object.keys(getQueryLibrary(state))).toEqual(["info-q"]);
  expect(Object.keys(getQueryLibraryDropdownInfo(state))).toEqual(["dropdown-q"]);
  expect(getQueryLibraryRecordsDSL(state)).toEqual({ "dsl-q": { "dsl-r": { a: 1 } } });
  expect(Object.keys(getQueryLibraryRecords(state))).toEqual(["record-q"]);
  expect(Object.keys(getQueryLibraryRecords(state)["record-q"])).toEqual(["record-r"]);
});
