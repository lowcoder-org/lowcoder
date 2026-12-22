import "@testing-library/jest-dom";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { ReactElement } from "react";
import { createTestStore, renderPage } from "test/pageHarness.test.helpers";
import { registerRestorer } from "test/teardown.test.helpers";
import { mountGlobalInstances } from "test/editorShell/editorShell.test.helpers";
import { AppTypeEnum } from "constants/applicationConstants";
import { ReduxActionTypes } from "constants/reduxActionConstants";
import { PUBLIC_APP_ID } from "constants/publicApp";
import { trans } from "i18n";
import { draggingUtils } from "layout/draggingUtils";
import ModulePanel from "pages/editor/right/ModulePanel";
import { RightContext } from "pages/editor/right/rightContext";

jest.mock("components/DraggableTree/DraggableTree", () =>
  require("test/editorShell/editorShell.test.helpers").draggableTreeStandIn()
);

const { treeProps } = require("components/DraggableTree/DraggableTree") as { treeProps: () => any };

const LOG_TAG = "[ModulePanel]";
const COLD_TEST_TIMEOUT_MS = 20000;

const module_ = (id: string, name: string, extra: Record<string, unknown> = {}) => ({
  applicationId: id,
  name,
  applicationType: AppTypeEnum.Module,
  folder: false,
  folderId: "",
  ...extra,
});
const plainApp = (id: string, name: string) => ({ ...module_(id, name), applicationType: AppTypeEnum.Application });
const folder_ = (id: string, name: string, extra: Record<string, unknown> = {}) => ({
  folder: true,
  folderId: id,
  name,
  ...extra,
});

/** Root bucket of `folderElementsSelector`: folders (with modules inside), a nested folder, loose modules and one non-module app. */
const ELEMENTS = [
  module_("m-zeta", "Zeta module"),
  plainApp("a-plain", "Not a module"),
  folder_("f-tools", "Tools", { subApplications: [module_("m-calc", "Calculator", { folderId: "f-tools" }), plainApp("a-in", "App in folder")] }),
  folder_("f-inner", "Inner", { parentFolderId: "f-tools", subApplications: [] }),
  module_("m-alpha", "Alpha module", { containerSize: { width: 300, height: 120 } }),
  folder_("f-empty", "Empty folder", { subApplications: [] }),
];

function dispatched(store: { dispatch: jest.Mock }, type: string) {
  return store.dispatch.mock.calls.map(([action]) => action).filter((action) => action?.type === type);
}

function mountPanel(options: { elements?: unknown[]; search?: string; onDrag?: jest.Mock; applicationId?: string } = {}) {
  mountGlobalInstances();
  const { store } = createTestStore({
    preloadedState: {
      ui: {
        folder: { folderElements: { "": options.elements ?? ELEMENTS } },
        application: options.applicationId ? { currentApplication: { applicationId: options.applicationId } } : {},
      },
    } as any,
  });
  const dispatch = jest.spyOn(store, "dispatch");
  registerRestorer(() => dispatch.mockRestore());
  const onDrag = options.onDrag ?? jest.fn();
  const ui: ReactElement = (
    <RightContext.Provider value={{ searchValue: options.search ?? "", onDrag }}>
      <ModulePanel />
    </RightContext.Provider>
  );
  const view = renderPage(ui, { store });
  return { store: store as unknown as { dispatch: jest.Mock }, view, onDrag };
}

/** The visible row labels, in document order, with the nesting depth of each. */
function rows() {
  return Array.from(document.querySelectorAll<HTMLElement>("[data-tree-path]")).map((row) => ({
    path: row.dataset.treePath!,
    text: (row.querySelector(".taco-edit-text-body") as HTMLElement | null)?.textContent ?? "",
  }));
}
const rowText = (name: string) => screen.getByText(name, { selector: ".taco-edit-text-body" });
const rowOf = (name: string) => rowText(name).closest("[data-tree-path]") as HTMLElement;

describe("ModulePanel list", () => {
  it("fetches the modules of the workspace when it opens", () => {
    const { store } = mountPanel();
    expect(dispatched(store, ReduxActionTypes.FETCH_ALL_MODULES_INIT)).toHaveLength(1);
  });

  it("does not fetch for the public editor application", () => {
    const { store } = mountPanel({ applicationId: PUBLIC_APP_ID });
    expect(dispatched(store, ReduxActionTypes.FETCH_ALL_MODULES_INIT)).toHaveLength(0);
  });

  it("lists folders before loose modules, shows a folder's modules and then its sub folders, and leaves out apps that are not modules", () => {
    mountPanel();
    console.log(LOG_TAG, "rows", rows());
    expect(rows()).toEqual([
      { path: "0", text: "Tools" },
      { path: "0-0", text: "Calculator" },
      { path: "0-1", text: "Inner" },
      { path: "1", text: "Empty folder" },
      { path: "2", text: "Zeta module" },
      { path: "3", text: "Alpha module" },
    ]);
    expect(screen.queryByText("Not a module")).not.toBeInTheDocument();
    expect(screen.queryByText("App in folder")).not.toBeInTheDocument();
  });

  it("shows the empty hint and a create button when there is no module", () => {
    mountPanel({ elements: [plainApp("a-plain", "Not a module")] });
    expect(screen.getByText(trans("rightPanel.emptyModules"))).toBeInTheDocument();
    expect(screen.getByText(trans("createAppButton.created", { name: "Module" }))).toBeInTheDocument();
    expect(screen.queryByTestId("draggable-tree")).not.toBeInTheDocument();
  });

  it("the empty hint of the public editor offers no create button", () => {
    mountPanel({ elements: [], applicationId: PUBLIC_APP_ID });
    expect(screen.getByText(trans("rightPanel.emptyModules"))).toBeInTheDocument();
    expect(screen.queryByText(/create/i)).not.toBeInTheDocument();
  });

  it("an empty root bucket and a missing one both show the empty hint", () => {
    mountGlobalInstances();
    const { store } = createTestStore({ preloadedState: { ui: { folder: { folderElements: {} } } } as any });
    renderPage(<ModulePanel />, { store });
    expect(screen.getByText(trans("rightPanel.emptyModules"))).toBeInTheDocument();
  });

  it("a search keeps only the matching modules and the folders that contain one, case-insensitively", () => {
    mountPanel({ search: "CALC" });
    expect(rows()).toEqual([
      { path: "0", text: "Tools" },
      { path: "0-0", text: "Calculator" },
    ]);
    expect(screen.getByTestId("draggable-tree")).toHaveAttribute("data-disabled", "true");
    expect(screen.getByTestId("draggable-tree")).toHaveAttribute("data-unfold-all", "true");
  });

  it("a search without a match shows the empty hint", () => {
    mountPanel({ search: "no such module" });
    expect(screen.getByText(trans("rightPanel.emptyModules"))).toBeInTheDocument();
  });

  it("opens the list in an editable (not search) tree when there is no search text", () => {
    mountPanel();
    expect(screen.getByTestId("draggable-tree")).toHaveAttribute("data-disabled", "false");
  });

  it("clicking a folder folds and unfolds it", () => {
    mountPanel();
    expect(screen.getByText("Calculator", { selector: ".taco-edit-text-body" })).toBeInTheDocument();
    fireEvent.click(rowText("Tools"));
    expect(screen.queryByText("Calculator")).not.toBeInTheDocument();
    fireEvent.click(rowText("Tools"));
    expect(screen.getByText("Calculator", { selector: ".taco-edit-text-body" })).toBeInTheDocument();
  });
});

describe("ModulePanel drag source", () => {
  function dragStart(row: HTMLElement) {
    const dataTransfer = { setData: jest.fn(), setDragImage: jest.fn() };
    fireEvent.dragStart(row.querySelector("[draggable]")!, { dataTransfer });
    return dataTransfer;
  }

  afterEach(() => draggingUtils.clearData());

  it("dragging a module hands the module and its size to the canvas", () => {
    const { onDrag } = mountPanel();
    const dataTransfer = dragStart(rowOf("Alpha module"));
    expect(dataTransfer.setData).toHaveBeenCalledWith("compType", "module");
    expect(draggingUtils.getData("compType")).toBe("module");
    expect(draggingUtils.getData("compLayout")).toEqual({ w: 300, h: 120 });
    expect(draggingUtils.getData("compInitialValue")).toEqual({ appId: "m-alpha" });
    expect(onDrag).toHaveBeenCalledWith("module");
  });

  it("a module without a size drops with the default size", () => {
    mountPanel();
    dragStart(rowOf("Zeta module"));
    expect(draggingUtils.getData("compLayout")).toBeUndefined();
    expect(draggingUtils.getData("compInitialValue")).toEqual({ appId: "m-zeta" });
  });
});

describe("ModulePanel renaming and deleting", () => {
  /** Selects the row, then opens the editor of its name. */
  async function startRename(name: string) {
    fireEvent.click(rowText(name));
    fireEvent.click(rowText(name));
    return (await screen.findByDisplayValue(name)) as HTMLInputElement;
  }

  it("a module name can be edited only after the module is selected", () => {
    mountPanel();
    fireEvent.click(rowText("Alpha module"));
    expect(screen.queryByDisplayValue("Alpha module")).not.toBeInTheDocument();
    fireEvent.click(rowText("Alpha module"));
    expect(screen.getByDisplayValue("Alpha module")).toBeInTheDocument();
  });

  it("renaming a module updates its metadata", async () => {
    const { store } = mountPanel();
    const input = await startRename("Alpha module");
    fireEvent.change(input, { target: { value: "Beta module" } });
    fireEvent.keyDown(input, { key: "Enter", code: "Enter", keyCode: 13 });
    const updates = dispatched(store, ReduxActionTypes.UPDATE_APPLICATION_META);
    console.log(LOG_TAG, "rename dispatches", updates);
    expect(updates).toHaveLength(1);
    expect(updates[0].payload).toEqual({ applicationId: "m-alpha", name: "Beta module" });
  });

  it("an empty name is refused with a message and nothing is saved", async () => {
    const { store } = mountPanel();
    const input = await startRename("Alpha module");
    fireEvent.change(input, { target: { value: "" } });
    expect(await screen.findByText("Cannot Be Empty")).toBeInTheDocument();
    fireEvent.keyDown(input, { key: "Enter", code: "Enter", keyCode: 13 });
    expect(dispatched(store, ReduxActionTypes.UPDATE_APPLICATION_META)).toHaveLength(0);
  });

  it("renaming a folder updates the folder", async () => {
    const { store } = mountPanel();
    fireEvent.click(rowText("Empty folder"));
    const row = rowOf("Empty folder");
    fireEvent.click(row.querySelector(".taco-edit-text-icon")!);
    const input = (await screen.findByDisplayValue("Empty folder")) as HTMLInputElement;
    fireEvent.change(input, { target: { value: "Spare" } });
    fireEvent.keyDown(input, { key: "Enter", code: "Enter", keyCode: 13 });
    const updates = dispatched(store, ReduxActionTypes.UPDATE_FOLDER_INIT);
    expect(updates).toHaveLength(1);
    expect(updates[0].payload).toEqual({ id: "f-empty", name: "Spare" });
  });

  async function openDeleteMenu(name: string) {
    const row = rowOf(name);
    const handle = row.querySelector("svg[tabindex='-1'], [tabindex='-1']") as HTMLElement;
    fireEvent.mouseEnter(handle);
    fireEvent.click(handle);
    fireEvent.mouseOver(handle);
    return handle;
  }

  it("deleting a module asks first and moves it to the trash after the confirmation", async () => {
    const { store } = mountPanel();
    await openDeleteMenu("Zeta module");
    fireEvent.click(await screen.findByText(trans("delete")));
    expect(dispatched(store, ReduxActionTypes.RECYCLE_APPLICATION_INIT)).toHaveLength(0);
    const confirm = await screen.findByRole("button", { name: trans("home.moveToTrash") });
    fireEvent.click(confirm);
    await waitFor(() => expect(dispatched(store, ReduxActionTypes.RECYCLE_APPLICATION_INIT)).toHaveLength(1));
    expect(dispatched(store, ReduxActionTypes.RECYCLE_APPLICATION_INIT)[0].payload).toEqual({ applicationId: "m-zeta", folderId: "" });
  });

  it("an empty folder is deleted at once", async () => {
    const { store } = mountPanel();
    await openDeleteMenu("Empty folder");
    fireEvent.click(await screen.findByText(trans("delete")));
    const calls = dispatched(store, ReduxActionTypes.DELETE_FOLDER_INIT);
    expect(calls).toHaveLength(1);
    expect(calls[0].payload).toEqual({ folderId: "f-empty", parentFolderId: "" });
  });

  it("a folder with content is not deleted, the user is told why", async () => {
    const { store } = mountPanel();
    await openDeleteMenu("Tools");
    fireEvent.click(await screen.findByText(trans("delete")));
    expect(dispatched(store, ReduxActionTypes.DELETE_FOLDER_INIT)).toHaveLength(0);
    expect(await screen.findByText(trans("module.folderNotEmpty"))).toBeInTheDocument();
  });

  it("the success and failure callbacks of a folder delete show a message", async () => {
    const { store } = mountPanel();
    await openDeleteMenu("Empty folder");
    fireEvent.click(await screen.findByText(trans("delete")));
    const action = dispatched(store, ReduxActionTypes.DELETE_FOLDER_INIT)[0];
    act(() => action.onSuccessCallback({}));
    expect(await screen.findByText(trans("home.deleteSuccessMsg"))).toBeInTheDocument();
    act(() => action.onErrorCallback());
    expect(await screen.findByText(trans("error"))).toBeInTheDocument();
  });

  it("a snapshot view is read-only: no delete handle and no name editor", () => {
    mountGlobalInstances();
    const { store } = createTestStore({
      preloadedState: { ui: { folder: { folderElements: { "": ELEMENTS } }, appSnapshot: { showAppSnapshot: true } } } as any,
    });
    renderPage(<ModulePanel />, { store });
    fireEvent.click(rowText("Alpha module"));
    fireEvent.click(rowText("Alpha module"));
    expect(screen.queryByDisplayValue("Alpha module")).not.toBeInTheDocument();
    expect(rowOf("Alpha module").querySelector("[tabindex='-1']")).toBeNull();
  });
});

describe("ModulePanel drop rules and moves", () => {
  const nodeOf = (path: number[]) => {
    let node = treeProps().node;
    for (const index of path) {
      node = node.items[index];
    }
    return node;
  };
  const moduleSource = () => nodeOf([2]).data; // Zeta module (loose module)
  const folderSource = () => nodeOf([1]).data; // Empty folder

  it("a folder accepts a module inside, a folder only goes next to folders", () => {
    mountPanel();
    const folderNode = nodeOf([1]);
    expect(folderNode.canDropIn(moduleSource())).toBe(true);
    expect(folderNode.canDropIn(folderSource())).toBe(false);
    expect(folderNode.canDropIn(undefined)).toBe(true);
    expect(folderNode.canDropBefore(folderSource())).toBe(true);
    expect(folderNode.canDropBefore(moduleSource())).toBe(false);
    expect(folderNode.canDropAfter(folderSource())).toBe(true);
    expect(folderNode.canDropAfter(moduleSource())).toBe(true);
  });

  it("a module accepts nothing inside, modules before it, and no folder after it", () => {
    mountPanel();
    const moduleNode = nodeOf([2]);
    expect(moduleNode.canDropIn(moduleSource())).toBe(false);
    expect(moduleNode.canDropIn(undefined)).toBe(false);
    expect(moduleNode.canDropBefore(moduleSource())).toBe(true);
    expect(moduleNode.canDropBefore(folderSource())).toBe(false);
    expect(moduleNode.canDropAfter(moduleSource())).toBe(true);
    expect(moduleNode.canDropAfter(folderSource())).toBe(false);
  });

  it("moving a module out of a folder and into another moves it on the server", () => {
    const { store } = mountPanel();
    // Calculator leaves the folder Tools (index 0 of it), then lands in "Empty folder"
    nodeOf([0]).deleteItem(0);
    nodeOf([1]).addSubItem(moduleSource());
    const moves = dispatched(store, ReduxActionTypes.MOVE_TO_FOLDER_INIT);
    console.log(LOG_TAG, "move", moves.map((m) => m.payload));
    expect(moves).toHaveLength(1);
    expect(moves[0].payload).toEqual({ sourceFolderId: "f-tools", sourceId: "m-calc", folderId: "f-empty", moveFlag: true });
  });

  it("dropping a module on the top level moves it to the root", () => {
    const { store } = mountPanel();
    nodeOf([0]).deleteItem(0);
    treeProps().node.addItem(moduleSource());
    const moves = dispatched(store, ReduxActionTypes.MOVE_TO_FOLDER_INIT);
    expect(moves).toHaveLength(1);
    expect(moves[0].payload).toEqual({ sourceFolderId: "f-tools", sourceId: "m-calc", folderId: "", moveFlag: true });
  });

  it("a drop without a removed source moves nothing, and reordering is not sent", () => {
    const { store } = mountPanel();
    nodeOf([1]).addSubItem(moduleSource());
    nodeOf([1]).moveItem(0, 1);
    expect(dispatched(store, ReduxActionTypes.MOVE_TO_FOLDER_INIT)).toHaveLength(0);
  });

  it("does not repeat a move: a second drop after the first starts from nothing", () => {
    const { store } = mountPanel();
    nodeOf([0]).deleteItem(0);
    nodeOf([1]).addSubItem(moduleSource());
    nodeOf([1]).addSubItem(moduleSource());
    expect(dispatched(store, ReduxActionTypes.MOVE_TO_FOLDER_INIT)).toHaveLength(1);
  });
});

describe("ModulePanel selection after a rename", () => {
  /** COV-DEF-326 precondition (holds before and after a fix): the name of a selected module opens its editor on click. */
  it("a selected module opens its name editor on the next click", () => {
    mountPanel();
    fireEvent.click(rowText("Alpha module"));
    fireEvent.click(rowText("Alpha module"));
    expect(screen.getByDisplayValue("Alpha module")).toBeInTheDocument();
  });

  // COV-DEF-326: after a module is renamed the panel stores the new NAME as the selected id, so the module is no longer
  // selected and its name cannot be edited again without selecting it once more (plans/coverage-defects.md)
  describe("COV-DEF-326", () => {
    let rowPath: string;

    beforeEach(() => {
      mountPanel();
      rowPath = rowOf("Alpha module").dataset.treePath!;
      fireEvent.click(rowText("Alpha module"));
      fireEvent.click(rowText("Alpha module"));
      const input = screen.getByDisplayValue("Alpha module");
      fireEvent.change(input, { target: { value: "Beta module" } });
      fireEvent.keyDown(input, { key: "Enter", code: "Enter", keyCode: 13 });
    });

    // the row is found by its place in the tree, so the test does not depend on whether the list shows the new name yet
    const rowAt = () => document.querySelector(`[data-tree-path="${rowPath}"]`) as HTMLElement;

    it.failing("COV-DEF-326: the renamed module stays selected, so its name opens the editor again", () => {
      fireEvent.click(rowAt().querySelector(".taco-edit-text-body") as HTMLElement);
      expect(rowAt().querySelector("input")).not.toBeNull();
    });
  });
});
