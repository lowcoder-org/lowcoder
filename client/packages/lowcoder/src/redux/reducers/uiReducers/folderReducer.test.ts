import { ApplicationMeta, FolderMeta } from "constants/applicationConstants";
import { ReduxActionErrorTypes, ReduxActionTypes } from "constants/reduxActionConstants";
import { appMeta, folderMeta } from "redux/reduxTestHarness.test.helpers";
import { folderReducer, FolderReduxState } from "./folderReducer";

type Elements = FolderReduxState["folderElements"];

const stateOf = (folderElements: Elements = {}, folders: FolderMeta[] = []): FolderReduxState => ({
  folders,
  folderElements,
  loadingStatus: { isFetchingFolderElements: false },
});
const initial = () => folderReducer(undefined, { type: "@@init" } as any) as FolderReduxState;
const reduce = (state: FolderReduxState, type: string, payload?: unknown) => folderReducer(state, { type, payload } as any) as FolderReduxState;
const ids = (list: Array<ApplicationMeta | FolderMeta> | undefined) =>
  (list ?? []).map((element) => (element.folder ? element.folderId : element.applicationId));
/** A deep copy of a state, taken before the reducer runs: what the previous state must still equal afterwards. */
const snapshot = (state: FolderReduxState) => JSON.parse(JSON.stringify(state));

describe("the initial state and unknown actions", () => {
  test("starts with no folders, no elements and nothing loading", () => {
    expect(initial()).toEqual({ folders: [], folderElements: {}, loadingStatus: { isFetchingFolderElements: false } });
  });

  test("an action of another slice returns the very same state", () => {
    const state = stateOf({ "": [appMeta("a")] });

    expect(reduce(state, ReduxActionTypes.FETCH_USER_INIT)).toBe(state);
  });
});

describe("loading", () => {
  test("a fetch of folder elements marks the loading, and its success stores the elements under the parent and ends it", () => {
    const loading = reduce(initial(), ReduxActionTypes.FETCH_FOLDER_ELEMENTS_INIT);
    expect(loading.loadingStatus.isFetchingFolderElements).toBe(true);

    const loaded = reduce(loading, ReduxActionTypes.FETCH_FOLDER_ELEMENTS_SUCCESS, { parentFolderId: "p", elements: [appMeta("a")] });

    expect(ids(loaded.folderElements.p)).toEqual(["a"]);
    expect(loaded.loadingStatus.isFetchingFolderElements).toBe(false);
  });

  test("a success without a parent id stores the elements under the empty id, replacing the earlier ones", () => {
    const loaded = reduce(stateOf({ "": [appMeta("old")] }), ReduxActionTypes.FETCH_FOLDER_ELEMENTS_SUCCESS, {
      parentFolderId: undefined,
      elements: [appMeta("new")],
    });

    expect(ids(loaded.folderElements[""])).toEqual(["new"]);
  });

  test("the error action ends the loading and keeps the elements", () => {
    const state = { ...stateOf({ "": [appMeta("a")] }), loadingStatus: { isFetchingFolderElements: true } };

    const failed = reduce(state, ReduxActionErrorTypes.FETCH_FOLDER_ELEMENTS_ERROR);

    expect(failed.loadingStatus.isFetchingFolderElements).toBe(false);
    expect(ids(failed.folderElements[""])).toEqual(["a"]);
  });

  test("FETCH_ALL_FOLDERS_SUCCESS replaces the folder list", () => {
    const state = stateOf({}, [folderMeta("old")]);

    expect(reduce(state, ReduxActionTypes.FETCH_ALL_FOLDERS_SUCCESS, [folderMeta("n1"), folderMeta("n2")]).folders.map((f) => f.folderId)).toEqual(["n1", "n2"]);
  });
});

describe("creating", () => {
  test("a created application goes first into the elements of its folder", () => {
    const state = stateOf({ f1: [appMeta("older", { folderId: "f1" })] });

    const next = reduce(state, ReduxActionTypes.CREATE_APPLICATION_SUCCESS, { applicationInfoView: appMeta("new", { folderId: "f1" }) });

    expect(ids(next.folderElements.f1)).toEqual(["new", "older"]);
    expect(ids(state.folderElements.f1)).toEqual(["older"]);
  });

  test("a created application without a folder goes into the root list, which may not exist yet", () => {
    const next = reduce(stateOf(), ReduxActionTypes.CREATE_APPLICATION_SUCCESS, {
      applicationInfoView: appMeta("new", { folderId: undefined as any }),
    });

    expect(ids(next.folderElements[""])).toEqual(["new"]);
  });

  test("a created folder goes first into its parent and into the folder list with empty children", () => {
    const state = stateOf({ parent: [appMeta("a")] }, [folderMeta("existing")]);
    const created = folderMeta("new", { parentFolderId: "parent" });

    const next = reduce(state, ReduxActionTypes.CREATE_FOLDER_SUCCESS, created);

    expect(ids(next.folderElements.parent)).toEqual(["new", "a"]);
    expect(next.folders.map((folder) => folder.folderId)).toEqual(["new", "existing"]);
    expect(next.folders[0]).toEqual({ ...created, subFolders: [], subApplications: [] });
  });

  test("a created root folder starts the root list", () => {
    const next = reduce(stateOf(), ReduxActionTypes.CREATE_FOLDER_SUCCESS, folderMeta("new"));

    expect(ids(next.folderElements[""])).toEqual(["new"]);
  });
});

describe("recycling an application", () => {
  test("removes a root application and leaves the others", () => {
    const state = stateOf({ "": [appMeta("a"), appMeta("b"), appMeta("c")] });

    const next = reduce(state, ReduxActionTypes.RECYCLE_APPLICATION_SUCCESS, { folderId: "", applicationId: "b" });

    expect(ids(next.folderElements[""])).toEqual(["a", "c"]);
    expect(ids(state.folderElements[""])).toEqual(["a", "b", "c"]);
  });

  test("removes an application from the subApplications of a folder, and keeps a folder without any", () => {
    const state = stateOf({
      "": [folderMeta("f1", { subApplications: [appMeta("a"), appMeta("b")] }), folderMeta("f2"), appMeta("c")],
    });

    const next = reduce(state, ReduxActionTypes.RECYCLE_APPLICATION_SUCCESS, { folderId: "f1", applicationId: "a" });

    const [f1, f2, c] = next.folderElements[""] as [FolderMeta, FolderMeta, ApplicationMeta];
    expect(ids(f1.subApplications)).toEqual(["b"]);
    expect(f2.subApplications).toBeUndefined();
    expect(c.applicationId).toBe("c");
  });

  test("an unknown application changes nothing", () => {
    const state = stateOf({ "": [appMeta("a")] });

    expect(ids(reduce(state, ReduxActionTypes.RECYCLE_APPLICATION_SUCCESS, { folderId: "", applicationId: "zz" }).folderElements[""])).toEqual(["a"]);
  });

  // COV-DEF-136: the root list is read with `elements[""].map` without a fallback, so a recycle before the list loaded throws (folderReducer.ts:42)
  describe("COV-DEF-136 a recycle while the root list is not loaded", () => {
    const action = { folderId: "", applicationId: "a" };
    let state: FolderReduxState;
    beforeEach(() => {
      state = stateOf({});
    });

    test("the fixture has no root list, and the same action works once it is loaded", () => {
      expect(state.folderElements[""]).toBeUndefined();
      expect(ids(reduce(stateOf({ "": [appMeta("a")] }), ReduxActionTypes.RECYCLE_APPLICATION_SUCCESS, action).folderElements[""])).toEqual([]);
    });

    it.failing("leaves the state without a root list instead of throwing a TypeError", () => {
      expect(reduce(state, ReduxActionTypes.RECYCLE_APPLICATION_SUCCESS, action).folderElements[""]).toBeUndefined();
    });
  });
});

describe("renaming an application (UPDATE_APPLICATION_META_SUCCESS)", () => {
  test("merges the update into the application of its folder only", () => {
    const state = stateOf({ f1: [appMeta("a", { folderId: "f1" }), appMeta("b", { folderId: "f1" })], "": [appMeta("a")] });

    const next = reduce(state, ReduxActionTypes.UPDATE_APPLICATION_META_SUCCESS, { applicationId: "a", name: "Renamed", folderId: "f1" });

    expect((next.folderElements.f1[0] as ApplicationMeta).name).toBe("Renamed");
    expect((next.folderElements.f1[1] as ApplicationMeta).name).toBe("name-b");
    expect((next.folderElements[""][0] as ApplicationMeta).name).toBe("name-a");
  });

  test("an update without a folder reads the root list", () => {
    const next = reduce(stateOf({ "": [appMeta("a")] }), ReduxActionTypes.UPDATE_APPLICATION_META_SUCCESS, { applicationId: "a", name: "Renamed" });

    expect((next.folderElements[""][0] as ApplicationMeta).name).toBe("Renamed");
  });

  test("renames the application inside the subApplications of a folder that is listed with it", () => {
    const state = stateOf({ "": [folderMeta("f1", { subApplications: [appMeta("a"), appMeta("b")] })] });

    const next = reduce(state, ReduxActionTypes.UPDATE_APPLICATION_META_SUCCESS, { applicationId: "a", name: "Renamed", folderId: "" });

    const folder = next.folderElements[""][0] as FolderMeta;
    expect(folder.subApplications?.map((app) => app.name)).toEqual(["Renamed", "name-b"]);
  });

  test("a folder without subApplications, and a folder that is not listed, are passed over", () => {
    const state = stateOf({ "": [folderMeta("f1")] });

    const next = reduce(state, ReduxActionTypes.UPDATE_APPLICATION_META_SUCCESS, { applicationId: "a", name: "Renamed", folderId: "" });
    const other = reduce(state, ReduxActionTypes.UPDATE_APPLICATION_META_SUCCESS, { applicationId: "a", name: "Renamed", folderId: "elsewhere" });

    expect(ids(next.folderElements[""])).toEqual(["f1"]);
    expect(other.folderElements.elsewhere).toBeUndefined();
    expect(ids(other.folderElements[""])).toEqual(["f1"]);
  });

  // COV-DEF-128: the reducers of the folder slice write into their previous state (plans/coverage-defects.md).
  // The fixture is built outside the inverted body; the regular test proves the same action renames the nested application.
  describe("COV-DEF-128 the previous state of a rename", () => {
    let state: FolderReduxState;
    let before: FolderReduxState;
    const rename = { applicationId: "a", name: "Renamed", folderId: "" };
    beforeEach(() => {
      state = stateOf({ "": [folderMeta("f1", { subApplications: [appMeta("a")] })] });
      before = snapshot(state);
    });

    test("the action renames the nested application", () => {
      const next = reduce(state, ReduxActionTypes.UPDATE_APPLICATION_META_SUCCESS, rename);

      expect(((next.folderElements[""][0] as FolderMeta).subApplications ?? [])[0].name).toBe("Renamed");
    });

    it.failing("renaming a nested application leaves the previous state unchanged (folderReducer.ts:76)", () => {
      reduce(state, ReduxActionTypes.UPDATE_APPLICATION_META_SUCCESS, rename);

      expect(snapshot(state)).toEqual(before);
    });
  });
});

describe("updating and deleting a folder", () => {
  test("a renamed folder is renamed in its parent list and replaced in the folder list", () => {
    const state = stateOf({ "": [folderMeta("f1"), folderMeta("f2")] }, [folderMeta("f1"), folderMeta("f2")]);

    const next = reduce(state, ReduxActionTypes.UPDATE_FOLDER_SUCCESS, folderMeta("f1", { name: "Renamed" }));

    expect((next.folderElements[""][0] as FolderMeta).name).toBe("Renamed");
    expect((next.folderElements[""][1] as FolderMeta).name).toBe("folder-f2");
    expect(next.folders.map((folder) => folder.name)).toEqual(["Renamed", "folder-f2"]);
  });

  test("an application with the id of the folder is not renamed", () => {
    const state = stateOf({ "": [appMeta("f1")] });

    const next = reduce(state, ReduxActionTypes.UPDATE_FOLDER_SUCCESS, folderMeta("f1", { name: "Renamed" }));

    expect((next.folderElements[""][0] as ApplicationMeta).name).toBe("name-f1");
  });

  test("a folder whose parent list is not loaded leaves the folder list renamed", () => {
    const state = stateOf({}, [folderMeta("f1")]);

    const next = reduce(state, ReduxActionTypes.UPDATE_FOLDER_SUCCESS, folderMeta("f1", { name: "Renamed", parentFolderId: "gone" }));

    expect(next.folders[0].name).toBe("Renamed");
    expect(next.folderElements.gone).toBeUndefined();
  });

  test("a deleted folder leaves its parent list and the folder list, and applications stay", () => {
    const state = stateOf({ "": [folderMeta("f1"), folderMeta("f2"), appMeta("f1")] }, [folderMeta("f1"), folderMeta("f2")]);

    const next = reduce(state, ReduxActionTypes.DELETE_FOLDER_SUCCESS, { parentFolderId: "", folderId: "f1" });

    expect(ids(next.folderElements[""])).toEqual(["f2", "f1"]);
    expect(next.folders.map((folder) => folder.folderId)).toEqual(["f2"]);
  });

  test("deleting in a parent that is not loaded still removes the folder from the list", () => {
    const next = reduce(stateOf({}, [folderMeta("f1")]), ReduxActionTypes.DELETE_FOLDER_SUCCESS, { parentFolderId: undefined, folderId: "f1" });

    expect(next.folders).toEqual([]);
  });
});

describe("moving (MOVE_TO_FOLDER_SUCCESS)", () => {
  test("an application leaves the list of its source folder", () => {
    const state = stateOf({ f1: [appMeta("a"), appMeta("b")] });

    const next = reduce(state, ReduxActionTypes.MOVE_TO_FOLDER_SUCCESS, { sourceFolderId: "f1", sourceId: "a", folderId: "f2" });

    expect(ids(next.folderElements.f1)).toEqual(["b"]);
  });

  test("a folder leaves the root list when the source folder is not given", () => {
    const state = stateOf({ "": [folderMeta("x"), folderMeta("z"), appMeta("y")] });

    const next = reduce(state, ReduxActionTypes.MOVE_TO_FOLDER_SUCCESS, { sourceFolderId: undefined, sourceId: "x", folderId: "f2" });

    expect(ids(next.folderElements[""])).toEqual(["z", "y"]);
  });

  test("moving out of a source list that is not loaded changes no other list", () => {
    const state = stateOf({ other: [appMeta("a")] });

    const next = reduce(state, ReduxActionTypes.MOVE_TO_FOLDER_SUCCESS, { sourceFolderId: "missing", sourceId: "a", folderId: "f2" });

    expect(ids(next.folderElements.other)).toEqual(["a"]);
  });
});

describe("moving with the flag (MOVE_TO_FOLDER2_SUCCESS)", () => {
  const rootWith = () => stateOf({ "": [appMeta("a"), folderMeta("target", { subApplications: [appMeta("held")] }), folderMeta("other", { subApplications: [] })] });

  test("from the root, the application leaves the root list and joins the subApplications of the target folder only", () => {
    const next = reduce(rootWith(), ReduxActionTypes.MOVE_TO_FOLDER2_SUCCESS, { sourceFolderId: "", sourceId: "a", folderId: "target" });

    const [target, other] = next.folderElements[""] as FolderMeta[];
    expect(ids(next.folderElements[""])).toEqual(["target", "other"]);
    expect(ids(target.subApplications)).toEqual(["held", "a"]);
    expect(ids(other.subApplications)).toEqual([]);
  });

  test("from the root to a folder that is not listed, the application only leaves the root list", () => {
    const next = reduce(rootWith(), ReduxActionTypes.MOVE_TO_FOLDER2_SUCCESS, { sourceFolderId: "", sourceId: "a", folderId: "unlisted" });

    expect(ids(next.folderElements[""])).toEqual(["target", "other"]);
    expect(ids((next.folderElements[""][0] as FolderMeta).subApplications)).toEqual(["held"]);
  });

  test("from the root, an id that is not an application of the root moves nothing", () => {
    const next = reduce(rootWith(), ReduxActionTypes.MOVE_TO_FOLDER2_SUCCESS, { sourceFolderId: "", sourceId: "zz", folderId: "target" });

    expect(ids((next.folderElements[""][1] as FolderMeta).subApplications)).toEqual(["held"]);
    expect(ids(next.folderElements[""])).toEqual(["a", "target", "other"]);
  });

  test("from a folder to another folder, the application leaves the source and joins the target", () => {
    const state = stateOf({
      "": [folderMeta("source", { subApplications: [appMeta("a"), appMeta("b")] }), folderMeta("target", { subApplications: [] })],
    });

    const next = reduce(state, ReduxActionTypes.MOVE_TO_FOLDER2_SUCCESS, { sourceFolderId: "source", sourceId: "a", folderId: "target" });

    const [source, target] = next.folderElements[""] as FolderMeta[];
    expect(ids(source.subApplications)).toEqual(["b"]);
    expect(ids(target.subApplications)).toEqual(["a"]);
  });

  test("from a folder to another folder, the other root items stay as they are and in place", () => {
    const state = stateOf({
      "": [appMeta("root-app"), folderMeta("source", { subApplications: [appMeta("a")] }), folderMeta("bystander", { subApplications: [appMeta("b")] }), folderMeta("target", { subApplications: [] })],
    });

    const next = reduce(state, ReduxActionTypes.MOVE_TO_FOLDER2_SUCCESS, { sourceFolderId: "source", sourceId: "a", folderId: "target" });

    expect(ids(next.folderElements[""])).toEqual(["root-app", "source", "bystander", "target"]);
    expect(ids((next.folderElements[""][2] as FolderMeta).subApplications)).toEqual(["b"]);
  });

  test("from a folder to the root (a target that is no listed folder), the application joins the root list", () => {
    const state = stateOf({ "": [folderMeta("source", { subApplications: [appMeta("a")] })] });

    const next = reduce(state, ReduxActionTypes.MOVE_TO_FOLDER2_SUCCESS, { sourceFolderId: "source", sourceId: "a", folderId: "" });

    expect(ids(next.folderElements[""])).toEqual(["source", "a"]);
    expect(ids((next.folderElements[""][0] as FolderMeta).subApplications)).toEqual([]);
  });

  test("a target folder without a subApplications array receives nothing", () => {
    const state = stateOf({ "": [folderMeta("source", { subApplications: [appMeta("a")] }), folderMeta("target")] });

    const next = reduce(state, ReduxActionTypes.MOVE_TO_FOLDER2_SUCCESS, { sourceFolderId: "source", sourceId: "a", folderId: "target" });

    expect((next.folderElements[""][1] as FolderMeta).subApplications).toBeUndefined();
    expect(ids((next.folderElements[""][0] as FolderMeta).subApplications)).toEqual([]);
  });

  test("a sub folder moves like an application", () => {
    const state = stateOf({
      "": [folderMeta("source", { subApplications: [folderMeta("child") as unknown as ApplicationMeta] }), folderMeta("target", { subApplications: [] })],
    });

    const next = reduce(state, ReduxActionTypes.MOVE_TO_FOLDER2_SUCCESS, { sourceFolderId: "source", sourceId: "child", folderId: "target" });

    const [source, target] = next.folderElements[""] as FolderMeta[];
    expect(ids(source.subApplications)).toEqual([]);
    expect(ids(target.subApplications)).toEqual(["child"]);
  });

  // COV-DEF-128 (additional symptoms): a move pushes into the subApplications array of the previous state.
  // The fixtures are built outside the inverted bodies; the regular tests prove the same actions move the application.
  describe("COV-DEF-128 the previous state of a move", () => {
    const fromRoot = { sourceFolderId: "", sourceId: "a", folderId: "target" };
    const betweenFolders = { sourceFolderId: "source", sourceId: "a", folderId: "target" };
    let fromRootState: FolderReduxState;
    let fromRootBefore: FolderReduxState;
    let betweenState: FolderReduxState;
    let betweenBefore: FolderReduxState;
    beforeEach(() => {
      fromRootState = rootWith();
      fromRootBefore = snapshot(fromRootState);
      betweenState = stateOf({ "": [folderMeta("source", { subApplications: [appMeta("a")] }), folderMeta("target", { subApplications: [] })] });
      betweenBefore = snapshot(betweenState);
    });

    test("both actions move the application into the target folder of their result", () => {
      const targetOf = (next: FolderReduxState) => next.folderElements[""].find((element) => element.folder && element.folderId === "target") as FolderMeta;

      expect(ids(targetOf(reduce(fromRootState, ReduxActionTypes.MOVE_TO_FOLDER2_SUCCESS, fromRoot)).subApplications)).toEqual(["held", "a"]);
      expect(ids(targetOf(reduce(betweenState, ReduxActionTypes.MOVE_TO_FOLDER2_SUCCESS, betweenFolders)).subApplications)).toEqual(["a"]);
    });

    it.failing("a move from the root leaves the target folder of the previous state unchanged (folderReducer.ts:158)", () => {
      reduce(fromRootState, ReduxActionTypes.MOVE_TO_FOLDER2_SUCCESS, fromRoot);

      expect(snapshot(fromRootState)).toEqual(fromRootBefore);
    });

    it.failing("a move between folders leaves the target folder of the previous state unchanged (folderReducer.ts:186)", () => {
      reduce(betweenState, ReduxActionTypes.MOVE_TO_FOLDER2_SUCCESS, betweenFolders);

      expect(snapshot(betweenState)).toEqual(betweenBefore);
    });
  });

  // COV-DEF-137: a source folder that is not in the root list leaves tempNode undefined, and `tempNode[0]` throws (folderReducer.ts:186 for a listed target, :189 for an unlisted one)
  describe("COV-DEF-137 a move out of a folder that is not listed", () => {
    const action = { sourceFolderId: "ghost", sourceId: "a", folderId: "target" };
    let state: FolderReduxState;
    let before: FolderReduxState;
    beforeEach(() => {
      state = stateOf({ "": [folderMeta("target", { subApplications: [] })] });
      before = snapshot(state);
    });

    test("the fixture holds the target folder and the same action works once the source folder is listed", () => {
      expect(ids(state.folderElements[""])).toEqual(["target"]);
      const listed = stateOf({ "": [folderMeta("ghost", { subApplications: [appMeta("a")] }), folderMeta("target", { subApplications: [] })] });

      expect(ids((reduce(listed, ReduxActionTypes.MOVE_TO_FOLDER2_SUCCESS, action).folderElements[""][1] as FolderMeta).subApplications)).toEqual(["a"]);
    });

    it.failing("returns the root list as it was instead of throwing a TypeError", () => {
      expect(snapshot(reduce(state, ReduxActionTypes.MOVE_TO_FOLDER2_SUCCESS, action))).toEqual(before);
    });
  });
});
