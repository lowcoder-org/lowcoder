import { ReduxActionTypes } from "constants/reduxActionConstants";
import { LibraryQuery, LibraryQueryRecordMeta } from "api/queryLibraryApi";
import { queryLibraryReducer, QueryLibraryState } from "./queryLibraryReducer";

const initial = () => queryLibraryReducer(undefined, { type: "@@init" } as any) as QueryLibraryState;
const reduce = (state: QueryLibraryState, type: string, payload?: unknown) => queryLibraryReducer(state, { type, payload } as any) as QueryLibraryState;
const query = (id: string, name = `query-${id}`): LibraryQuery => ({ id, name, libraryQueryDSL: { id } });
const record = (id: string, libraryQueryId: string): LibraryQueryRecordMeta =>
  ({ id, libraryQueryId, tag: id, commitMessage: "", createTime: 1, creatorName: "me", datasourceType: "mysql" }) as LibraryQueryRecordMeta;
const dropdown = (id: string, name: string) => ({ libraryQueryMetaView: { id, name } as any, recordMetaViewList: [] });
const snapshot = (state: QueryLibraryState) => JSON.parse(JSON.stringify(state));

test("starts with four empty maps, and an unknown action returns the same state", () => {
  const state = initial();

  expect(state).toEqual({ queryLibraryInfo: {}, queryLibraryDropdownInfo: {}, queryLibraryRecordsDSL: {}, queryLibraryRecords: {} });
  expect(reduce(state, ReduxActionTypes.FETCH_USER_INIT)).toBe(state);
});

describe("fetching", () => {
  test("the queries of the organization replace the earlier ones, indexed by id", () => {
    const state = { ...initial(), queryLibraryInfo: { old: query("old") } };

    const next = reduce(state, ReduxActionTypes.FETCH_QUERY_LIBRARY_BY_ORG_SUCCESS, [query("a"), query("b")]);

    expect(Object.keys(next.queryLibraryInfo)).toEqual(["a", "b"]);
  });

  test("the dropdown infos replace the earlier ones, indexed by the id of the query meta", () => {
    const next = reduce(initial(), ReduxActionTypes.FETCH_QUERY_LIBRARY_DROPDOWN_SUCCESS, [dropdown("a", "A")]);

    expect(next.queryLibraryDropdownInfo.a.libraryQueryMetaView.name).toBe("A");
  });

  test("the dsl of a record is stored under its query and record, next to the dsl of other records", () => {
    const state = { ...initial(), queryLibraryRecordsDSL: { q1: { r0: { old: true } }, q2: { r9: { other: true } } } };

    const next = reduce(state, ReduxActionTypes.FETCH_QUERY_LIBRARY_RECORD_DSL_SUCCESS, { libraryQueryId: "q1", libraryQueryRecordId: "r1", dsl: { fresh: true } });

    expect(next.queryLibraryRecordsDSL).toEqual({ q1: { r0: { old: true }, r1: { fresh: true } }, q2: { r9: { other: true } } });
    expect(state.queryLibraryRecordsDSL.q1).toEqual({ r0: { old: true } });
  });

  test("the dsl of the first record of a query starts its map", () => {
    const next = reduce(initial(), ReduxActionTypes.FETCH_QUERY_LIBRARY_RECORD_DSL_SUCCESS, { libraryQueryId: "q1", libraryQueryRecordId: "r1", dsl: 1 });

    expect(next.queryLibraryRecordsDSL).toEqual({ q1: { r1: 1 } });
  });

  test("the records of a query are stored by id under the query id of the first record, replacing the earlier records of that query", () => {
    const state = { ...initial(), queryLibraryRecords: { q1: { old: record("old", "q1") }, q2: { keep: record("keep", "q2") } } };

    const next = reduce(state, ReduxActionTypes.FETCH_QUERY_LIBRARY_RECORD_SUCCESS, [record("r1", "q1"), record("r2", "q1")]);

    expect(Object.keys(next.queryLibraryRecords.q1)).toEqual(["r1", "r2"]);
    expect(Object.keys(next.queryLibraryRecords.q2)).toEqual(["keep"]);
  });

  test("an empty list of records changes no records", () => {
    const state = { ...initial(), queryLibraryRecords: { q1: { r1: record("r1", "q1") } } };

    expect(reduce(state, ReduxActionTypes.FETCH_QUERY_LIBRARY_RECORD_SUCCESS, []).queryLibraryRecords).toEqual(state.queryLibraryRecords);
  });
});

describe("creating a record", () => {
  test("a new record goes first among the records of its query", () => {
    const state = { ...initial(), queryLibraryRecords: { q1: { r1: record("r1", "q1") } } };

    const next = reduce(state, ReduxActionTypes.CREATE_QUERY_LIBRARY_RECORD_SUCCESS, record("r2", "q1"));

    expect(Object.keys(next.queryLibraryRecords.q1)).toEqual(["r2", "r1"]);
  });

  test("a new record of a query without records starts its map", () => {
    const next = reduce(initial(), ReduxActionTypes.CREATE_QUERY_LIBRARY_RECORD_SUCCESS, record("r1", "q1"));

    expect(Object.keys(next.queryLibraryRecords.q1)).toEqual(["r1"]);
  });

  test.each([[undefined], [{ id: "r1" }]])("a payload without a query id (%j) stores nothing", (payload) => {
    expect(reduce(initial(), ReduxActionTypes.CREATE_QUERY_LIBRARY_RECORD_SUCCESS, payload).queryLibraryRecords).toEqual({});
  });
});

describe("creating, updating and deleting a query", () => {
  test("a created query is added to the info map", () => {
    const next = reduce({ ...initial(), queryLibraryInfo: { a: query("a") } }, ReduxActionTypes.CREATE_QUERY_LIBRARY_SUCCESS, query("b"));

    expect(Object.keys(next.queryLibraryInfo)).toEqual(["a", "b"]);
  });

  // COV-DEF-129: CREATE_QUERY_LIBRARY_SUCCESS writes into the info map of its previous state (plans/coverage-defects.md)
  describe("COV-DEF-129 the previous state of a creation", () => {
    let state: QueryLibraryState;
    let before: QueryLibraryState;
    beforeEach(() => {
      state = { ...initial(), queryLibraryInfo: { a: query("a") } };
      before = snapshot(state);
    });

    test("the fixture holds one query and the creation adds the second to the result", () => {
      expect(Object.keys(state.queryLibraryInfo)).toEqual(["a"]);
      expect(Object.keys(reduce(state, ReduxActionTypes.CREATE_QUERY_LIBRARY_SUCCESS, query("b")).queryLibraryInfo)).toEqual(["a", "b"]);
    });

    it.failing("leaves the info map of the previous state unchanged (queryLibraryReducer.ts:114)", () => {
      reduce(state, ReduxActionTypes.CREATE_QUERY_LIBRARY_SUCCESS, query("b"));

      expect(snapshot(state)).toEqual(before);
    });
  });

  test("an update replaces the query and renames its dropdown entry only", () => {
    const state = {
      ...initial(),
      queryLibraryInfo: { a: query("a", "old"), b: query("b") },
      queryLibraryDropdownInfo: { a: dropdown("a", "old"), b: dropdown("b", "B") },
    };

    const next = reduce(state, ReduxActionTypes.UPDATE_QUERY_LIBRARY_SUCCESS, query("a", "renamed"));

    expect(next.queryLibraryInfo.a.name).toBe("renamed");
    expect(next.queryLibraryInfo.b.name).toBe("query-b");
    expect(next.queryLibraryDropdownInfo.a.libraryQueryMetaView.name).toBe("renamed");
    expect(next.queryLibraryDropdownInfo.b.libraryQueryMetaView.name).toBe("B");
  });

  test("an update of a query without a dropdown entry adds none", () => {
    const next = reduce({ ...initial(), queryLibraryInfo: { a: query("a") } }, ReduxActionTypes.UPDATE_QUERY_LIBRARY_SUCCESS, query("a", "renamed"));

    expect(next.queryLibraryDropdownInfo).toEqual({});
  });

  test("a deletion removes the query from the info map and leaves the other queries", () => {
    const state = { ...initial(), queryLibraryInfo: { a: query("a"), b: query("b") } };

    const next = reduce(state, ReduxActionTypes.DELETE_QUERY_LIBRARY_SUCCESS, { queryLibraryId: "a" });

    expect(Object.keys(next.queryLibraryInfo)).toEqual(["b"]);
    expect(Object.keys(state.queryLibraryInfo)).toEqual(["a", "b"]);
  });

  test.each([[{}], [undefined]])("a deletion payload without an id (%j) removes nothing", (payload) => {
    const state = { ...initial(), queryLibraryInfo: { a: query("a") } };

    expect(Object.keys(reduce(state, ReduxActionTypes.DELETE_QUERY_LIBRARY_SUCCESS, payload).queryLibraryInfo)).toEqual(["a"]);
  });
});
