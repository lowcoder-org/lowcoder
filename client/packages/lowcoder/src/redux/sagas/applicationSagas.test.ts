import { messageInstance } from "lowcoder-design/src/components/GlobalInstances";
import { AppTypeEnum } from "constants/applicationConstants";
import { SERVER_ERROR_CODES } from "constants/apiConstants";
import { createMessage, ERROR_500 } from "constants/messages";
import { ReduxActionTypes } from "constants/reduxActionConstants";
import { APPLICATION_VIEW_URL } from "constants/routesURL";
import { PUBLIC_APP_ID } from "@lowcoder-ee/constants/publicApp";
import {
  createApplication,
  deleteApplication,
  deleteAppPermission,
  fetchAllApplications,
  fetchAllMarketplaceApps,
  fetchAllModules,
  fetchApplicationInfo,
  fetchApplicationPermissions,
  fetchApplicationRecycleList,
  fetchHomeData,
  fetchServerSettingsAction,
  publishApplication,
  recycleApplication,
  restoreApplication,
  setAppEditingState,
  updateAppMetaAction,
  updateAppPermission,
} from "redux/reduxActions/applicationActions";
import {
  currentApplication,
  getAppPermissionInfo,
  getHomeOrg,
  getServerSettings,
  getTemplateId,
  isApplicationCreating,
  isApplicationPublishing,
  isFetchHomeDataFinished,
  isFetchingAppDetail,
  marketplaceSelector,
  modulesSelector,
  normalAppListSelector,
  recycleListSelector,
} from "redux/selectors/applicationSelector";
import { folderElementsSelector } from "redux/selectors/folderSelector";
import { axiosError, failure, stubApi } from "test/httpBoundary.test.helpers";
import { createTestStore } from "test/pageHarness.test.helpers";
import { registerRestorer } from "test/teardown.test.helpers";
import { appMeta, runWorker, settle, spyOnLog } from "redux/reduxTestHarness.test.helpers";
import applicationSagas, {
  createApplicationSaga,
  deleteApplicationSaga,
  deleteApplicationPermission,
  fetchAllApplicationSaga,
  fetchAllModulesSaga,
  fetchApplicationDetailSaga,
  fetchApplicationPermissions as fetchApplicationPermissionsSaga,
  fetchHomeDataSaga,
  fetchServerSettingsSaga,
  publishApplicationSaga,
  updateApplicationMetaSaga,
  updateApplicationPermission,
} from "./applicationSagas";

jest.mock("lowcoder-design/src/components/GlobalInstances", () => ({
  messageInstance: { open: jest.fn(), destroy: jest.fn(), error: jest.fn(), success: jest.fn() },
  notificationInstance: {},
  modalInstance: {},
}));

const APP_ID = "app-1";
const ORG_ID = "org-1";
const REFUSAL = "application refused";
const SERVER_REFUSES = 500;
const SERVER_DOWN = 502;
const refused = { success: false, message: REFUSAL };
const ok = (data?: unknown) => ({ success: true, data });

let log: ReturnType<typeof spyOnLog>;
beforeEach(() => {
  log = spyOnLog(["error", "debug"]);
});

describe("the home data and the lists", () => {
  const organization = { id: ORG_ID, name: "Home", commonSettings: {}, createdBy: "me" };

  test("fetchHomeDataSaga stores the organization of the home answer and ends the loading", async () => {
    const api = stubApi({ get: { "/applications/home": ok({ homeApplicationViews: [], folderInfoViews: [], organization }) } });

    const { state } = await runWorker(fetchHomeDataSaga, fetchHomeData({}), { ui: { application: { loadingStatus: { isFetchingHomeData: true } } } });

    expect(api.calls()).toHaveLength(1);
    expect(getHomeOrg(state)).toEqual(organization);
    expect(isFetchHomeDataFinished(state)).toBe(true);
    expect(state.ui.application.loadingStatus.isFetchingHomeData).toBe(false);
  });

  test("a refused home answer ends the loading through the error action and logs at debug level", async () => {
    stubApi({ get: { "/applications/home": refused } });

    const { dispatched, state } = await runWorker(fetchHomeDataSaga, fetchHomeData({}), {
      ui: { application: { loadingStatus: { isFetchingHomeData: true } } },
    });

    expect(dispatched).toEqual([{ type: "FETCH_HOME_DATA_ERROR" }]);
    expect(isFetchHomeDataFinished(state)).toBe(true);
    expect(getHomeOrg(state)).toBeUndefined();
    expect(log.debug.mock.calls[0][0]).toBe("fetch home data error: ");
  });

  test("fetchAllApplicationSaga asks for the list without the container size and stores it", async () => {
    const api = stubApi({ get: { "/applications/list": ok([appMeta("a"), appMeta("b", { applicationStatus: "RECYCLED" })]) } });

    const { state } = await runWorker(fetchAllApplicationSaga, fetchAllApplications({}));

    expect(api.calls()[0].params).toEqual({ withContainerSize: false });
    expect(state.ui.application.applicationList.map((app) => app.applicationId)).toEqual(["a", "b"]);
    expect(normalAppListSelector(state).map((app) => app.applicationId)).toEqual(["a"]);
  });

  test("a refused application list shows the message and keeps the earlier list", async () => {
    stubApi({ get: { "/applications/list": failure(axiosError(SERVER_REFUSES, refused)) } });

    const { state } = await runWorker(fetchAllApplicationSaga, fetchAllApplications({}), {
      ui: { application: { applicationList: [appMeta("kept")] } },
    });

    expect(messageInstance.error).toHaveBeenCalledWith(REFUSAL);
    expect(state.ui.application.applicationList).toHaveLength(1);
  });

  test("fetchAllModulesSaga asks for the normal modules with their size and stores them", async () => {
    const api = stubApi({ get: { "/applications/list": ok([appMeta("m1", { applicationType: AppTypeEnum.Module })]) } });

    const { state } = await runWorker(fetchAllModulesSaga, fetchAllModules({}));

    expect(api.calls()[0].params).toEqual({ applicationType: AppTypeEnum.Module, applicationStatus: "NORMAL", withContainerSize: true });
    expect(modulesSelector(state).map((app) => app.applicationId)).toEqual(["m1"]);
  });

  test("a refused module list shows the message", async () => {
    stubApi({ get: { "/applications/list": refused } });

    const { state } = await runWorker(fetchAllModulesSaga, fetchAllModules({}));

    expect(messageInstance.error).toHaveBeenCalledWith(REFUSAL);
    expect(modulesSelector(state)).toEqual([]);
  });
});

describe("createApplicationSaga", () => {
  const payload = { applicationName: "New", applicationType: AppTypeEnum.Application, orgId: ORG_ID, folderId: "f1", onSuccess: jest.fn() };

  test("posts the application, announces the success and calls onSuccess with the created detail", async () => {
    const detail = { applicationInfoView: appMeta("created", { folderId: "f1" }), applicationDSL: {} };
    const onSuccess = jest.fn();
    const api = stubApi({ post: { "/applications": ok(detail) } });

    const { dispatched, state } = await runWorker(createApplicationSaga, createApplication({ ...payload, onSuccess }), {
      ui: { application: { loadingStatus: { isApplicationCreating: true } }, folder: { folderElements: { f1: [appMeta("older", { folderId: "f1" })] } } },
    });

    expect(api.calls()[0].body).toEqual({
      orgId: ORG_ID,
      name: "New",
      applicationType: AppTypeEnum.Application,
      editingApplicationDSL: {},
      folderId: "f1",
    });
    expect(dispatched).toEqual([{ type: ReduxActionTypes.CREATE_APPLICATION_SUCCESS, payload: detail }]);
    expect(onSuccess).toHaveBeenCalledWith(detail);
    expect(isApplicationCreating(state)).toBe(false);
    expect(folderElementsSelector(state).f1.map((element) => (element as any).applicationId)).toEqual(["created", "older"]);
  });

  test("a refused creation shows the message, ends the creating state and never calls onSuccess", async () => {
    stubApi({ post: { "/applications": refused } });
    const onSuccess = jest.fn();

    const { dispatched, state } = await runWorker(createApplicationSaga, createApplication({ ...payload, onSuccess }), {
      ui: { application: { loadingStatus: { isApplicationCreating: true } } },
    });

    expect(dispatched).toEqual([{ type: "CREATE_APPLICATION_ERROR" }]);
    expect(isApplicationCreating(state)).toBe(false);
    expect(onSuccess).not.toHaveBeenCalled();
    expect(messageInstance.error).toHaveBeenCalledWith(REFUSAL);
    expect(log.error).toHaveBeenCalledTimes(1);
  });
});

describe("deleteApplicationSaga", () => {
  test("deletes on the server, drops the application from the recycle bin and calls onSuccessCallback with the response", async () => {
    const api = stubApi({ delete: { [`/applications/${APP_ID}`]: ok(true) } });
    const onSuccess = jest.fn();

    const { state } = await runWorker(deleteApplicationSaga, deleteApplication({ applicationId: APP_ID }, onSuccess, jest.fn()), {
      ui: { application: { recycleList: [appMeta(APP_ID), appMeta("other")], loadingStatus: { deletingApplication: true } } },
    });

    expect(api.calls()).toHaveLength(1);
    expect(recycleListSelector(state).map((app) => app.applicationId)).toEqual(["other"]);
    expect(state.ui.application.loadingStatus.deletingApplication).toBe(false);
    expect(onSuccess.mock.calls[0][0].data).toEqual(ok(true));
  });

  test("deleting without callbacks works", async () => {
    stubApi({ delete: { [`/applications/${APP_ID}`]: ok(true) } });

    const { dispatched } = await runWorker(deleteApplicationSaga, deleteApplication({ applicationId: APP_ID }));

    expect(dispatched).toHaveLength(1);
  });

  test("a refused deletion dispatches the error with the error, ends the deleting state and calls onErrorCallback", async () => {
    stubApi({ delete: { [`/applications/${APP_ID}`]: refused } });
    const onSuccess = jest.fn();
    const onError = jest.fn();

    const { dispatched, state } = await runWorker(deleteApplicationSaga, deleteApplication({ applicationId: APP_ID }, onSuccess, onError), {
      ui: { application: { recycleList: [appMeta(APP_ID)], loadingStatus: { deletingApplication: true } } },
    });

    expect(dispatched).toHaveLength(1);
    expect(dispatched[0].type).toBe("DELETE_APPLICATION_ERROR");
    expect(dispatched[0].payload.message).toBe(REFUSAL);
    expect(state.ui.application.loadingStatus.deletingApplication).toBe(false);
    expect(recycleListSelector(state)).toHaveLength(1);
    expect(onSuccess).not.toHaveBeenCalled();
    expect(onError.mock.calls[0][0].message).toBe(REFUSAL);
  });

  test("a refused deletion without onErrorCallback does not throw", async () => {
    stubApi({ delete: { [`/applications/${APP_ID}`]: refused } });

    const { dispatched } = await runWorker(deleteApplicationSaga, deleteApplication({ applicationId: APP_ID }));

    expect(dispatched[0].type).toBe("DELETE_APPLICATION_ERROR");
  });
});

describe("updateApplicationMetaSaga", () => {
  const meta = { applicationId: APP_ID, name: "Renamed", folderId: "" };

  test("puts the new name and renames the application in the list and in the current application", async () => {
    const api = stubApi({ put: { [`/applications/${APP_ID}`]: ok() } });

    const { state } = await runWorker(updateApplicationMetaSaga, updateAppMetaAction(meta), {
      ui: { application: { applicationList: [appMeta(APP_ID), appMeta("b")], currentApplication: appMeta(APP_ID) } },
    });

    expect(api.calls()[0]).toMatchObject({ method: "put", url: `/applications/${APP_ID}`, body: { name: "Renamed", folderId: "" } });
    expect(state.ui.application.applicationList.map((app) => app.name)).toEqual(["Renamed", "name-b"]);
    expect(currentApplication(state)?.name).toBe("Renamed");
  });

  test("a refused rename changes nothing and logs the refusal", async () => {
    stubApi({ put: { [`/applications/${APP_ID}`]: refused } });

    const { dispatched } = await runWorker(updateApplicationMetaSaga, updateAppMetaAction(meta));

    expect(dispatched).toEqual([]);
    expect(log.error.mock.calls[0][0]).toBe("update application meta error: ");
  });
});

describe("publishApplicationSaga", () => {
  const request = { tag: "v1", commitMessage: "first" };
  const info = appMeta(APP_ID, { name: "Published", folderId: "f1", publishedVersion: "v1", lastPublishedTime: 5 });

  let opened: jest.SpyInstance;
  beforeEach(() => {
    opened = jest.spyOn(window, "open").mockImplementation(() => null);
    registerRestorer(() => opened.mockRestore());
  });

  test("posts the request, updates the meta from the answer, says so and opens the published view", async () => {
    const api = stubApi({ post: { [`/applications/${APP_ID}/publish`]: ok({ applicationInfoView: info }) } });

    const { dispatched, state } = await runWorker(publishApplicationSaga, publishApplication({ applicationId: APP_ID, request }), {
      ui: { application: { applicationList: [appMeta(APP_ID)], loadingStatus: { applicationPublishing: true } } },
    });

    expect(api.calls()[0]).toMatchObject({ method: "post", body: request });
    expect(dispatched.map((action) => action.type)).toEqual([
      ReduxActionTypes.PUBLISH_APPLICATION_SUCCESS,
      ReduxActionTypes.UPDATE_APPLICATION_META_SUCCESS,
    ]);
    expect(dispatched[1].payload).toEqual({
      applicationId: APP_ID,
      name: "Published",
      folderId: "f1",
      publishedVersion: "v1",
      lastPublishedTime: 5,
    });
    expect(state.ui.application.applicationList[0]).toMatchObject({ name: "Published", publishedVersion: "v1" });
    expect(isApplicationPublishing(state)).toBe(false);
    expect(messageInstance.success).toHaveBeenCalledTimes(1);
    expect(opened).toHaveBeenCalledWith(APPLICATION_VIEW_URL(APP_ID, "view"));
  });

  test("an answer without application info publishes without a meta update", async () => {
    stubApi({ post: { [`/applications/${APP_ID}/publish`]: ok(null) } });

    const { dispatched } = await runWorker(publishApplicationSaga, publishApplication({ applicationId: APP_ID, request }));

    expect(dispatched.map((action) => action.type)).toEqual([ReduxActionTypes.PUBLISH_APPLICATION_SUCCESS]);
    expect(opened).toHaveBeenCalledTimes(1);
  });

  test("a refused publish shows the message, ends the publishing state, opens nothing", async () => {
    stubApi({ post: { [`/applications/${APP_ID}/publish`]: refused } });

    const { dispatched, state } = await runWorker(publishApplicationSaga, publishApplication({ applicationId: APP_ID, request }), {
      ui: { application: { loadingStatus: { applicationPublishing: true } } },
    });

    expect(dispatched.map((action) => action.type)).toEqual(["PUBLISH_APPLICATION_ERROR"]);
    expect(isApplicationPublishing(state)).toBe(false);
    expect(messageInstance.error).toHaveBeenCalledWith(REFUSAL);
    expect(messageInstance.success).not.toHaveBeenCalled();
    expect(opened).not.toHaveBeenCalled();
    expect(log.error.mock.calls[0][0]).toBe("publish application error: ");
  });
});

describe("fetchApplicationDetailSaga", () => {
  const detail = (overrides: object = {}) => ({
    applicationInfoView: appMeta(APP_ID, { orgId: ORG_ID, applicationType: AppTypeEnum.Application }),
    applicationDSL: { ui: 1 },
    moduleDSL: { m: 1 },
    templateId: "tpl-1",
    ...overrides,
  });

  test.each([
    ["editing", `/applications/${APP_ID}`, ReduxActionTypes.FETCH_APP_EDITING_DETAIL_SUCCESS],
    ["published", `/applications/${APP_ID}/view`, ReduxActionTypes.FETCH_APP_PUBLISH_DETAIL_SUCCESS],
    ["view_marketplace", `/applications/${APP_ID}/view_marketplace`, ReduxActionTypes.FETCH_APP_PUBLISH_DETAIL_SUCCESS],
  ] as const)("a %s fetch reads %s and dispatches the matching success", async (type, url, successType) => {
    const api = stubApi({ get: { [url]: ok(detail()) } });
    const onSuccess = jest.fn();

    const { dispatched, state } = await runWorker(fetchApplicationDetailSaga, fetchApplicationInfo({ applicationId: APP_ID, type, onSuccess }), {
      ui: { application: { loadingStatus: { fetchingAppDetail: true } } },
    });

    expect(api.calls()).toHaveLength(1);
    expect(dispatched.map((action) => action.type)).toEqual([successType]);
    expect(onSuccess).toHaveBeenCalledWith({
      id: APP_ID,
      appType: AppTypeEnum.Application,
      dsl: { ui: 1 },
      moduleDsl: { m: 1 },
      orgCommonSettings: undefined,
    });
    expect(currentApplication(state)?.applicationId).toBe(APP_ID);
    expect(isFetchingAppDetail(state)).toBe(false);
    expect(getTemplateId(state)).toBe(type === "editing" ? undefined : "tpl-1");
  });

  test("an application without a type is reported to onSuccess as a module", async () => {
    stubApi({ get: { [`/applications/${APP_ID}`]: ok(detail({ applicationInfoView: appMeta(APP_ID, { applicationType: undefined }) })) } });
    const onSuccess = jest.fn();

    await runWorker(fetchApplicationDetailSaga, fetchApplicationInfo({ applicationId: APP_ID, type: "editing", onSuccess }));

    expect(onSuccess.mock.calls[0][0].appType).toBe(AppTypeEnum.Module);
  });

  test("a fetch without onSuccess still stores the application", async () => {
    stubApi({ get: { [`/applications/${APP_ID}`]: ok(detail()) } });

    const { state } = await runWorker(fetchApplicationDetailSaga, fetchApplicationInfo({ applicationId: APP_ID, type: "editing" }));

    expect(currentApplication(state)?.applicationId).toBe(APP_ID);
  });

  test("the public application is answered locally: no request, and the public detail is stored", async () => {
    const api = stubApi({});
    const onSuccess = jest.fn();

    const { dispatched, state } = await runWorker(
      fetchApplicationDetailSaga,
      fetchApplicationInfo({ applicationId: PUBLIC_APP_ID, type: "editing", onSuccess })
    );

    expect(api.calls()).toEqual([]);
    expect(dispatched.map((action) => action.type)).toEqual([ReduxActionTypes.FETCH_APP_EDITING_DETAIL_SUCCESS]);
    expect(currentApplication(state)?.applicationId).toBe(PUBLIC_APP_ID);
    expect(onSuccess.mock.calls[0][0].id).toBe(PUBLIC_APP_ID);
  });

  test("a refusal because of missing permission calls onError with the message, shows it and ends the loading", async () => {
    stubApi({
      get: { [`/applications/${APP_ID}`]: { success: false, code: SERVER_ERROR_CODES.NO_PERMISSION_TO_REQUEST_APP, message: REFUSAL } },
    });
    const onError = jest.fn();
    const onSuccess = jest.fn();

    const { dispatched, state } = await runWorker(
      fetchApplicationDetailSaga,
      fetchApplicationInfo({ applicationId: APP_ID, type: "editing", onError, onSuccess }),
      { ui: { application: { loadingStatus: { fetchingAppDetail: true } } } }
    );

    expect(onError).toHaveBeenCalledWith(REFUSAL);
    expect(onSuccess).not.toHaveBeenCalled();
    expect(dispatched).toEqual([{ type: "FETCH_APPLICATION_DETAIL_ERROR" }]);
    expect(messageInstance.error).toHaveBeenCalledWith(REFUSAL);
    expect(isFetchingAppDetail(state)).toBe(false);
  });

  test("any other refusal shows the message but does not call onError", async () => {
    stubApi({ get: { [`/applications/${APP_ID}`]: { success: false, code: 1, message: REFUSAL } } });
    const onError = jest.fn();

    const { dispatched } = await runWorker(fetchApplicationDetailSaga, fetchApplicationInfo({ applicationId: APP_ID, type: "editing", onError }));

    expect(onError).not.toHaveBeenCalled();
    expect(dispatched).toEqual([{ type: "FETCH_APPLICATION_DETAIL_ERROR" }]);
    expect(messageInstance.error).toHaveBeenCalledWith(REFUSAL);
  });

  test("a refusal for missing permission without onError does not throw", async () => {
    stubApi({
      get: { [`/applications/${APP_ID}`]: { success: false, code: SERVER_ERROR_CODES.NO_PERMISSION_TO_REQUEST_APP, message: REFUSAL } },
    });

    const { dispatched } = await runWorker(fetchApplicationDetailSaga, fetchApplicationInfo({ applicationId: APP_ID, type: "editing" }));

    expect(dispatched).toEqual([{ type: "FETCH_APPLICATION_DETAIL_ERROR" }]);
  });

  test("an answer with a status but no body ends in the error action and shows the text that belongs to that status", async () => {
    stubApi({ get: { [`/applications/${APP_ID}`]: failure(axiosError(SERVER_REFUSES, null)) } });

    const { dispatched } = await runWorker(fetchApplicationDetailSaga, fetchApplicationInfo({ applicationId: APP_ID, type: "editing" }));

    expect(dispatched).toEqual([{ type: "FETCH_APPLICATION_DETAIL_ERROR" }]);
    expect(messageInstance.error).toHaveBeenCalledTimes(1);
    expect(messageInstance.error).toHaveBeenCalledWith(createMessage(ERROR_500));
  });
});

describe("application permissions", () => {
  const permissionInfo = {
    orgName: "org",
    creatorId: "me",
    permissions: [{ permissionId: "p1", type: "USER", id: "u1", name: "u", role: "viewer" }, { permissionId: "p2", type: "USER", id: "u2", name: "v", role: "viewer" }],
    invitationCodes: [],
    publicToAll: false,
    publicToMarketplace: false,
  };

  test("fetchApplicationPermissions stores the permission info", async () => {
    const api = stubApi({ get: { [`/applications/${APP_ID}/permissions`]: ok(permissionInfo) } });

    const { state } = await runWorker(fetchApplicationPermissionsSaga, fetchApplicationPermissions({ applicationId: APP_ID }));

    expect(api.calls()).toHaveLength(1);
    expect(getAppPermissionInfo(state)).toEqual(permissionInfo);
  });

  test("a refused permission fetch is logged at debug level and stores nothing", async () => {
    stubApi({ get: { [`/applications/${APP_ID}/permissions`]: refused } });

    const { dispatched } = await runWorker(fetchApplicationPermissionsSaga, fetchApplicationPermissions({ applicationId: APP_ID }));

    expect(dispatched).toEqual([]);
    expect(log.debug).toHaveBeenCalledTimes(1);
  });

  test("updateApplicationPermission puts the role of one permission and changes only that one", async () => {
    const api = stubApi({ put: { [`/applications/${APP_ID}/permissions/p1`]: ok() } });

    const { state } = await runWorker(
      updateApplicationPermission,
      updateAppPermission({ applicationId: APP_ID, permissionId: "p1", role: "editor" }),
      { ui: { application: { appPermissionInfo: permissionInfo as any } } }
    );

    expect(api.calls()[0].body).toEqual({ role: "editor" });
    expect(getAppPermissionInfo(state)?.permissions.map((permission) => permission.role)).toEqual(["editor", "viewer"]);
  });

  test("a refused permission update shows the message", async () => {
    stubApi({ put: { [`/applications/${APP_ID}/permissions/p1`]: refused } });

    const { dispatched } = await runWorker(
      updateApplicationPermission,
      updateAppPermission({ applicationId: APP_ID, permissionId: "p1", role: "editor" })
    );

    expect(dispatched).toEqual([]);
    expect(messageInstance.error).toHaveBeenCalledWith(REFUSAL);
  });

  test("deleteApplicationPermission deletes one permission and removes it from the info", async () => {
    const api = stubApi({ delete: { [`/applications/${APP_ID}/permissions/p1`]: ok() } });

    const { state } = await runWorker(
      deleteApplicationPermission,
      deleteAppPermission({ applicationId: APP_ID, permissionId: "p1" }),
      { ui: { application: { appPermissionInfo: permissionInfo as any } } }
    );

    expect(api.calls()).toHaveLength(1);
    expect(getAppPermissionInfo(state)?.permissions.map((permission) => permission.permissionId)).toEqual(["p2"]);
  });

  test("a refused permission deletion keeps the permission and is logged at debug level", async () => {
    stubApi({ delete: { [`/applications/${APP_ID}/permissions/p1`]: refused } });

    const { state } = await runWorker(
      deleteApplicationPermission,
      deleteAppPermission({ applicationId: APP_ID, permissionId: "p1" }),
      { ui: { application: { appPermissionInfo: permissionInfo as any } } }
    );

    expect(getAppPermissionInfo(state)?.permissions).toHaveLength(2);
    expect(log.debug).toHaveBeenCalledTimes(1);
  });
});

describe("server settings", () => {
  test("the answer body is stored as the server settings", async () => {
    const settings = { success: true, data: { mode: "on" } };
    stubApi({ get: { "/serverSettings": settings } });

    const { state } = await runWorker(fetchServerSettingsSaga);

    expect(getServerSettings(state)).toEqual(settings);
  });

  test("an empty answer stores nothing", async () => {
    stubApi({ get: { "/serverSettings": null } });

    const { dispatched, state } = await runWorker(fetchServerSettingsSaga);

    expect(dispatched).toEqual([]);
    expect(getServerSettings(state)).toEqual({});
  });

  // COV-DEF-126: a refused answer (HTTP 500 with a body) is stored as the server settings (plans/coverage-defects.md)
  describe("COV-DEF-126 a refused answer", () => {
    let run: Awaited<ReturnType<typeof runWorker>>;
    let api: ReturnType<typeof stubApi>;
    beforeEach(async () => {
      api = stubApi({ get: { "/serverSettings": failure(axiosError(SERVER_REFUSES, refused)) } });
      run = await runWorker(fetchServerSettingsSaga);
    });

    // fix-agnostic: it holds whether the saga stores the refusal (today) or rejects it (after a fix)
    test("the request ran once and the saga settled", () => {
      expect(api.callsTo("get", "/serverSettings")).toHaveLength(1);
      expect(run.state).toBeDefined();
    });

    it.failing("is not stored as the server settings", () => {
      expect(getServerSettings(run.state)).toEqual({});
    });
  });

  test("a request that fails (a 502 rejects) shows the message and logs it at debug level", async () => {
    stubApi({ get: { "/serverSettings": failure(axiosError(SERVER_DOWN, refused)) } });

    const { dispatched } = await runWorker(fetchServerSettingsSaga);

    expect(dispatched).toEqual([]);
    expect(messageInstance.error).toHaveBeenCalledTimes(1);
    expect(log.debug.mock.calls[0][0]).toBe("fetch server settings error: ");
  });
});

describe("the watchers of applicationSagas", () => {
  const start = (preloadedState = {}) => createTestStore({ sagas: [applicationSagas], preloadedState }).store;

  test("recycling an application removes it from the list and from the home folder, and calls onSuccessCallback", async () => {
    const api = stubApi({ put: { [`/applications/recycle/${APP_ID}`]: ok(true) } });
    const store = start({
      ui: { application: { applicationList: [appMeta(APP_ID), appMeta("b")] }, folder: { folderElements: { "": [appMeta(APP_ID), appMeta("b")] } } },
    });
    const onSuccess = jest.fn();

    store.dispatch(recycleApplication({ folderId: "", applicationId: APP_ID }, onSuccess, jest.fn()));
    await settle();

    expect(api.calls()).toHaveLength(1);
    expect(store.getState().ui.application.applicationList.map((app) => app.applicationId)).toEqual(["b"]);
    expect(onSuccess).toHaveBeenCalledTimes(1);
    expect((folderElementsSelector(store.getState())[""] ?? []).map((element) => (element as any).applicationId)).toEqual(["b"]);
  });

  test("a refused recycle calls onErrorCallback, shows the message and keeps the list", async () => {
    stubApi({ put: { [`/applications/recycle/${APP_ID}`]: refused } });
    const store = start({ ui: { application: { applicationList: [appMeta(APP_ID)] } } });
    const onError = jest.fn();

    store.dispatch(recycleApplication({ folderId: "", applicationId: APP_ID }, jest.fn(), onError));
    await settle();

    expect(onError.mock.calls[0][0].message).toBe(REFUSAL);
    expect(messageInstance.error).toHaveBeenCalledWith(REFUSAL);
    expect(store.getState().ui.application.applicationList).toHaveLength(1);
    expect(log.debug.mock.calls[0][0]).toBe("recycle application error: ");
  });

  test("restoring an application takes it out of the recycle list", async () => {
    const api = stubApi({ put: { [`/applications/restore/${APP_ID}`]: ok(true) } });
    const store = start({ ui: { application: { recycleList: [appMeta(APP_ID), appMeta("b")] } } });
    const onSuccess = jest.fn();

    store.dispatch(restoreApplication({ applicationId: APP_ID }, onSuccess));
    await settle();

    expect(api.calls()).toHaveLength(1);
    expect(recycleListSelector(store.getState()).map((app) => app.applicationId)).toEqual(["b"]);
    expect(onSuccess).toHaveBeenCalledTimes(1);
  });

  test("a refused restore calls onErrorCallback, shows the message and keeps the application in the bin", async () => {
    stubApi({ put: { [`/applications/restore/${APP_ID}`]: refused } });
    const store = start({ ui: { application: { recycleList: [appMeta(APP_ID)] } } });
    const onError = jest.fn();
    const onSuccess = jest.fn();

    store.dispatch(restoreApplication({ applicationId: APP_ID }, onSuccess, onError));
    await settle();

    expect(onError.mock.calls[0][0].message).toBe(REFUSAL);
    expect(onSuccess).not.toHaveBeenCalled();
    expect(messageInstance.error).toHaveBeenCalledWith(REFUSAL);
    expect(recycleListSelector(store.getState())).toHaveLength(1);
    expect(log.debug.mock.calls[0][0]).toBe("restore application error: ");
  });

  test("a refused restore without onErrorCallback still shows the message", async () => {
    stubApi({ put: { [`/applications/restore/${APP_ID}`]: refused } });
    const store = start({ ui: { application: { recycleList: [appMeta(APP_ID)] } } });

    store.dispatch(restoreApplication({ applicationId: APP_ID }, jest.fn()));
    await settle();

    expect(messageInstance.error).toHaveBeenCalledWith(REFUSAL);
  });

  test("the recycle list and the marketplace are fetched and stored", async () => {
    stubApi({
      get: {
        "/applications/recycle/list": ok([appMeta("r1", { applicationStatus: "RECYCLED" })]),
        "/applications/marketplace-apps": ok([appMeta("mk1")]),
      },
    });
    const store = start();

    store.dispatch(fetchApplicationRecycleList());
    store.dispatch(fetchAllMarketplaceApps());
    await settle();

    expect(recycleListSelector(store.getState()).map((app) => app.applicationId)).toEqual(["r1"]);
    expect(marketplaceSelector(store.getState()).map((app) => app.applicationId)).toEqual(["mk1"]);
  });

  test("refused recycle list and marketplace listings show the message and store nothing", async () => {
    stubApi({ get: { "/applications/recycle/list": refused, "/applications/marketplace-apps": refused } });
    const store = start();

    store.dispatch(fetchApplicationRecycleList());
    store.dispatch(fetchAllMarketplaceApps());
    await settle();

    expect(messageInstance.error).toHaveBeenCalledTimes(2);
    expect(recycleListSelector(store.getState())).toEqual([]);
    expect(marketplaceSelector(store.getState())).toEqual([]);
    expect(log.debug.mock.calls.map((call) => call[0]).sort()).toEqual(["fetch application recycle list error: ", "fetch marketplace apps error: "]);
  });

  test("the editing state of an application is sent as editingFinished, and a failure is only logged", async () => {
    const api = stubApi({ put: { [`/applications/editState/${APP_ID}`]: ok() } });
    const store = start();

    store.dispatch(setAppEditingState({ applicationId: APP_ID, editingFinished: true }));
    await settle();

    expect(api.calls()[0]).toMatchObject({ method: "put", body: { editingFinished: true } });
  });

  test("a failed editing state request (a 502 rejects) is logged at debug level and shows nothing", async () => {
    stubApi({ put: { [`/applications/editState/${APP_ID}`]: failure(axiosError(SERVER_DOWN, refused)) } });
    const store = start();

    store.dispatch(setAppEditingState({ applicationId: APP_ID, editingFinished: false }));
    await settle();

    expect(log.debug.mock.calls[0][0]).toBe("set app editing state: ");
    expect(messageInstance.error).not.toHaveBeenCalled();
  });

  test("home data, permissions, server settings and the application list are wired to their sagas", async () => {
    stubApi({
      get: {
        "/applications/home": ok({ homeApplicationViews: [], folderInfoViews: [], organization: { id: ORG_ID, name: "Home" } }),
        [`/applications/${APP_ID}/permissions`]: ok({ permissions: [] }),
        "/serverSettings": { a: "b" },
        "/applications/list": ok([appMeta("x")]),
      },
    });
    const store = start();

    store.dispatch(fetchHomeData({}));
    store.dispatch(fetchApplicationPermissions({ applicationId: APP_ID }));
    store.dispatch(fetchServerSettingsAction());
    store.dispatch(fetchAllApplications({}));
    await settle();

    const state = store.getState();
    expect(getHomeOrg(state)?.id).toBe(ORG_ID);
    expect(getServerSettings(state)).toEqual({ a: "b" });
    expect(state.ui.application.applicationList.map((app) => app.applicationId)).toEqual(["x"]);
    expect(getAppPermissionInfo(state)?.permissions).toEqual([]);
  });

  test("rename, create, publish and the permission updates are wired to their sagas", async () => {
    const api = stubApi({
      put: { [`/applications/${APP_ID}`]: ok(), [`/applications/${APP_ID}/permissions/p1`]: ok() },
      delete: { [`/applications/${APP_ID}/permissions/p1`]: ok() },
      post: { [`/applications/${APP_ID}/publish`]: ok(null), "/applications": ok({ applicationInfoView: appMeta("c") }) },
    });
    const open = jest.spyOn(window, "open").mockImplementation(() => null);
    registerRestorer(() => open.mockRestore());
    const store = start({
      ui: {
        application: {
          applicationList: [appMeta(APP_ID)],
          appPermissionInfo: { permissions: [{ permissionId: "p1", role: "viewer" }] } as any,
        },
      },
    });
    const onCreated = jest.fn();

    store.dispatch(updateAppMetaAction({ applicationId: APP_ID, name: "n" }));
    store.dispatch(publishApplication({ applicationId: APP_ID, request: { tag: "t" } }));
    store.dispatch(createApplication({ applicationName: "c", applicationType: AppTypeEnum.Application, orgId: ORG_ID, onSuccess: onCreated }));
    store.dispatch(updateAppPermission({ applicationId: APP_ID, permissionId: "p1", role: "editor" }));
    await settle();
    expect(getAppPermissionInfo(store.getState())?.permissions[0].role).toBe("editor");
    expect(open).toHaveBeenCalledWith(APPLICATION_VIEW_URL(APP_ID, "view"));
    expect(onCreated).toHaveBeenCalledTimes(1);

    store.dispatch(deleteAppPermission({ applicationId: APP_ID, permissionId: "p1" }));
    await settle();
    expect(getAppPermissionInfo(store.getState())?.permissions).toEqual([]);
    expect(api.calls().map((call) => `${call.method} ${call.url}`).sort()).toEqual([
      `delete /applications/${APP_ID}/permissions/p1`,
      `post /applications`,
      `post /applications/${APP_ID}/publish`,
      `put /applications/${APP_ID}`,
      `put /applications/${APP_ID}/permissions/p1`,
    ]);
  });

  test("fetching the detail through the watcher and deleting an application reach their sagas", async () => {
    stubApi({
      get: { [`/applications/${APP_ID}`]: ok({ applicationInfoView: appMeta(APP_ID), applicationDSL: {} }) },
      delete: { [`/applications/${APP_ID}`]: ok(true) },
    });
    const store = start({ ui: { application: { recycleList: [appMeta(APP_ID)] } } });

    store.dispatch(fetchApplicationInfo({ applicationId: APP_ID, type: "editing" }));
    store.dispatch(deleteApplication({ applicationId: APP_ID }));
    await settle();

    expect(currentApplication(store.getState())?.applicationId).toBe(APP_ID);
    expect(recycleListSelector(store.getState())).toEqual([]);
  });

  test("fetching the modules goes through its watcher", async () => {
    stubApi({ get: { "/applications/list": ok([appMeta("m")]) } });
    const store = start();

    store.dispatch(fetchAllModules({}));
    await settle();

    expect(modulesSelector(store.getState()).map((app) => app.applicationId)).toEqual(["m"]);
  });
});
