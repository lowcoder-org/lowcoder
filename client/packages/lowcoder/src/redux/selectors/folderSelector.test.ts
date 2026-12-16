import { ReduxActionErrorTypes, ReduxActionTypes } from "constants/reduxActionConstants";
import { initialAppState } from "test/pageHarness.test.helpers";
import { appMeta, folderMeta, reduceAll } from "redux/reduxTestHarness.test.helpers";
import { folderElementsSelector, foldersSelector, isFetchingFolderElements } from "./folderSelector";

test("on the initial state there are no folders, no elements and nothing is fetching", () => {
  const state = initialAppState();

  expect(foldersSelector(state)).toEqual([]);
  expect(folderElementsSelector(state)).toEqual({});
  expect(isFetchingFolderElements(state)).toBe(false);
});

test("the folders, their elements by parent id and the fetching flag follow the fetch", () => {
  const fetching = reduceAll([{ type: ReduxActionTypes.FETCH_FOLDER_ELEMENTS_INIT }]);
  const done = reduceAll(
    [
      { type: ReduxActionTypes.FETCH_ALL_FOLDERS_SUCCESS, payload: [folderMeta("f1")] },
      { type: ReduxActionTypes.FETCH_FOLDER_ELEMENTS_SUCCESS, payload: { parentFolderId: "f1", elements: [appMeta("a")] } },
    ],
    fetching
  );

  expect(isFetchingFolderElements(fetching)).toBe(true);
  expect(isFetchingFolderElements(done)).toBe(false);
  expect(foldersSelector(done).map((folder) => folder.folderId)).toEqual(["f1"]);
  expect(folderElementsSelector(done).f1.map((element) => (element as any).applicationId)).toEqual(["a"]);
  expect(isFetchingFolderElements(reduceAll([{ type: ReduxActionErrorTypes.FETCH_FOLDER_ELEMENTS_ERROR }], fetching))).toBe(false);
});
