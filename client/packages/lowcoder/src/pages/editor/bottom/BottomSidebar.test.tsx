import "@testing-library/jest-dom";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { mountAppRoot, EMPTY_APP_DSL, MountedAppRoot } from "test/compHarness.test.helpers";
import { createTestStore } from "test/pageHarness.test.helpers";
import { mountGlobalInstances } from "test/editorShell/editorShell.test.helpers";
import { JS_CODE_ID } from "constants/datasourceConstants";
import { BottomResTypeEnum, BottomResComp } from "types/bottomRes";
import { trans } from "i18n";
import { trans as transDesign } from "i18n/design";
import { BottomSidebar } from "pages/editor/bottom/BottomSidebar";

jest.mock("components/DraggableTree/DraggableTree", () =>
  require("test/editorShell/editorShell.test.helpers").draggableTreeStandIn()
);

const { treeProps } = require("components/DraggableTree/DraggableTree") as { treeProps: () => any };

const LOG_TAG = "[BottomSidebar]";
const COLD_TEST_TIMEOUT_MS = 20000;

const QUERY = { id: "q1", name: "q1", compType: "js", datasourceId: JS_CODE_ID, comp: { script: "return 1" }, triggerType: "manual" };
const FOLDER = { id: "f1", name: "folder1" };
const DSL = {
  ...(EMPTY_APP_DSL as object),
  queries: [QUERY],
  tempStates: [{ name: "state1", value: "" }],
  transformers: [{ name: "transformer1", script: "return 1" }],
  folders: [FOLDER],
};

type Spies = { onCopy: jest.Mock; onDelete: jest.Mock; onSelect: jest.Mock; onOpenCreatePanel: jest.Mock };

function allItems(app: MountedAppRoot): BottomResComp[] {
  const state = app.editorState();
  return [
    ...state.getQueriesComp().getView(),
    ...state.getTempStatesComp().getView(),
    ...state.getTransformersComp().getView(),
    ...state.getFoldersComp().getView(),
  ] as unknown as BottomResComp[];
}

async function mountSidebar(options: { dsl?: unknown; snapshot?: boolean; onDeleteResult?: boolean } = {}) {
  mountGlobalInstances();
  const app = await mountAppRoot((options.dsl ?? DSL) as any);
  const spies: Spies = {
    onCopy: jest.fn(),
    // the owner of the list (BottomContent) deletes the resource and answers whether it did
    onDelete: jest.fn((type: BottomResTypeEnum, id: string) => {
      if (options.onDeleteResult === false) {
        return false;
      }
      app.editorState().getBottomResListComp(type).delete(id);
      return true;
    }),
    onSelect: jest.fn(),
    onOpenCreatePanel: jest.fn(),
  };
  const { store } = createTestStore({
    preloadedState: options.snapshot ? ({ ui: { appSnapshot: { showAppSnapshot: true } } } as any) : {},
  });
  const view = app.render({
    reduxStore: store,
    views: (root) => (
      <BottomSidebar refTreeComp={root.children.refTree} items={allItems(app)} {...spies} />
    ),
  });
  // The sidebar pushes the missing resources into the reference tree in its mount effect, which runs before the providers
  // of `mountAppRoot` listen for editor state changes: draw again so that the view sees the root the effect produced.
  act(() => app.editorState().setComp((root) => root));
  const expected = allItems(app).length;
  if (expected > 0) {
    await waitFor(() => expect(document.querySelectorAll("[data-tree-path]").length).toBeGreaterThanOrEqual(expected));
  }
  return { app, view, spies };
}

const rowNames = () =>
  Array.from(document.querySelectorAll("[data-tree-path]")).map((row) => ({
    path: (row as HTMLElement).dataset.treePath!,
    text: row.querySelector(".taco-edit-text-body")?.textContent ?? "",
  }));
const rowText = (name: string) => screen.getByText(name, { selector: ".taco-edit-text-body" });
const rowOf = (name: string) => rowText(name).closest("[data-tree-path]") as HTMLElement;
const treeIds = (app: MountedAppRoot) => (app.root().children.refTree as any).getAllValuesInTree() as string[];
const nodeOf = (path: number[]) => {
  let node = treeProps().node;
  path.forEach((index) => (node = node.items[index]));
  return node;
};

describe("BottomSidebar tree", () => {
  it("titles the list with the number of resources", async () => {
    await mountSidebar();
    expect(screen.getByText(`${trans("bottomPanel.title")} (4)`)).toBeInTheDocument();
  }, COLD_TEST_TIMEOUT_MS);

  it("puts every resource that is not in the reference tree into it, once each", async () => {
    const { app } = await mountSidebar();
    await waitFor(() => expect(treeIds(app).sort()).toEqual(["f1", "q1", "state1", "transformer1"]));
    console.log(LOG_TAG, "rows", rowNames());
    expect(rowNames()).toHaveLength(4);
  }, COLD_TEST_TIMEOUT_MS);

  it("keeps the order of an existing reference tree and nests what the tree nests", async () => {
    const dsl = {
      ...DSL,
      refTree: { value: "", items: [{ value: "f1", items: [{ value: "state1" }] }, { value: "q1", items: [] }, { value: "transformer1", items: [] }] },
    };
    await mountSidebar({ dsl });
    expect(rowNames()).toEqual([
      { path: "0", text: "folder1" },
      { path: "0-0", text: "state1" },
      { path: "1", text: "q1" },
      { path: "2", text: "transformer1" },
    ]);
  }, COLD_TEST_TIMEOUT_MS);

  it("drops tree entries whose resource no longer exists", async () => {
    const dsl = { ...DSL, refTree: { value: "", items: [{ value: "ghost", items: [] }, { value: "state1", items: [] }] } };
    const { app } = await mountSidebar({ dsl });
    await waitFor(() => expect(treeIds(app)).not.toContain("ghost"));
    expect(treeIds(app)).toContain("state1");
  }, COLD_TEST_TIMEOUT_MS);

  it("a folder row folds its content", async () => {
    const dsl = { ...DSL, refTree: { value: "", items: [{ value: "f1", items: [{ value: "state1" }] }, { value: "q1", items: [] }, { value: "transformer1", items: [] }] } };
    await mountSidebar({ dsl });
    expect(screen.getByText("state1", { selector: ".taco-edit-text-body" })).toBeInTheDocument();
    fireEvent.click(rowText("folder1"));
    expect(screen.queryByText("state1", { selector: ".taco-edit-text-body" })).not.toBeInTheDocument();
    fireEvent.click(rowText("folder1"));
    expect(screen.getByText("state1", { selector: ".taco-edit-text-body" })).toBeInTheDocument();
  }, COLD_TEST_TIMEOUT_MS);
});

describe("BottomSidebar actions", () => {
  it("selecting a row reports its type and id", async () => {
    const { spies } = await mountSidebar();
    fireEvent.click(rowText("state1"));
    expect(spies.onSelect).toHaveBeenCalledWith(BottomResTypeEnum.TempState, "state1");
    fireEvent.click(rowText("q1"));
    expect(spies.onSelect).toHaveBeenLastCalledWith(BottomResTypeEnum.Query, "q1");
  }, COLD_TEST_TIMEOUT_MS);

  it("clicking a folder selects it too", async () => {
    const { spies } = await mountSidebar();
    fireEvent.click(rowText("folder1"));
    expect(spies.onSelect).toHaveBeenCalledWith(BottomResTypeEnum.Folder, "f1");
  }, COLD_TEST_TIMEOUT_MS);

  async function openMenu(name: string) {
    const handle = rowOf(name).querySelector("[tabindex='-1']") as HTMLElement;
    fireEvent.mouseEnter(handle);
    fireEvent.click(handle);
    fireEvent.mouseOver(handle);
  }

  it("duplicate asks the owner of the list to copy the resource", async () => {
    const { spies } = await mountSidebar();
    await openMenu("state1");
    fireEvent.click(await screen.findByText(transDesign("duplicate")));
    expect(spies.onCopy).toHaveBeenCalledWith(BottomResTypeEnum.TempState, "state1");
  }, COLD_TEST_TIMEOUT_MS);

  it("a folder cannot be duplicated", async () => {
    await mountSidebar();
    await openMenu("folder1");
    expect(await screen.findByText(trans("delete"))).toBeInTheDocument();
    expect(screen.queryByText(transDesign("duplicate"))).not.toBeInTheDocument();
  }, COLD_TEST_TIMEOUT_MS);

  it("delete asks the owner, and removes the row from the tree only when the owner agrees", async () => {
    const { app, spies } = await mountSidebar();
    await waitFor(() => expect(treeIds(app)).toContain("state1"));
    await openMenu("state1");
    fireEvent.click(await screen.findByText(trans("delete")));
    expect(spies.onDelete).toHaveBeenCalledWith(BottomResTypeEnum.TempState, "state1");
    await waitFor(() => expect(treeIds(app)).not.toContain("state1"));
    expect(allItems(app).map((item) => item.name())).not.toContain("state1");
  }, COLD_TEST_TIMEOUT_MS);

  it("a refused delete leaves the tree as it was", async () => {
    const { app, spies } = await mountSidebar({ onDeleteResult: false });
    await waitFor(() => expect(treeIds(app)).toContain("state1"));
    await openMenu("state1");
    fireEvent.click(await screen.findByText(trans("delete")));
    expect(spies.onDelete).toHaveBeenCalledTimes(1);
    expect(treeIds(app)).toContain("state1");
  }, COLD_TEST_TIMEOUT_MS);

  it("the new button asks to open the create panel", async () => {
    const { spies } = await mountSidebar();
    fireEvent.click(screen.getByText(trans("newItem")));
    expect(spies.onOpenCreatePanel).toHaveBeenCalledTimes(1);
  }, COLD_TEST_TIMEOUT_MS);

  it("an empty list offers a link that opens the create panel", async () => {
    const { spies } = await mountSidebar({ dsl: EMPTY_APP_DSL });
    expect(screen.getByText(trans("query.noQueries"))).toBeInTheDocument();
    const links = screen.getAllByText(trans("newItem"));
    fireEvent.click(links[links.length - 1]);
    expect(spies.onOpenCreatePanel).toHaveBeenCalledTimes(1);
  }, COLD_TEST_TIMEOUT_MS);

  it("a snapshot view is read-only: new is disabled, there is no menu and no empty-list link", async () => {
    await mountSidebar({ snapshot: true });
    expect(screen.getByText(trans("newItem")).closest("button")).toBeDisabled();
    expect(rowOf("state1").querySelector("[tabindex='-1']")).toBeNull();
  }, COLD_TEST_TIMEOUT_MS);

  it("an empty list of a snapshot offers nothing to create", async () => {
    await mountSidebar({ dsl: EMPTY_APP_DSL, snapshot: true });
    expect(screen.queryByText(trans("query.noQueries"))).not.toBeInTheDocument();
  }, COLD_TEST_TIMEOUT_MS);
});

describe("BottomSidebar renaming", () => {
  async function startRename(app: MountedAppRoot, name: string, type: BottomResTypeEnum, id: string) {
    act(() => app.editorState().setSelectedBottomRes(id, type));
    fireEvent.click(rowText(name));
    return (await screen.findByDisplayValue(name)) as HTMLInputElement;
  }

  it("a resource can be renamed once it is the selected one", async () => {
    const { app } = await mountSidebar();
    const input = await startRename(app, "state1", BottomResTypeEnum.TempState, "state1");
    fireEvent.change(input, { target: { value: "counter" } });
    fireEvent.keyDown(input, { key: "Enter", code: "Enter", keyCode: 13 });
    await waitFor(() => expect(allItems(app).map((item) => item.name())).toContain("counter"));
    expect(allItems(app).map((item) => item.name())).not.toContain("state1");
  }, COLD_TEST_TIMEOUT_MS);

  // COV-DEF-331: after a resource is renamed the sidebar selects the OLD name, which no longer exists, so the editor panel
  // of the resource closes (plans/coverage-defects.md); BottomTabs, which renames the same resources, selects the new name
  describe("COV-DEF-331", () => {
    let app: MountedAppRoot;
    beforeEach(async () => {
      ({ app } = await mountSidebar());
      const input = await startRename(app, "state1", BottomResTypeEnum.TempState, "state1");
      fireEvent.change(input, { target: { value: "counter" } });
      fireEvent.keyDown(input, { key: "Enter", code: "Enter", keyCode: 13 });
      await waitFor(() => expect(allItems(app).map((item) => item.name())).toContain("counter"));
    });

    it.failing("COV-DEF-331: the renamed resource stays selected under its new name", () => {
      expect(app.editorState().selectedBottomResName).toBe("counter");
    });
  });

  it("a name that is already used is refused with a message and the name stays", async () => {
    const { app } = await mountSidebar();
    const input = await startRename(app, "state1", BottomResTypeEnum.TempState, "state1");
    fireEvent.change(input, { target: { value: "transformer1" } });
    expect(await screen.findByText(trans("comp.nameExists", { name: "transformer1" }))).toBeInTheDocument();
    fireEvent.keyDown(input, { key: "Enter", code: "Enter", keyCode: 13 });
    expect(allItems(app).map((item) => item.name())).toContain("state1");
  }, COLD_TEST_TIMEOUT_MS);

  it("a folder is renamed through its own rename, and an empty folder name is refused", async () => {
    const { app } = await mountSidebar();
    act(() => app.editorState().setSelectedBottomRes("f1", BottomResTypeEnum.Folder));
    fireEvent.click(rowOf("folder1").querySelector(".taco-edit-text-icon")!);
    const input = (await screen.findByDisplayValue("folder1")) as HTMLInputElement;
    fireEvent.change(input, { target: { value: "" } });
    expect(await screen.findByText(trans("comp.nameNotEmpty"))).toBeInTheDocument();
    fireEvent.change(input, { target: { value: "tools" } });
    fireEvent.keyDown(input, { key: "Enter", code: "Enter", keyCode: 13 });
    await waitFor(() => expect(allItems(app).map((item) => item.name())).toContain("tools"));
  }, COLD_TEST_TIMEOUT_MS);

  it("an unselected row is not editable", async () => {
    await mountSidebar();
    fireEvent.click(rowText("state1"));
    expect(screen.queryByDisplayValue("state1")).not.toBeInTheDocument();
  }, COLD_TEST_TIMEOUT_MS);
});

describe("BottomSidebar search", () => {
  it("the search icon shows a field, and the text keeps the matching rows only", async () => {
    await mountSidebar();
    const title = screen.getByText(`${trans("bottomPanel.title")} (4)`);
    const icon = title.parentElement!.querySelector("svg") as unknown as HTMLElement;
    fireEvent.click(icon);
    const field = screen.getByPlaceholderText("Search");
    fireEvent.change(field, { target: { value: "STATE" } });
    await waitFor(() => expect(rowNames().map((row) => row.text)).toEqual(["state1"]));
    expect(screen.getByTestId("draggable-tree")).toHaveAttribute("data-disabled", "true");
    expect(screen.getByTestId("draggable-tree")).toHaveAttribute("data-unfold-all", "true");
    fireEvent.click(icon);
    expect(screen.queryByPlaceholderText("Search")).not.toBeInTheDocument();
    await waitFor(() => expect(rowNames()).toHaveLength(4));
  }, COLD_TEST_TIMEOUT_MS);
});

describe("BottomSidebar drop rules", () => {
  async function ready() {
    const dsl = {
      ...DSL,
      refTree: { value: "", items: ["f1", "q1", "state1", "transformer1"].map((value) => ({ value, items: [] })) },
    };
    const mounted = await mountSidebar({ dsl });
    await waitFor(() => expect(treeProps().node.items.length).toBe(4));
    return mounted;
  }
  const folderNode = () => nodeOf([0]);
  const queryNode = () => nodeOf([1]);

  it("a folder takes resources inside but no folder, and sits among folders", async () => {
    await ready();
    const query = queryNode().data;
    const folder = folderNode().data;
    expect(folderNode().canDropIn(query)).toBe(true);
    expect(folderNode().canDropIn(folder)).toBe(false);
    expect(folderNode().canDropIn(undefined)).toBe(true);
    expect(folderNode().canDropBefore(folder)).toBe(true);
    expect(folderNode().canDropBefore(query)).toBe(false);
    expect(folderNode().canDropAfter(query)).toBe(true);
  }, COLD_TEST_TIMEOUT_MS);

  it("a resource takes nothing inside, accepts resources before it, and no folder after it", async () => {
    await ready();
    const query = queryNode().data;
    const folder = folderNode().data;
    expect(queryNode().canDropIn(query)).toBe(false);
    expect(queryNode().canDropBefore(query)).toBe(true);
    expect(queryNode().canDropBefore(folder)).toBe(false);
    expect(queryNode().canDropAfter(query)).toBe(true);
    expect(queryNode().canDropAfter(folder)).toBe(false);
  }, COLD_TEST_TIMEOUT_MS);

  it("adding, nesting, deleting and moving go to the reference tree", async () => {
    const { app } = await ready();
    const tree = () => (app.root().children.refTree as any).children.items.getView();
    const top = () => tree().map((item: any) => item.children.value.getView());
    const childrenOf = (index: number) => tree()[index].children.items.getView().map((child: any) => child.children.value.getView());
    expect(top()).toEqual(["f1", "q1", "state1", "transformer1"]);
    const query = nodeOf([1]).data;

    // "drop in" a folder: the folder gets the id as a sub item
    act(() => treeProps().node.items[0].addSubItem(query));
    expect(childrenOf(0)).toEqual(["q1"]);

    // the drag source leaves its place: the item at that index is removed
    act(() => treeProps().node.deleteItem(1));
    expect(top()).toEqual(["f1", "state1", "transformer1"]);

    // "drop after": the id is appended to the top level
    act(() => treeProps().node.addItem(query));
    expect(top()).toEqual(["f1", "state1", "transformer1", "q1"]);

    // reorder inside a list: the last item goes to the front
    act(() => treeProps().node.moveItem(3, 0));
    expect(top()).toEqual(["q1", "f1", "state1", "transformer1"]);
    expect(childrenOf(1)).toEqual(["q1"]);
  }, COLD_TEST_TIMEOUT_MS);
});
