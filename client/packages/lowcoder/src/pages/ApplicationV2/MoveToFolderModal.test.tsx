import "@testing-library/jest-dom";
import { act, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { trans } from "i18n";
import { ReduxActionTypes } from "constants/reduxActionConstants";
import { HomeResTypeEnum } from "types/homeRes";
import { setupUser } from "test/user.test.helpers";
import { folderMeta, homeTest, renderHome } from "test/home/home.test.helpers";
import { MoveToFolderModal } from "./MoveToFolderModal";
import { HomeRes } from "./HomeLayout";

const FINANCE = folderMeta({ folderId: "f-finance", name: "Finance" });
const ARCHIVE = folderMeta({ folderId: "f-archive", name: "Archive", subFolders: [] });
const OLD = folderMeta({ folderId: "f-old", name: "Old", parentFolderId: "f-archive" });
const FOLDERS = [FINANCE, { ...ARCHIVE, subFolders: [OLD] }];
const FOLDER_STATE = { ui: { folder: { folders: FOLDERS } } } as never;

const source = (id = "app-1", name = "Invoices"): HomeRes => ({
  key: id,
  id,
  name,
  type: HomeResTypeEnum.Application,
  creator: "alice",
  lastModifyTime: 1,
  isManageable: true,
  isDeletable: true,
});

function mountModal(resource: HomeRes | undefined, options: { folders?: boolean; route?: string; path?: string } = {}) {
  const onClose = jest.fn();
  const setModify = jest.fn();
  const rendered = renderHome(<MoveToFolderModal source={resource} onClose={onClose} setModify={setModify} modify={false} />, {
    state: options.folders === false ? undefined : FOLDER_STATE,
    route: options.route,
    path: options.path,
  });
  return { ...rendered, onClose, setModify };
}

/** The move button; while the move runs antd adds a loading icon to its accessible name. */
const moveButton = (dialog: HTMLElement) => within(dialog).getByRole("button", { name: /move$/i });
/** The names of the folders the open tree lists (the icon of every row prints its file name in the text). */
const treeTitles = () =>
  Array.from(document.querySelectorAll(".ant-select-tree-title")).map((node) => (node.textContent ?? "").replace("folder-6-line.svg", ""));
const treeTitle = (name: string) =>
  Array.from(document.querySelectorAll(".ant-select-tree-title")).find((node) => node.textContent?.replace("folder-6-line.svg", "") === name) as HTMLElement | undefined;

const moveActions = (actionsOfType: (type: string) => any[]) => actionsOfType(ReduxActionTypes.MOVE_TO_FOLDER_INIT);

describe("MoveToFolderModal visibility and loading", () => {
  homeTest("stays closed without a source and asks for nothing", () => {
    const { actionsOfType } = mountModal(undefined);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(actionsOfType(ReduxActionTypes.FETCH_FOLDER_ELEMENTS_INIT)).toHaveLength(0);
  });

  homeTest("with a source it names it and asks the store for the complete folder hierarchy once", async () => {
    const { actionsOfType } = mountModal(source("app-1", "Invoices"));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(trans("home.moveToFolder"))).toBeInTheDocument();
    expect(within(dialog).getByText(trans("home.moveToFolderSubTitle", { name: "Invoices" }))).toBeInTheDocument();
    expect(actionsOfType(ReduxActionTypes.FETCH_FOLDER_ELEMENTS_INIT)).toHaveLength(1);
    expect(actionsOfType(ReduxActionTypes.FETCH_FOLDER_ELEMENTS_INIT)[0].payload).toEqual({});
  });

  homeTest("loads the hierarchy again when another resource is selected, and not when the same one stays", async () => {
    const user = setupUser();
    function Harness() {
      const [current, setCurrent] = useState<HomeRes | undefined>(source("app-1", "Invoices"));
      return (
        <>
          <button onClick={() => setCurrent(source("app-1", "Invoices"))}>same</button>
          <button onClick={() => setCurrent(source("app-2", "Orders"))}>other</button>
          <MoveToFolderModal source={current} onClose={() => setCurrent(undefined)} setModify={jest.fn()} modify={false} />
        </>
      );
    }
    const { actionsOfType } = renderHome(<Harness />, { state: FOLDER_STATE });
    await screen.findByRole("dialog");
    expect(actionsOfType(ReduxActionTypes.FETCH_FOLDER_ELEMENTS_INIT)).toHaveLength(1);

    await user.click(screen.getByText("same"));
    expect(actionsOfType(ReduxActionTypes.FETCH_FOLDER_ELEMENTS_INIT)).toHaveLength(1);
    await user.click(screen.getByText("other"));
    await waitFor(() => expect(actionsOfType(ReduxActionTypes.FETCH_FOLDER_ELEMENTS_INIT)).toHaveLength(2));
    expect(await screen.findByText(trans("home.moveToFolderSubTitle", { name: "Orders" }))).toBeInTheDocument();
  });

  homeTest("cancel closes without moving", async () => {
    const user = setupUser();
    const { onClose, actionsOfType } = mountModal(source());
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: trans("cancel") }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(moveActions(actionsOfType)).toHaveLength(0);
  });
});

describe("MoveToFolderModal destination", () => {
  homeTest("from the root list the first folder is preselected and shown with its path below the root", async () => {
    mountModal(source());
    const dialog = await screen.findByRole("dialog");
    await waitFor(() => expect(within(dialog).getByText(`${trans("home.rootFolder")} / Finance`)).toBeInTheDocument());
  });

  homeTest("moving sends the source, the folder of the page and the chosen destination, and closes after the answer", async () => {
    const user = setupUser();
    const { actionsOfType, onClose, setModify } = mountModal(source("app-9"));
    const dialog = await screen.findByRole("dialog");
    await within(dialog).findByText(`${trans("home.rootFolder")} / Finance`);

    await user.click(moveButton(dialog));

    await waitFor(() => expect(moveActions(actionsOfType)).toHaveLength(1));
    const action = moveActions(actionsOfType)[0];
    expect(action.payload).toEqual({ sourceFolderId: "", sourceId: "app-9", folderId: "f-finance" });
    expect(onClose).not.toHaveBeenCalled();
    expect(dialog.querySelector("button.ant-btn-loading")).not.toBeNull();

    act(() => action.onSuccessCallback({}));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(setModify).toHaveBeenCalledTimes(1);
    // the owner's flag is toggled through the updater form, whatever its current value
    expect(setModify.mock.calls[0][0](false)).toBe(true);
    expect(setModify.mock.calls[0][0](true)).toBe(false);
  });

  homeTest("a failed move leaves the dialog open and ready for another try", async () => {
    const user = setupUser();
    const { actionsOfType, onClose, setModify } = mountModal(source());
    const dialog = await screen.findByRole("dialog");
    await within(dialog).findByText(`${trans("home.rootFolder")} / Finance`);
    await user.click(moveButton(dialog));
    await waitFor(() => expect(moveActions(actionsOfType)).toHaveLength(1));

    act(() => moveActions(actionsOfType)[0].onErrorCallback());

    expect(onClose).not.toHaveBeenCalled();
    expect(setModify).not.toHaveBeenCalled();
    expect(dialog.querySelector("button.ant-btn-loading")).toBeNull();
    await user.click(moveButton(dialog));
    await waitFor(() => expect(moveActions(actionsOfType)).toHaveLength(2));
  });

  homeTest("a nested folder found by the search can be chosen as the destination, shown with its whole path", async () => {
    const user = setupUser();
    const { actionsOfType } = mountModal(source("app-3"));
    const dialog = await screen.findByRole("dialog");
    await within(dialog).findByText(`${trans("home.rootFolder")} / Finance`);

    await user.click(within(dialog).getByRole("combobox"));
    await user.type(within(dialog).getByRole("combobox"), "old");
    await waitFor(() => expect(treeTitle("Old")).toBeDefined());
    await user.click(treeTitle("Old")!);
    await within(dialog).findByText(`${trans("home.rootFolder")} / Archive / Old`);
    await user.click(moveButton(dialog));

    await waitFor(() => expect(moveActions(actionsOfType)).toHaveLength(1));
    expect(moveActions(actionsOfType)[0].payload).toMatchObject({ sourceId: "app-3", folderId: "f-old" });
  });

  homeTest("the search narrows the tree to folders whose name contains the text, ignoring case", async () => {
    const user = setupUser();
    mountModal(source());
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("combobox"));
    await user.type(within(dialog).getByRole("combobox"), "arCH");

    await waitFor(() => expect(document.querySelectorAll(".ant-select-tree-treenode").length).toBeGreaterThan(0));
    expect(treeTitles()).toContain("Archive");
    expect(treeTitles()).not.toContain("Finance");
  });

  homeTest("inside a folder the root is the preselected destination and the folder itself is not offered", async () => {
    const user = setupUser();
    const { actionsOfType } = mountModal(source("app-5"), { route: "/folder/f-finance", path: "/folder/:folderId" });
    const dialog = await screen.findByRole("dialog");
    await within(dialog).findByText(trans("home.rootFolder"));

    await user.click(dialog.querySelector(".ant-select-selector")!);
    await waitFor(() => expect(treeTitles().length).toBeGreaterThan(1));
    expect(treeTitles()).toContain("Archive");
    // the folder the app lives in is listed (dimmed, not selectable) so that the user sees where it is
    // choosing the current folder does nothing, the root stays the destination
    await user.click(treeTitle("Finance")!);
    expect(within(dialog).queryByText(`${trans("home.rootFolder")} / Finance`)).not.toBeInTheDocument();

    await user.click(moveButton(dialog));
    await waitFor(() => expect(moveActions(actionsOfType)).toHaveLength(1));
    expect(moveActions(actionsOfType)[0].payload).toEqual({ sourceFolderId: "f-finance", sourceId: "app-5", folderId: "" });
  });
});
