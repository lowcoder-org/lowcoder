import { messageInstance } from "lowcoder-design/src/components/GlobalInstances";
import { LibraryQuery } from "api/queryLibraryApi";
import {
  createQueryLibrary,
  createQueryLibraryRecord,
  deleteQueryLibrary,
  fetchQueryLibrary,
  fetchQueryLibraryDropdown,
  fetchQueryLibraryRecord,
  fetchQueryLibraryRecordDSL,
  updateQueryLibrary,
} from "redux/reduxActions/queryLibraryActions";
import {
  getQueryLibrary,
  getQueryLibraryDropdownInfo,
  getQueryLibraryRecords,
  getQueryLibraryRecordsDSL,
} from "redux/selectors/queryLibrarySelectors";
import { axiosError, failure, stubApi } from "test/httpBoundary.test.helpers";
import { createTestStore } from "test/pageHarness.test.helpers";
import { settle, spyOnLog } from "redux/reduxTestHarness.test.helpers";
import { queryLibrarySagas } from "./queryLibrarySagas";

jest.mock("lowcoder-design/src/components/GlobalInstances", () => ({
  messageInstance: { open: jest.fn(), destroy: jest.fn(), error: jest.fn() },
  notificationInstance: {},
  modalInstance: {},
}));

const REFUSAL = "library refused";
const SERVER_REFUSES = 500;
const refused = { success: false, message: REFUSAL };
const ok = (data?: unknown) => ({ success: true, data });
const query = (id: string, name = `query-${id}`): LibraryQuery => ({ id, name, libraryQueryDSL: { query: { id } } });
const record = (id: string, libraryQueryId: string) => ({
  id,
  libraryQueryId,
  tag: "v1",
  commitMessage: "",
  createTime: 1,
  creatorName: "me",
  datasourceType: "mysql",
});

let log: ReturnType<typeof spyOnLog>;
beforeEach(() => {
  log = spyOnLog(["error"]);
});

function startQueryLibrary(preloadedState = {}) {
  return createTestStore({ sagas: [queryLibrarySagas], preloadedState }).store;
}

describe("fetching the library", () => {
  test("the queries of the organization are indexed by id", async () => {
    const api = stubApi({ get: { "/library-queries/listByOrg": ok([query("q1"), query("q2")]) } });
    const store = startQueryLibrary();

    store.dispatch(fetchQueryLibrary());
    await settle();

    expect(api.calls()).toHaveLength(1);
    expect(getQueryLibrary(store.getState())).toEqual({ q1: query("q1"), q2: query("q2") });
  });

  test("a refused listing shows the refusal and keeps the earlier queries", async () => {
    stubApi({ get: { "/library-queries/listByOrg": refused } });
    const store = startQueryLibrary({ entities: { queryLibrary: { queryLibraryInfo: { q0: query("q0") } } } });

    store.dispatch(fetchQueryLibrary());
    await settle();

    expect(messageInstance.error).toHaveBeenCalledWith(REFUSAL);
    expect(log.error.mock.calls[0][0]).toBe("fetch query library error: ");
    expect(Object.keys(getQueryLibrary(store.getState()))).toEqual(["q0"]);
  });

  test("the dropdown infos are indexed by the id of their query, and a refusal shows the message", async () => {
    const info = { libraryQueryMetaView: { id: "q1", name: "one" }, recordMetaViewList: [] };
    stubApi({ get: { "/library-queries/dropDownList": ok([info]) } });
    const store = startQueryLibrary();

    store.dispatch(fetchQueryLibraryDropdown());
    await settle();

    expect(getQueryLibraryDropdownInfo(store.getState())).toEqual({ q1: info });
  });

  test("a refused dropdown listing shows the refusal and stores nothing", async () => {
    stubApi({ get: { "/library-queries/dropDownList": refused } });
    const store = startQueryLibrary();

    store.dispatch(fetchQueryLibraryDropdown());
    await settle();

    expect(getQueryLibraryDropdownInfo(store.getState())).toEqual({});
    expect(messageInstance.error).toHaveBeenCalledWith(REFUSAL);
    expect(log.error.mock.calls[0][0]).toBe("fetch query library dropdown error: ");
  });

  test("the dsl of a record is stored under its query and its record id", async () => {
    const url = "/library-query-records?libraryQueryId=q1&libraryQueryRecordId=r1";
    stubApi({ get: { [url]: ok({ query: { id: "q1" } }) } });
    const store = startQueryLibrary();

    store.dispatch(fetchQueryLibraryRecordDSL({ libraryQueryId: "q1", libraryQueryRecordId: "r1" }));
    await settle();

    expect(getQueryLibraryRecordsDSL(store.getState())).toEqual({ q1: { r1: { query: { id: "q1" } } } });
  });

  test("a failed dsl fetch calls the error callback with the error and shows the message", async () => {
    const url = "/library-query-records?libraryQueryId=q1&libraryQueryRecordId=r1";
    stubApi({ get: { [url]: failure(axiosError(SERVER_REFUSES, refused)) } });
    const store = startQueryLibrary();
    const onError = jest.fn();

    store.dispatch(fetchQueryLibraryRecordDSL({ libraryQueryId: "q1", libraryQueryRecordId: "r1", onErrorCallback: onError }));
    await settle();

    expect(onError).toHaveBeenCalledTimes(1);
    expect(onError.mock.calls[0][0].message).toBe(REFUSAL);
    expect(messageInstance.error).toHaveBeenCalledWith(REFUSAL);
    expect(getQueryLibraryRecordsDSL(store.getState())).toEqual({});
    expect(log.error.mock.calls[0][0]).toBe("fetch query library dsl by id error: ");
  });

  test("a failed dsl fetch without an error callback still shows the message", async () => {
    const url = "/library-query-records?libraryQueryId=q1&libraryQueryRecordId=r1";
    stubApi({ get: { [url]: refused } });
    const store = startQueryLibrary();

    store.dispatch(fetchQueryLibraryRecordDSL({ libraryQueryId: "q1", libraryQueryRecordId: "r1" }));
    await settle();

    expect(messageInstance.error).toHaveBeenCalledWith(REFUSAL);
  });

  test("the records of a query are stored under the query id of their first record", async () => {
    stubApi({ get: { "/library-query-records/listByLibraryQueryId?libraryQueryId=q1": ok([record("r1", "q1"), record("r2", "q1")]) } });
    const store = startQueryLibrary();

    store.dispatch(fetchQueryLibraryRecord({ libraryQueryId: "q1" }));
    await settle();

    expect(Object.keys(getQueryLibraryRecords(store.getState()).q1)).toEqual(["r1", "r2"]);
  });

  test("a refused record listing shows the refusal and stores nothing", async () => {
    stubApi({ get: { "/library-query-records/listByLibraryQueryId?libraryQueryId=q1": refused } });
    const store = startQueryLibrary();

    store.dispatch(fetchQueryLibraryRecord({ libraryQueryId: "q1" }));
    await settle();

    expect(getQueryLibraryRecords(store.getState())).toEqual({});
    expect(messageInstance.error).toHaveBeenCalledWith(REFUSAL);
    expect(log.error.mock.calls[0][0]).toBe("fetch query library records by id error: ");
  });
});

describe("creating, updating and deleting a query", () => {
  test("a created query is stored and onSuccessCallback receives the response", async () => {
    const created = query("q-new");
    const api = stubApi({ post: { "/library-queries": ok(created) } });
    const store = startQueryLibrary();
    const onSuccess = jest.fn();
    const onError = jest.fn();

    store.dispatch(createQueryLibrary({ name: created.name }, onSuccess, onError));
    await settle();

    expect(api.calls()[0]).toMatchObject({ method: "post", url: "/library-queries", body: { name: created.name } });
    expect(getQueryLibrary(store.getState())["q-new"]).toEqual(created);
    expect(onSuccess.mock.calls[0][0].data).toEqual(ok(created));
    expect(onError).not.toHaveBeenCalled();
  });

  test("a refused creation reports through onErrorCallback and logs the loggable error", async () => {
    stubApi({ post: { "/library-queries": refused } });
    const store = startQueryLibrary();
    const onSuccess = jest.fn();
    const onError = jest.fn();

    store.dispatch(createQueryLibrary({ name: "n" }, onSuccess, onError));
    await settle();

    expect(onSuccess).not.toHaveBeenCalled();
    expect(onError.mock.calls[0][0].message).toBe(REFUSAL);
    expect(messageInstance.error).toHaveBeenCalledWith(REFUSAL);
    expect(log.error.mock.calls[0]).toEqual(["create query library error: ", { message: REFUSAL }]);
  });

  test("an update puts the query and renames it in the library and in the dropdown", async () => {
    const api = stubApi({ put: { "/library-queries/q1": ok(true) } });
    const info = { libraryQueryMetaView: { id: "q1", name: "old" }, recordMetaViewList: [] };
    const store = startQueryLibrary({
      entities: { queryLibrary: { queryLibraryInfo: { q1: query("q1", "old") }, queryLibraryDropdownInfo: { q1: info } } },
    });

    store.dispatch(updateQueryLibrary(query("q1", "renamed")));
    await settle();

    expect(api.calls()[0]).toMatchObject({ method: "put", url: "/library-queries/q1", body: query("q1", "renamed") });
    expect(getQueryLibrary(store.getState()).q1.name).toBe("renamed");
    expect(getQueryLibraryDropdownInfo(store.getState()).q1.libraryQueryMetaView.name).toBe("renamed");
  });

  test("an update that carries an onSuccessCallback calls it with the response", async () => {
    stubApi({ put: { "/library-queries/q1": ok(true) } });
    const store = startQueryLibrary({ entities: { queryLibrary: { queryLibraryInfo: { q1: query("q1", "old") } } } });
    const onSuccess = jest.fn();

    store.dispatch({ ...updateQueryLibrary(query("q1", "renamed")), onSuccessCallback: onSuccess });
    await settle();

    expect(onSuccess).toHaveBeenCalledTimes(1);
    expect(onSuccess.mock.calls[0][0].data).toEqual(ok(true));
  });

  test("a refused update keeps the old name and shows the refusal", async () => {
    stubApi({ put: { "/library-queries/q1": refused } });
    const store = startQueryLibrary({ entities: { queryLibrary: { queryLibraryInfo: { q1: query("q1", "old") } } } });

    store.dispatch(updateQueryLibrary(query("q1", "renamed")));
    await settle();

    expect(getQueryLibrary(store.getState()).q1.name).toBe("old");
    expect(messageInstance.error).toHaveBeenCalledWith(REFUSAL);
    expect(log.error.mock.calls[0][0]).toBe("update library query error: ");
  });

  test("a deletion that the server confirms with true removes the query", async () => {
    const api = stubApi({ delete: { "/library-queries/q1": ok(true) } });
    const store = startQueryLibrary({ entities: { queryLibrary: { queryLibraryInfo: { q1: query("q1"), q2: query("q2") } } } });

    store.dispatch(deleteQueryLibrary({ queryLibraryId: "q1" }));
    await settle();

    expect(api.calls()).toHaveLength(1);
    expect(Object.keys(getQueryLibrary(store.getState()))).toEqual(["q2"]);
  });

  test("a successful answer without true removes nothing (the success action then carries no id)", async () => {
    stubApi({ delete: { "/library-queries/q1": ok(false) } });
    const store = startQueryLibrary({ entities: { queryLibrary: { queryLibraryInfo: { q1: query("q1") } } } });

    store.dispatch(deleteQueryLibrary({ queryLibraryId: "q1" }));
    await settle();

    expect(Object.keys(getQueryLibrary(store.getState()))).toEqual(["q1"]);
  });

  test("a refused deletion keeps the query and shows the refusal", async () => {
    stubApi({ delete: { "/library-queries/q1": refused } });
    const store = startQueryLibrary({ entities: { queryLibrary: { queryLibraryInfo: { q1: query("q1") } } } });

    store.dispatch(deleteQueryLibrary({ queryLibraryId: "q1" }));
    await settle();

    expect(Object.keys(getQueryLibrary(store.getState()))).toEqual(["q1"]);
    expect(messageInstance.error).toHaveBeenCalledWith(REFUSAL);
    expect(log.error.mock.calls[0][0]).toBe("delete query library error: ");
  });
});

describe("publishing a record", () => {
  const request = { tag: "v2", commitMessage: "second" };

  test("the published record is stored first among the records of its query and onSuccessCallback is called", async () => {
    const published = record("r-new", "q1");
    const api = stubApi({ post: { "/library-queries/q1/publish": ok(published) } });
    const store = startQueryLibrary({ entities: { queryLibrary: { queryLibraryRecords: { q1: { r1: record("r1", "q1") } } } } });
    const onSuccess = jest.fn();

    store.dispatch(createQueryLibraryRecord({ libraryQueryId: "q1", request, onSuccessCallback: onSuccess, onErrorCallback: jest.fn() }));
    await settle();

    expect(api.calls()[0]).toMatchObject({ method: "post", url: "/library-queries/q1/publish", body: request });
    expect(Object.keys(getQueryLibraryRecords(store.getState()).q1)).toEqual(["r-new", "r1"]);
    expect(onSuccess).toHaveBeenCalledTimes(1);
  });

  test("a refused publish calls onErrorCallback and shows the refusal", async () => {
    stubApi({ post: { "/library-queries/q1/publish": refused } });
    const store = startQueryLibrary();
    const onSuccess = jest.fn();
    const onError = jest.fn();

    store.dispatch(createQueryLibraryRecord({ libraryQueryId: "q1", request, onSuccessCallback: onSuccess, onErrorCallback: onError }));
    await settle();

    expect(onSuccess).not.toHaveBeenCalled();
    expect(onError.mock.calls[0][0].message).toBe(REFUSAL);
    expect(messageInstance.error).toHaveBeenCalledWith(REFUSAL);
    expect(getQueryLibraryRecords(store.getState())).toEqual({});
    expect(log.error.mock.calls[0][0]).toBe("create query library record error: ");
  });
});
