import { messageInstance } from "lowcoder-design/src/components/GlobalInstances";
import { DatasourcePermissionInfo, DatasourceRole } from "api/datasourcePermissionApi";
import {
  deleteDatasourcePermission,
  fetchDatasourcePermissions,
  grantDatasourcePermission,
  updateDatasourcePermission,
} from "redux/reduxActions/datasourcePermissionActions";
import { getDataSourcePermissionInfo } from "redux/selectors/datasourceSelectors";
import { axiosError, failure, stubApi } from "test/httpBoundary.test.helpers";
import { createTestStore } from "test/pageHarness.test.helpers";
import { spyOnLog, until } from "redux/reduxTestHarness.test.helpers";
import { datasourcePermissionSagas } from "./datasourcePermissionSagas";

jest.mock("lowcoder-design/src/components/GlobalInstances", () => ({
  messageInstance: { open: jest.fn(), destroy: jest.fn(), error: jest.fn() },
  notificationInstance: {},
  modalInstance: {},
}));

const DATASOURCE_ID = "ds-1";
const REFUSAL = "permission refused";
const SERVER_REFUSES = 500;
const refused = { success: false, message: REFUSAL };
const ok = (data?: unknown) => ({ success: true, data });
const permission = (permissionId: string, role = "viewer") => ({ permissionId, type: "USER", id: `user-${permissionId}`, name: permissionId, role });

const permissionInfo = (): DatasourcePermissionInfo =>
  ({
    orgName: "org",
    creatorId: "creator",
    userPermissions: [permission("p-user", "viewer"), permission("p-other", "viewer")],
    groupPermissions: [permission("p-group", "viewer")],
  }) as unknown as DatasourcePermissionInfo;

/** The permission slice of a store that already holds the permissions of the datasource. */
function startWithPermissions() {
  return createTestStore({
    sagas: [datasourcePermissionSagas],
    preloadedState: { entities: { datasource: { permissionInfo: { [DATASOURCE_ID]: permissionInfo() } } } },
  }).store;
}

const errorShown = () => (messageInstance.error as jest.Mock).mock.calls.length > 0;
const roleOf = (store: ReturnType<typeof startWithPermissions>, permissionId: string) =>
  getDataSourcePermissionInfo(store.getState())[DATASOURCE_ID]?.userPermissions.find((item) => item.permissionId === permissionId)?.role;

let log: ReturnType<typeof spyOnLog>;
beforeEach(() => {
  log = spyOnLog(["error"]);
});

describe("fetching the permissions of a datasource", () => {
  test("the answer is stored under the id of the datasource", async () => {
    const api = stubApi({ get: { [`datasources/${DATASOURCE_ID}/permissions`]: ok(permissionInfo()) } });
    const { store } = createTestStore({ sagas: [datasourcePermissionSagas] });

    store.dispatch(fetchDatasourcePermissions({ datasourceId: DATASOURCE_ID }));
    await until(() => DATASOURCE_ID in getDataSourcePermissionInfo(store.getState()));

    expect(api.calls()).toHaveLength(1);
    expect(getDataSourcePermissionInfo(store.getState())).toEqual({ [DATASOURCE_ID]: permissionInfo() });
  });

  test("a failure of the server shows the message, logs it and stores nothing", async () => {
    stubApi({ get: { [`datasources/${DATASOURCE_ID}/permissions`]: failure(axiosError(SERVER_REFUSES, refused)) } });
    const { store } = createTestStore({ sagas: [datasourcePermissionSagas] });

    store.dispatch(fetchDatasourcePermissions({ datasourceId: DATASOURCE_ID }));
    await until(errorShown);

    expect(getDataSourcePermissionInfo(store.getState())).toEqual({});
    expect(messageInstance.error).toHaveBeenCalledWith(REFUSAL);
    expect(log.error.mock.calls[0][0]).toBe("fetch datasource permissions error: ");
  });
});

describe("granting a permission", () => {
  const grant = { datasourceId: DATASOURCE_ID, userIds: ["u1"], groupIds: [], role: DatasourceRole.Viewer };

  test("sends everything but the datasource id in the body, fetches the permissions again and calls onSuccessCallback", async () => {
    const api = stubApi({
      put: { [`datasources/${DATASOURCE_ID}/permissions`]: ok(true) },
      get: { [`datasources/${DATASOURCE_ID}/permissions`]: ok(permissionInfo()) },
    });
    const { store } = createTestStore({ sagas: [datasourcePermissionSagas] });
    const onSuccess = jest.fn();

    store.dispatch(grantDatasourcePermission(grant, onSuccess));
    await until(() => onSuccess.mock.calls.length > 0 && DATASOURCE_ID in getDataSourcePermissionInfo(store.getState()));

    expect(api.calls().map((call) => call.method)).toEqual(["put", "get"]);
    expect(api.calls()[0].body).toEqual({ userIds: ["u1"], groupIds: [], role: "viewer" });
    expect(getDataSourcePermissionInfo(store.getState())[DATASOURCE_ID]).toEqual(permissionInfo());
    expect(onSuccess).toHaveBeenCalledTimes(1);
  });

  test("a refused grant shows the message and neither fetches nor calls the callback", async () => {
    const api = stubApi({ put: { [`datasources/${DATASOURCE_ID}/permissions`]: refused } });
    const { store } = createTestStore({ sagas: [datasourcePermissionSagas] });
    const onSuccess = jest.fn();

    store.dispatch(grantDatasourcePermission(grant, onSuccess));
    await until(errorShown);

    expect(api.calls()).toHaveLength(1);
    expect(onSuccess).not.toHaveBeenCalled();
    expect(messageInstance.error).toHaveBeenCalledWith(REFUSAL);
    expect(log.error.mock.calls[0][0]).toBe("grant datasource permission error: ");
  });

  test("a refused grant calls the error callback that the action carries", async () => {
    stubApi({ put: { [`datasources/${DATASOURCE_ID}/permissions`]: refused } });
    const { store } = createTestStore({ sagas: [datasourcePermissionSagas] });
    const onError = jest.fn();

    store.dispatch({ ...grantDatasourcePermission(grant, jest.fn()), onErrorCallback: onError });
    await until(() => onError.mock.calls.length > 0);

    expect(onError).toHaveBeenCalledTimes(1);
    expect(onError.mock.calls[0][0].message).toBe(REFUSAL);
  });

  test("a refused grant without an error callback in the action does not throw", async () => {
    let puts = 0;
    stubApi({
      put: { [`datasources/${DATASOURCE_ID}/permissions`]: () => (++puts === 1 ? refused : ok(true)) },
      get: { [`datasources/${DATASOURCE_ID}/permissions`]: ok(permissionInfo()) },
    });
    const { store } = createTestStore({ sagas: [datasourcePermissionSagas] });
    const onSuccess = jest.fn();

    expect(() => store.dispatch(grantDatasourcePermission(grant, jest.fn()))).not.toThrow();
    await until(errorShown);

    expect(messageInstance.error).toHaveBeenCalledTimes(1);
    expect(log.error.mock.calls[0][0]).toBe("grant datasource permission error: ");

    // the same watcher still serves the next grant
    store.dispatch(grantDatasourcePermission(grant, onSuccess));
    await until(() => onSuccess.mock.calls.length > 0);
    expect(puts).toBe(2);
  });
});

describe("updating a permission", () => {
  const update = { datasourceId: DATASOURCE_ID, permissionId: "p-user", role: DatasourceRole.Owner };

  test("puts the new role (without the permission id in the body) and changes that permission in the store", async () => {
    const api = stubApi({ put: { "datasources/permissions/p-user": ok(true) } });
    const store = startWithPermissions();

    store.dispatch(updateDatasourcePermission(update));
    await until(() => roleOf(store, "p-user") === "owner");

    expect(api.calls()[0]).toMatchObject({ method: "put", body: { datasourceId: DATASOURCE_ID, role: "owner" } });
    const info = getDataSourcePermissionInfo(store.getState())[DATASOURCE_ID];
    expect(info.userPermissions.map((item) => [item.permissionId, item.role])).toEqual([["p-user", "owner"], ["p-other", "viewer"]]);
    expect(info.groupPermissions[0].role).toBe("viewer");
  });

  test("a refused update keeps the role and shows the refusal", async () => {
    stubApi({ put: { "datasources/permissions/p-user": refused } });
    const store = startWithPermissions();

    store.dispatch(updateDatasourcePermission(update));
    await until(errorShown);

    expect(getDataSourcePermissionInfo(store.getState())[DATASOURCE_ID].userPermissions[0].role).toBe("viewer");
    expect(messageInstance.error).toHaveBeenCalledWith(REFUSAL);
    expect(log.error.mock.calls[0][0]).toBe("update datasource permission error: ");
  });
});

describe("a worker that fails after the server answered", () => {
  // The failure is injected independently of any reducer defect: the success callback of the grant throws after the HTTP answer.
  // The saga catches it, shows its message and goes on serving the same watcher.
  test("a callback that throws after the answer is reported and does not stop the watcher", async () => {
    const api = stubApi({
      put: { [`datasources/${DATASOURCE_ID}/permissions`]: ok(true) },
      get: { [`datasources/${DATASOURCE_ID}/permissions`]: ok(permissionInfo()) },
    });
    const store = createTestStore({ sagas: [datasourcePermissionSagas] }).store;
    const grant = { datasourceId: DATASOURCE_ID, userIds: ["u1"], groupIds: [], role: DatasourceRole.Viewer };
    const broken = jest.fn(() => {
      throw new Error("callback broke");
    });

    store.dispatch(grantDatasourcePermission(grant, broken));
    await until(errorShown);

    expect(api.callsTo("put", `datasources/${DATASOURCE_ID}/permissions`)).toHaveLength(1);
    expect(messageInstance.error).toHaveBeenCalledWith("callback broke");
    expect(log.error.mock.calls[0][0]).toBe("grant datasource permission error: ");

    const onSuccess = jest.fn();
    store.dispatch(grantDatasourcePermission(grant, onSuccess));
    await until(() => onSuccess.mock.calls.length > 0);

    expect(api.callsTo("put", `datasources/${DATASOURCE_ID}/permissions`)).toHaveLength(2);
  });
});

describe("deleting a permission", () => {
  const removal = { datasourceId: DATASOURCE_ID, permissionId: "p-group" };

  test("deletes by permission id and removes that permission from the store", async () => {
    const api = stubApi({ delete: { "datasources/permissions/p-group": ok(true) } });
    const store = startWithPermissions();

    store.dispatch(deleteDatasourcePermission(removal));
    await until(() => getDataSourcePermissionInfo(store.getState())[DATASOURCE_ID].groupPermissions.length === 0);

    expect(api.calls()).toHaveLength(1);
    const info = getDataSourcePermissionInfo(store.getState())[DATASOURCE_ID];
    expect(info.groupPermissions).toEqual([]);
    expect(info.userPermissions).toHaveLength(2);
  });

  test("a refused deletion keeps the permission and shows the refusal", async () => {
    stubApi({ delete: { "datasources/permissions/p-group": refused } });
    const store = startWithPermissions();

    store.dispatch(deleteDatasourcePermission(removal));
    await until(errorShown);

    expect(getDataSourcePermissionInfo(store.getState())[DATASOURCE_ID].groupPermissions).toHaveLength(1);
    expect(messageInstance.error).toHaveBeenCalledWith(REFUSAL);
    expect(log.error.mock.calls[0][0]).toBe("delete datasource permission error: ");
  });
});
