import { messageInstance } from "lowcoder-design/src/components/GlobalInstances";
import { ReduxActionTypes } from "constants/reduxActionConstants";
import { createFolder, deleteFolder, fetchFolderElements, moveToFolder, updateFolder } from "redux/reduxActions/folderActions";
import { foldersSelector, folderElementsSelector, isFetchingFolderElements } from "redux/selectors/folderSelector";
import { axiosError, failure, stubApi } from "test/httpBoundary.test.helpers";
import { createTestStore } from "test/pageHarness.test.helpers";
import { appMeta, folderMeta, runWorker, settle, spyOnLog } from "redux/reduxTestHarness.test.helpers";
import {
  createFolderSaga,
  deleteFolderSaga,
  fetchFolderElementsSaga,
  folderSagas,
  moveToFolderSaga,
  updateFolderSaga,
} from "./folderSagas";

jest.mock("lowcoder-design/src/components/GlobalInstances", () => ({
  messageInstance: { open: jest.fn(), destroy: jest.fn(), error: jest.fn() },
  notificationInstance: {},
  modalInstance: {},
}));

const ORG_ID = "org-1";
const REFUSAL = "folder refused";
const SERVER_REFUSES = 500;
const refused = { success: false, message: REFUSAL };
const ok = (data?: unknown) => ({ success: true, data });

let log: ReturnType<typeof spyOnLog>;
beforeEach(() => {
  log = spyOnLog(["error"]);
});

describe("createFolderSaga", () => {
  const payload = { name: "Reports", orgId: ORG_ID, parentFolderId: "parent" };

  test("posts the folder, stores the created one in the list and in its parent, then calls onSuccessCallback with the response", async () => {
    const created = folderMeta("f-new", { name: "Reports", parentFolderId: "parent" });
    const api = stubApi({ post: { "/folders": ok(created) } });
    const onSuccess = jest.fn();
    const onError = jest.fn();

    const { state } = await runWorker(createFolderSaga, createFolder(payload, onSuccess, onError));

    expect(api.calls()[0]).toMatchObject({ method: "post", url: "/folders", body: payload });
    expect(foldersSelector(state)).toEqual([{ ...created, subFolders: [], subApplications: [] }]);
    expect(folderElementsSelector(state).parent).toEqual([created]);
    expect(onSuccess).toHaveBeenCalledTimes(1);
    expect(onSuccess.mock.calls[0][0].data).toEqual(ok(created));
    expect(onError).not.toHaveBeenCalled();
  });

  test("a refused creation calls onErrorCallback with the error, shows the message, logs it and stores nothing", async () => {
    stubApi({ post: { "/folders": refused } });
    const onSuccess = jest.fn();
    const onError = jest.fn();

    const { state, dispatched } = await runWorker(createFolderSaga, createFolder(payload, onSuccess, onError));

    expect(dispatched).toEqual([]);
    expect(foldersSelector(state)).toEqual([]);
    expect(onSuccess).not.toHaveBeenCalled();
    expect(onError).toHaveBeenCalledTimes(1);
    expect(onError.mock.calls[0][0].message).toBe(REFUSAL);
    expect(messageInstance.error).toHaveBeenCalledWith(REFUSAL);
    expect(log.error.mock.calls[0][0]).toBe("create folder error: ");
  });
});

describe("updateFolderSaga", () => {
  const payload = { id: "f1", name: "Renamed", parentFolderId: "" };

  test("puts the update and renames the folder in the list and in its parent", async () => {
    const renamed = folderMeta("f1", { name: "Renamed", parentFolderId: "" });
    const api = stubApi({ put: { "/folders": ok(renamed) } });

    const { state } = await runWorker(updateFolderSaga, updateFolder(payload), {
      ui: { folder: { folders: [folderMeta("f1")], folderElements: { "": [folderMeta("f1")] } } },
    });

    expect(api.calls()[0]).toMatchObject({ method: "put", url: "/folders", body: payload });
    expect(foldersSelector(state)[0].name).toBe("Renamed");
    expect(folderElementsSelector(state)[""][0]).toMatchObject({ folderId: "f1", name: "Renamed" });
  });

  test("a refused update keeps the old name and shows the refusal", async () => {
    stubApi({ put: { "/folders": refused } });

    const { state, dispatched } = await runWorker(updateFolderSaga, updateFolder(payload), {
      ui: { folder: { folders: [folderMeta("f1")], folderElements: { "": [folderMeta("f1")] } } },
    });

    expect(dispatched).toEqual([]);
    expect(foldersSelector(state)[0].name).toBe("folder-f1");
    expect(messageInstance.error).toHaveBeenCalledWith(REFUSAL);
    expect(log.error.mock.calls[0][0]).toBe("update folder error: ");
  });
});

describe("deleteFolderSaga", () => {
  const payload = { parentFolderId: "", folderId: "f1" };
  const loaded = { ui: { folder: { folders: [folderMeta("f1"), folderMeta("f2")], folderElements: { "": [folderMeta("f1"), folderMeta("f2")] } } } };

  test("deletes the folder on the server, removes it from the list and from its parent, then calls onSuccessCallback", async () => {
    const api = stubApi({ delete: { "/folders/f1": ok() } });
    const onSuccess = jest.fn();

    const { state, dispatched } = await runWorker(deleteFolderSaga, deleteFolder(payload, onSuccess, jest.fn()), loaded);

    expect(api.calls()).toHaveLength(1);
    expect(dispatched).toEqual([{ type: ReduxActionTypes.DELETE_FOLDER_SUCCESS, payload }]);
    expect(foldersSelector(state).map((folder) => folder.folderId)).toEqual(["f2"]);
    expect(folderElementsSelector(state)[""].map((element) => (element as any).folderId)).toEqual(["f2"]);
    expect(onSuccess).toHaveBeenCalledTimes(1);
  });

  test("a failure of the server (a 500 with a body goes through the real interceptor) calls onErrorCallback and keeps the folder", async () => {
    stubApi({ delete: { "/folders/f1": failure(axiosError(SERVER_REFUSES, refused)) } });
    const onSuccess = jest.fn();
    const onError = jest.fn();

    const { state } = await runWorker(deleteFolderSaga, deleteFolder(payload, onSuccess, onError), loaded);

    expect(onSuccess).not.toHaveBeenCalled();
    expect(onError).toHaveBeenCalledTimes(1);
    expect(onError.mock.calls[0][0].message).toBe(REFUSAL);
    expect(foldersSelector(state)).toHaveLength(2);
    expect(messageInstance.error).toHaveBeenCalledWith(REFUSAL);
  });
});

describe("moveToFolderSaga", () => {
  const app = appMeta("app-1");
  const target = folderMeta("target", { subApplications: [] });
  const loaded = () => ({ ui: { folder: { folderElements: { "": [app, { ...target, subApplications: [] as any[] }] } } } });

  test("moves with the target folder as a query parameter and an empty body", async () => {
    const api = stubApi({ put: { "/folders/move/app-1": ok() } });

    await runWorker(moveToFolderSaga, moveToFolder({ sourceFolderId: "", sourceId: "app-1", folderId: "target", moveFlag: false }, jest.fn(), jest.fn()), loaded());

    expect(api.calls()[0]).toMatchObject({ method: "put", url: "/folders/move/app-1", body: {}, params: { targetFolderId: "target" } });
  });

  test("without moveFlag the success is MOVE_TO_FOLDER_SUCCESS: the item leaves the source folder only", async () => {
    stubApi({ put: { "/folders/move/app-1": ok() } });
    const onSuccess = jest.fn();

    const { dispatched, state } = await runWorker(
      moveToFolderSaga,
      moveToFolder({ sourceFolderId: "", sourceId: "app-1", folderId: "target" }, onSuccess, jest.fn()),
      loaded()
    );

    expect(dispatched).toEqual([
      { type: ReduxActionTypes.MOVE_TO_FOLDER_SUCCESS, payload: { sourceFolderId: "", sourceId: "app-1", folderId: "target" } },
    ]);
    expect(folderElementsSelector(state)[""].map((element) => (element as any).applicationId ?? (element as any).folderId)).toEqual(["target"]);
    expect(onSuccess).toHaveBeenCalledTimes(1);
  });

  test("with moveFlag the success is MOVE_TO_FOLDER2_SUCCESS: the application is added to the target folder, and the flag is not in the payload", async () => {
    stubApi({ put: { "/folders/move/app-1": ok() } });

    const { dispatched, state } = await runWorker(
      moveToFolderSaga,
      moveToFolder({ sourceFolderId: "", sourceId: "app-1", folderId: "target", moveFlag: true }, jest.fn(), jest.fn()),
      loaded()
    );

    expect(dispatched).toEqual([
      { type: ReduxActionTypes.MOVE_TO_FOLDER2_SUCCESS, payload: { sourceFolderId: "", sourceId: "app-1", folderId: "target" } },
    ]);
    const movedInto = folderElementsSelector(state)[""].find((element) => (element as any).folderId === "target");
    expect((movedInto as any).subApplications).toEqual([app]);
  });

  test("a refused move calls onErrorCallback, shows the refusal and keeps the lists", async () => {
    stubApi({ put: { "/folders/move/app-1": refused } });
    const onError = jest.fn();

    const { dispatched, state } = await runWorker(
      moveToFolderSaga,
      moveToFolder({ sourceFolderId: "", sourceId: "app-1", folderId: "target", moveFlag: true }, jest.fn(), onError),
      loaded()
    );

    expect(dispatched).toEqual([]);
    expect(onError).toHaveBeenCalledTimes(1);
    expect(messageInstance.error).toHaveBeenCalledWith(REFUSAL);
    expect(folderElementsSelector(state)[""]).toHaveLength(2);
  });
});

describe("fetchFolderElementsSaga", () => {
  const nested = folderMeta("root-folder", { subFolders: [folderMeta("child", { parentFolderId: "root-folder" })] });
  const app = appMeta("app-1");

  test("for the root it also stores the flattened folder tree, and the elements under the empty parent id", async () => {
    const api = stubApi({ get: { "/folders/elements": ok([nested, app]) } });

    const { state, dispatched } = await runWorker(fetchFolderElementsSaga, fetchFolderElements({}), {
      ui: { folder: { loadingStatus: { isFetchingFolderElements: true } } },
    });

    expect(api.calls()[0]).toMatchObject({ method: "get", url: "/folders/elements", params: { id: undefined } });
    expect(dispatched.map((action) => action.type)).toEqual([
      ReduxActionTypes.FETCH_ALL_FOLDERS_SUCCESS,
      ReduxActionTypes.FETCH_FOLDER_ELEMENTS_SUCCESS,
    ]);
    expect(foldersSelector(state).map((folder) => folder.folderId)).toEqual(["root-folder", "child"]);
    expect(folderElementsSelector(state)[""]).toEqual([nested, app]);
    expect(isFetchingFolderElements(state)).toBe(false);
  });

  test("for a folder it stores only the elements of that folder and leaves the folder list alone", async () => {
    const api = stubApi({ get: { "/folders/elements": ok([app]) } });

    const { state, dispatched } = await runWorker(fetchFolderElementsSaga, fetchFolderElements({ folderId: "root-folder" }), {
      ui: { folder: { folders: [folderMeta("kept")] } },
    });

    expect(api.calls()[0].params).toEqual({ id: "root-folder" });
    expect(dispatched.map((action) => action.type)).toEqual([ReduxActionTypes.FETCH_FOLDER_ELEMENTS_SUCCESS]);
    expect(folderElementsSelector(state)["root-folder"]).toEqual([app]);
    expect(foldersSelector(state).map((folder) => folder.folderId)).toEqual(["kept"]);
  });

  test("a refused fetch ends the loading flag through the error action and shows the refusal", async () => {
    stubApi({ get: { "/folders/elements": refused } });

    const { state, dispatched } = await runWorker(fetchFolderElementsSaga, fetchFolderElements({}), {
      ui: { folder: { loadingStatus: { isFetchingFolderElements: true } } },
    });

    expect(dispatched).toEqual([{ type: "FETCH_FOLDER_ELEMENTS_ERROR" }]);
    expect(isFetchingFolderElements(state)).toBe(false);
    expect(messageInstance.error).toHaveBeenCalledWith(REFUSAL);
    expect(log.error.mock.calls[0][0]).toBe("fetch folder elements error: ");
  });
});

describe("the watchers of folderSagas", () => {
  test("each action starts its saga: a fetch fills the folder slice and a create adds to it", async () => {
    const created = folderMeta("f-new");
    stubApi({ get: { "/folders/elements": ok([folderMeta("f1")]) }, post: { "/folders": ok(created) } });
    const { store } = createTestStore({ sagas: [folderSagas] });

    store.dispatch(fetchFolderElements({}));
    await settle();
    expect(foldersSelector(store.getState()).map((folder) => folder.folderId)).toEqual(["f1"]);

    store.dispatch(createFolder({ name: "n", orgId: ORG_ID }, jest.fn(), jest.fn()));
    await settle();
    expect(foldersSelector(store.getState()).map((folder) => folder.folderId)).toEqual(["f-new", "f1"]);
  });

  test("update, delete and move are registered as well", async () => {
    const api = stubApi({
      put: { "/folders": ok(folderMeta("f1", { name: "Renamed" })), "/folders/move/app-1": ok() },
      delete: { "/folders/f2": ok() },
    });
    const { store } = createTestStore({
      sagas: [folderSagas],
      preloadedState: { ui: { folder: { folders: [folderMeta("f1"), folderMeta("f2")] } } },
    });

    store.dispatch(updateFolder({ id: "f1", name: "Renamed" }));
    store.dispatch(deleteFolder({ parentFolderId: "", folderId: "f2" }, jest.fn(), jest.fn()));
    store.dispatch(moveToFolder({ sourceFolderId: "", sourceId: "app-1", folderId: "f1" }, jest.fn(), jest.fn()));
    await settle();

    expect(api.calls().map((call) => `${call.method} ${call.url}`).sort()).toEqual([
      "delete /folders/f2",
      "put /folders",
      "put /folders/move/app-1",
    ]);
    expect(foldersSelector(store.getState())).toEqual([expect.objectContaining({ folderId: "f1", name: "Renamed" })]);
  });
});
