import "@testing-library/jest-dom";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { mountAppRoot, EMPTY_APP_DSL, MountedAppRoot } from "test/compHarness.test.helpers";
import { createTestStore } from "test/pageHarness.test.helpers";
import { mountGlobalInstances } from "test/editorShell/editorShell.test.helpers";
import { JS_CODE_ID } from "constants/datasourceConstants";
import { BottomResTypeEnum } from "types/bottomRes";
import { trans } from "i18n";
import { trans as transDesign } from "i18n/design";
import { BottomContent, BottomSkeleton, EmptyQuery, EmptyQueryWithoutTab } from "pages/editor/bottom/BottomContent";

jest.mock("components/DraggableTree/DraggableTree", () =>
  require("test/editorShell/editorShell.test.helpers").draggableTreeStandIn()
);

const LOG_TAG = "[BottomContent]";
const COLD_TEST_TIMEOUT_MS = 20000;

const QUERY = { id: "q1", name: "q1", compType: "js", datasourceId: JS_CODE_ID, comp: { script: "return 1" }, triggerType: "manual" };
const DATASOURCE_ID = "ds-1";
const DSL = {
  ...(EMPTY_APP_DSL as object),
  queries: [QUERY],
  tempStates: [{ name: "state1", value: "" }],
  transformers: [{ name: "transformer1", script: "return 1" }],
  folders: [{ id: "f1", name: "folder1" }],
};

async function mountContent(options: { dsl?: unknown; datasources?: unknown[]; snapshot?: boolean } = {}) {
  mountGlobalInstances();
  const app = await mountAppRoot((options.dsl ?? DSL) as any);
  const { store } = createTestStore({
    preloadedState: {
      entities: { datasource: { data: options.datasources ?? [] } },
      ...(options.snapshot ? { ui: { appSnapshot: { showAppSnapshot: true } } } : {}),
    } as any,
  });
  const view = app.render({ reduxStore: store, views: () => <BottomContent /> });
  // BottomSidebar fills the reference tree in its mount effect; draw again once it has (see BottomSidebar.test.tsx)
  act(() => app.editorState().setComp((root) => root));
  await waitFor(() => expect(document.querySelectorAll("[data-tree-path]").length).toBeGreaterThan(0));
  return { app, view };
}

const rowText = (name: string) => screen.getByText(name, { selector: ".taco-edit-text-body" });
const names = (app: MountedAppRoot, type: BottomResTypeEnum) =>
  app.editorState().getBottomResListComp(type).items().map((item) => item.name());
const select = (app: MountedAppRoot, id: string, type: BottomResTypeEnum) => act(() => app.editorState().setSelectedBottomRes(id, type));

describe("BottomContent", () => {
  it("shows the empty hint on the right while nothing is selected", async () => {
    await mountContent();
    expect(screen.getByText(trans("bottomPanel.noSelectedQuery"))).toBeInTheDocument();
    expect(screen.getByText(trans("bottomPanel.run")).closest("button")).toBeDisabled();
  }, COLD_TEST_TIMEOUT_MS);

  it("selecting a row opens the editor of that resource on the right", async () => {
    const { app } = await mountContent();
    fireEvent.click(rowText("transformer1"));
    expect(app.editorState().selectedBottomResName).toBe("transformer1");
    expect(app.editorState().selectedBottomResType).toBe(BottomResTypeEnum.Transformer);
    await waitFor(() => expect(screen.queryByText(trans("bottomPanel.noSelectedQuery"))).not.toBeInTheDocument());
  }, COLD_TEST_TIMEOUT_MS);

  it("selecting a query opens it with its tabs", async () => {
    const { app } = await mountContent();
    fireEvent.click(rowText("q1"));
    expect(app.editorState().selectedBottomResType).toBe(BottomResTypeEnum.Query);
    expect(await screen.findByText(trans("query.generalTab"), undefined, { timeout: 4000 })).toBeInTheDocument();
  }, COLD_TEST_TIMEOUT_MS);

  describe("creating", () => {
    const openCreatePanel = () => fireEvent.click(screen.getAllByText(trans("newItem"))[0]);

    it("the new button opens the create panel, and the close icon closes it", async () => {
      await mountContent();
      expect(screen.queryByText(trans("query.newQuery"))).not.toBeInTheDocument();
      openCreatePanel();
      expect(screen.getByText(trans("query.newQuery"))).toBeInTheDocument();
      const title = screen.getByText(trans("query.newQuery"));
      fireEvent.click(title.parentElement!.querySelector("svg") as unknown as HTMLElement);
      await waitFor(() => expect(screen.queryByText(trans("query.newQuery"))).not.toBeInTheDocument());
    }, COLD_TEST_TIMEOUT_MS);

    it("a temporary state is added, selected, and the panel closes", async () => {
      const { app } = await mountContent();
      openCreatePanel();
      fireEvent.click(screen.getAllByText(trans("query.tempState"))[0]);
      await waitFor(() => expect(names(app, BottomResTypeEnum.TempState)).toHaveLength(2));
      console.log(LOG_TAG, "states after create", names(app, BottomResTypeEnum.TempState));
      expect(app.editorState().selectedBottomResType).toBe(BottomResTypeEnum.TempState);
      expect(screen.queryByText(trans("query.newQuery"))).not.toBeInTheDocument();
    }, COLD_TEST_TIMEOUT_MS);

    it("a transformer is added the same way", async () => {
      const { app } = await mountContent();
      openCreatePanel();
      fireEvent.click(screen.getAllByText(trans("query.transformer"))[0]);
      await waitFor(() => expect(names(app, BottomResTypeEnum.Transformer)).toHaveLength(2));
    }, COLD_TEST_TIMEOUT_MS);

    it("a JavaScript query is added and its reference lands in the tree", async () => {
      const { app } = await mountContent();
      openCreatePanel();
      fireEvent.click(screen.getAllByText(trans("query.executeJSCode"))[0]);
      await waitFor(() => expect(names(app, BottomResTypeEnum.Query)).toHaveLength(2));
      const added = names(app, BottomResTypeEnum.Query).find((name) => name !== "q1")!;
      expect((app.root().children.refTree as any).getAllValuesInTree()).toContain(added);
    }, COLD_TEST_TIMEOUT_MS);

    it("a new resource created while a folder is selected goes into that folder", async () => {
      const { app } = await mountContent();
      select(app, "f1", BottomResTypeEnum.Folder);
      // a selected folder shows the create panel by itself
      await screen.findByText(trans("query.newQuery"));
      fireEvent.click(screen.getAllByText(trans("query.tempState"))[0]);
      await waitFor(() => expect(names(app, BottomResTypeEnum.TempState)).toHaveLength(2));
      const created = names(app, BottomResTypeEnum.TempState).find((name) => name !== "state1")!;
      const tree = (app.root().children.refTree as any).children.items.getView();
      const folder = tree.find((item: any) => item.children.value.getView() === "f1");
      expect(folder.children.items.getView().map((child: any) => child.children.value.getView())).toContain(created);
    }, COLD_TEST_TIMEOUT_MS);

    it("a new folder is placed after the existing folders, not inside a folder", async () => {
      const { app } = await mountContent();
      select(app, "f1", BottomResTypeEnum.Folder);
      await screen.findByText(trans("query.newQuery"));
      fireEvent.click(screen.getAllByText(trans("query.folder"))[0]);
      await waitFor(() => expect(names(app, BottomResTypeEnum.Folder)).toHaveLength(2));
      const created = app.editorState().getFoldersComp().items().find((folder) => folder.name() !== "folder1")!.id();
      const tree = (app.root().children.refTree as any).children.items.getView();
      const top = tree.map((item: any) => item.children.value.getView());
      expect(top).toContain(created);
      const folder = tree.find((item: any) => item.children.value.getView() === "f1");
      expect(folder.children.items.getView().map((child: any) => child.children.value.getView())).not.toContain(created);
    }, COLD_TEST_TIMEOUT_MS);

    it("a datasource of the app is offered, and not one created by the system", async () => {
      await mountContent({
        datasources: [
          { datasource: { id: DATASOURCE_ID, name: "Main DB", type: "mysql", creationSource: 1, datasourceConfig: {} } },
          { datasource: { id: "ds-sys", name: "System DB", type: "mysql", creationSource: 2, datasourceConfig: {} } },
        ],
      });
      openCreatePanel();
      expect(screen.getByText("Main DB")).toBeInTheDocument();
      expect(screen.queryByText("System DB")).not.toBeInTheDocument();
    }, COLD_TEST_TIMEOUT_MS);
  });

  describe("copying and deleting", () => {
    async function openMenu(name: string) {
      const handle = rowText(name).closest("[data-tree-path]")!.querySelector("[tabindex='-1']") as HTMLElement;
      fireEvent.mouseEnter(handle);
      fireEvent.click(handle);
      fireEvent.mouseOver(handle);
    }

    it("duplicate copies the resource, with its content, under a new name", async () => {
      const dsl = { ...DSL, tempStates: [{ name: "state1", value: "kept value" }] };
      const { app } = await mountContent({ dsl });
      await openMenu("state1");
      fireEvent.click(await screen.findByText(transDesign("duplicate")));
      await waitFor(() => expect(names(app, BottomResTypeEnum.TempState)).toHaveLength(2));
      const [original, copy] = [
        names(app, BottomResTypeEnum.TempState).find((name) => name === "state1")!,
        names(app, BottomResTypeEnum.TempState).find((name) => name !== "state1")!,
      ];
      expect(original).toBe("state1");
      expect(copy).not.toBe("state1");
      const valueOf = (name: string) =>
        (app.editorState().getTempStatesComp().items().find((item) => item.name() === name) as any).children.value.getView().value;
      expect(valueOf(copy)).toBe("kept value");
      expect(valueOf("state1")).toBe("kept value");
    }, COLD_TEST_TIMEOUT_MS);

    it("delete removes the resource, its row and its place in the tree", async () => {
      const { app } = await mountContent();
      await openMenu("transformer1");
      fireEvent.click(await screen.findByText(trans("delete")));
      await waitFor(() => expect(names(app, BottomResTypeEnum.Transformer)).toEqual([]));
      await waitFor(() => expect((app.root().children.refTree as any).getAllValuesInTree()).not.toContain("transformer1"));
      await waitFor(() => expect(screen.queryByText("transformer1", { selector: ".taco-edit-text-body" })).not.toBeInTheDocument());
    }, COLD_TEST_TIMEOUT_MS);

    it("a folder with content cannot be deleted, the user is told why", async () => {
      const dsl = {
        ...DSL,
        refTree: { value: "", items: [{ value: "f1", items: [{ value: "state1" }] }, { value: "q1", items: [] }, { value: "transformer1", items: [] }] },
      };
      const { app } = await mountContent({ dsl });
      await openMenu("folder1");
      fireEvent.click(await screen.findByText(trans("delete")));
      expect(await screen.findByText(trans("query.folderNotEmpty"))).toBeInTheDocument();
      expect(names(app, BottomResTypeEnum.Folder)).toEqual(["folder1"]);
    }, COLD_TEST_TIMEOUT_MS);

    it("an empty folder is deleted", async () => {
      const { app } = await mountContent();
      await openMenu("folder1");
      fireEvent.click(await screen.findByText(trans("delete")));
      await waitFor(() => expect(names(app, BottomResTypeEnum.Folder)).toEqual([]));
    }, COLD_TEST_TIMEOUT_MS);
  });

  // COV-DEF-332: the resource list is reversed in place for the "recently used" shortcuts, and the sidebar receives the same
  // reversed array (plans/coverage-defects.md)
  describe("COV-DEF-332", () => {
    beforeEach(async () => {
      await mountContent();
    }, COLD_TEST_TIMEOUT_MS);

    const listedNames = () =>
      Array.from(document.querySelectorAll("[data-tree-path] .taco-edit-text-body")).map((node) => node.textContent);

    it("COV-DEF-332 precondition: the sidebar lists every resource once", () => {
      expect(screen.getByText(`${trans("bottomPanel.title")} (4)`)).toBeInTheDocument();
      expect(listedNames().slice().sort()).toEqual(["folder1", "q1", "state1", "transformer1"]);
    });

    // the contract is the order in which the panel collects the resources (queries, states, transformers, folders); the in-place
    // reverse() made for the "recently used" shortcuts also reverses the array handed to the sidebar
    it.failing("COV-DEF-332: resources missing from the tree are listed in the order they were collected", () => {
      expect(listedNames()).toEqual(["q1", "state1", "transformer1", "folder1"]);
    });
  });

  describe("in a snapshot", () => {
    let app: MountedAppRoot;

    beforeEach(async () => {
      ({ app } = await mountContent({ snapshot: true }));
    }, COLD_TEST_TIMEOUT_MS);

    it("the new button is disabled and nothing was added", () => {
      expect(screen.getAllByText(trans("newItem"))[0].closest("button")).toBeDisabled();
      expect(app.editorState().getTempStatesComp().getView()).toHaveLength(1);
    });

    it("COV-DEF-339 precondition: selecting a folder selects it", () => {
      select(app, "folder1", BottomResTypeEnum.Folder);
      expect(app.editorState().selectedBottomResType).toBe(BottomResTypeEnum.Folder);
    });

    // COV-DEF-339: a selected folder opens the create panel (`isFolderSelected`), without the snapshot check the
    // "new" button has, so resources can be added to the history view (plans/coverage-defects.md)
    describe("with a selected folder", () => {
      beforeEach(() => {
        select(app, "folder1", BottomResTypeEnum.Folder);
      });

      it.failing("COV-DEF-339: the create panel stays closed", () => {
        expect(screen.queryByText(trans("query.newQuery"))).not.toBeInTheDocument();
      });
    });
  });
});

describe("BottomContent static parts", () => {
  it("the skeleton keeps the layout of the panel while it loads", () => {
    const { container } = render(<BottomSkeleton />);
    expect(container.firstElementChild?.children).toHaveLength(3);
  });

  it("the empty hints show the no-query text, with and without the tab bar", () => {
    const { container } = render(<>{EmptyQuery}</>);
    expect(within(container).getByText(trans("bottomPanel.noSelectedQuery"))).toBeInTheDocument();
    expect(within(container).getByText(trans("bottomPanel.run")).closest("button")).toBeDisabled();
    const second = render(<>{EmptyQueryWithoutTab}</>);
    expect(within(second.container).getByText(trans("bottomPanel.noSelectedQuery"))).toBeInTheDocument();
    expect(within(second.container).queryByText(trans("bottomPanel.run"))).not.toBeInTheDocument();
  });
});
