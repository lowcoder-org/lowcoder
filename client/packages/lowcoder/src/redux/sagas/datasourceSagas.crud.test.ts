import { messageInstance } from "lowcoder-design/src/components/GlobalInstances";
import { DatasourceInfo } from "api/datasourceApi";
import { datasourceRequest } from "api/datasourceFailureFixtures";
import {
  createDatasource,
  deleteDatasource,
  fetchDatasource,
  fetchDatasourceStructure,
  updateDatasource,
} from "redux/reduxActions/datasourceActions";
import { getDataSource, getDataSourceLoading, getDataSourceStructures } from "redux/selectors/datasourceSelectors";
import { axiosError, failure, stubApi } from "test/httpBoundary.test.helpers";
import { createTestStore } from "test/pageHarness.test.helpers";
import { settle, spyOnLog } from "redux/reduxTestHarness.test.helpers";
import { datasourceSagas } from "./datasourceSagas";

jest.mock("lowcoder-design/src/components/GlobalInstances", () => ({
  messageInstance: { open: jest.fn(), destroy: jest.fn(), error: jest.fn() },
  notificationInstance: {},
  modalInstance: {},
}));

const ORG_ID = "org";
const REFUSAL = "datasource refused";
const SERVER_REFUSES = 500;
const refused = { success: false, message: REFUSAL };
const ok = (data?: unknown) => ({ success: true, data });
const datasource = (id: string, name = `ds-${id}`) => ({ ...datasourceRequest(), id, name }) as any;
const info = (id: string, name?: string): DatasourceInfo => ({ datasource: datasource(id, name), edit: true });

let log: ReturnType<typeof spyOnLog>;
beforeEach(() => {
  log = spyOnLog(["error"]);
});

const start = (preloaded: Record<string, unknown> = {}) =>
  createTestStore({ sagas: [datasourceSagas], preloadedState: preloaded as any }).store;

describe("fetching the datasources of the organization", () => {
  test("the listing replaces the list, ends the loading state and reaches onSuccess", async () => {
    const api = stubApi({ get: { [`datasources/listByOrg?orgId=${ORG_ID}`]: ok([info("a"), info("b")]) } });
    const store = start();
    const onSuccess = jest.fn();

    store.dispatch(fetchDatasource({ organizationId: ORG_ID, onSuccess }));
    expect(getDataSourceLoading(store.getState())).toBe(true);
    await settle();

    expect(api.calls()).toHaveLength(1);
    expect(getDataSource(store.getState()).map((entry) => entry.datasource.id)).toEqual(["a", "b"]);
    expect(getDataSourceLoading(store.getState())).toBe(false);
    expect(onSuccess).toHaveBeenCalledWith([info("a"), info("b")]);
  });

  test("a listing without onSuccess still fills the list", async () => {
    stubApi({ get: { [`datasources/listByOrg?orgId=${ORG_ID}`]: ok([info("a")]) } });
    const store = start();

    store.dispatch(fetchDatasource({ organizationId: ORG_ID }));
    await settle();

    expect(getDataSource(store.getState())).toHaveLength(1);
  });

  test("a failure ends the loading state, keeps the list, shows the message and never calls onSuccess", async () => {
    stubApi({ get: { [`datasources/listByOrg?orgId=${ORG_ID}`]: failure(axiosError(SERVER_REFUSES, refused)) } });
    const store = start({ entities: { datasource: { data: [info("kept")], loadingStates: { fetchingDatasources: true } } } });
    const onSuccess = jest.fn();

    store.dispatch(fetchDatasource({ organizationId: ORG_ID, onSuccess }));
    await settle();

    expect(getDataSourceLoading(store.getState())).toBe(false);
    expect(getDataSource(store.getState())).toHaveLength(1);
    expect(onSuccess).not.toHaveBeenCalled();
    expect(messageInstance.error).toHaveBeenCalledWith(REFUSAL);
    expect(log.error.mock.calls[0][0]).toBe("fetch datasource error: ");
  });
});

describe("the structure of a datasource", () => {
  const url = "datasources/ds-1/structure?ignoreCache=true";

  test("the tables are stored under the datasource id and the cache is bypassed", async () => {
    const tables = [{ name: "users", columns: [] }];
    const api = stubApi({ get: { [url]: ok({ tables }) } });
    const store = start({ entities: { datasource: { structure: { other: [{ name: "kept" }] } } } });

    store.dispatch(fetchDatasourceStructure({ datasourceId: "ds-1" }));
    await settle();

    expect(api.calls()).toHaveLength(1);
    expect(getDataSourceStructures(store.getState())).toEqual({ other: [{ name: "kept" }], "ds-1": tables });
  });

  test("a refused answer stores nothing and shows the refusal", async () => {
    stubApi({ get: { [url]: refused } });
    const store = start();

    store.dispatch(fetchDatasourceStructure({ datasourceId: "ds-1" }));
    await settle();

    expect(getDataSourceStructures(store.getState())).toEqual({});
    expect(messageInstance.error).toHaveBeenCalledWith(REFUSAL);
    expect(log.error.mock.calls[0][0]).toBe("fetch datasource structure error: ");
  });
});

describe("creating, updating and deleting", () => {
  test("a created datasource is appended as editable and onSuccessCallback receives the response", async () => {
    const created = datasource("new");
    const api = stubApi({ post: { datasources: ok(created) } });
    const store = start({ entities: { datasource: { data: [info("a")] } } });
    const onSuccess = jest.fn();
    const onError = jest.fn();

    store.dispatch(createDatasource(datasourceRequest(), onSuccess, onError));
    await settle();

    expect(api.calls()[0]).toMatchObject({ method: "post", url: "datasources", body: datasourceRequest() });
    expect(getDataSource(store.getState())).toEqual([info("a"), { datasource: created, edit: true }]);
    expect(onSuccess.mock.calls[0][0].data).toEqual(ok(created));
    expect(onError).not.toHaveBeenCalled();
  });

  test("a refused creation calls onErrorCallback and leaves the list", async () => {
    stubApi({ post: { datasources: refused } });
    const store = start();
    const onSuccess = jest.fn();
    const onError = jest.fn();

    store.dispatch(createDatasource(datasourceRequest(), onSuccess, onError));
    await settle();

    expect(getDataSource(store.getState())).toEqual([]);
    expect(onSuccess).not.toHaveBeenCalled();
    expect(onError.mock.calls[0][0].message).toBe(REFUSAL);
    expect(messageInstance.error).toHaveBeenCalledWith(REFUSAL);
  });

  test("an update puts to the id of the request and replaces that entry only", async () => {
    const updated = datasource("ds-1", "renamed");
    const api = stubApi({ put: { "datasources/ds-1": ok(updated) } });
    const store = start({ entities: { datasource: { data: [info("ds-1"), info("b")] } } });
    const onSuccess = jest.fn();

    store.dispatch(updateDatasource({ ...datasourceRequest(), name: "renamed" }, onSuccess, jest.fn()));
    await settle();

    expect(api.calls()).toHaveLength(1);
    expect(getDataSource(store.getState()).map((entry) => entry.datasource.name)).toEqual(["renamed", "ds-b"]);
    expect(onSuccess).toHaveBeenCalledTimes(1);
  });

  test("a deletion that the server confirms removes the datasource", async () => {
    const api = stubApi({ delete: { "datasources/a": ok(datasource("a")) } });
    const store = start({ entities: { datasource: { data: [info("a"), info("b")] } } });

    store.dispatch(deleteDatasource({ datasourceId: "a" }));
    await settle();

    expect(api.calls()).toHaveLength(1);
    expect(getDataSource(store.getState()).map((entry) => entry.datasource.id)).toEqual(["b"]);
  });

  test("a confirmation without a datasource in it removes nothing", async () => {
    stubApi({ delete: { "datasources/a": ok(null) } });
    const store = start({ entities: { datasource: { data: [info("a")] } } });

    store.dispatch(deleteDatasource({ datasourceId: "a" }));
    await settle();

    expect(getDataSource(store.getState())).toHaveLength(1);
  });

  test("a refused deletion keeps the datasource and shows the refusal", async () => {
    stubApi({ delete: { "datasources/a": refused } });
    const store = start({ entities: { datasource: { data: [info("a")] } } });

    store.dispatch(deleteDatasource({ datasourceId: "a" }));
    await settle();

    expect(getDataSource(store.getState())).toHaveLength(1);
    expect(messageInstance.error).toHaveBeenCalledWith(REFUSAL);
    expect(log.error.mock.calls[0][0]).toBe("delete datasource error: ");
  });
});
