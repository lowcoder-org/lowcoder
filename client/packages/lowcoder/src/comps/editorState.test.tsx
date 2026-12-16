import { act } from "@testing-library/react";
import { trans } from "i18n";
import { BottomResTypeEnum } from "types/bottomRes";
import { mountAppRoot, type MountedAppRoot } from "test/compHarness.test.helpers";
import { registerRestorer, restoreLocalStorageItem } from "test/teardown.test.helpers";
import { simpleContainerData } from "comps/comps/containerComp/containerFixtures.test.helpers";
import { createEditorStore } from "comps/editorStore";
import { EditorState } from "./editorState";

// cold app mounting runs slower under the full suite's load: each test that mounts an app has its own timeout
const TEST_TIMEOUT_MS = 20000;
const slowIt = (name: string, body: (() => Promise<unknown>) | (() => void)) =>
  it(name, body as jest.ProvidesCallback, TEST_TIMEOUT_MS);

const TEXT_ID = "t1";
const CONTAINER_ID = "c1";
const INNER_ID = "in1";
const TEXT_NAME = "text1";
const CONTAINER_NAME = "container1";
const INNER_NAME = "innerText";
const DRAWER_NAME = "drawer1";
const STATE_NAME = "state1";
const TRANSFORMER_NAME = "transformer1";
const QUERY_NAME = "query1";
const QUERY_VARIABLE = "queryVar";
const FOLDER_NAME = "folder1";
const RESPONDER_NAME = "dataResponder1";

const layoutOf = (id: string, x: number, y: number, w = 6, h = 5) => ({ i: id, x, y, w, h });

const DSL = {
  ui: {
    items: {
      [TEXT_ID]: { compType: "text", name: TEXT_NAME, comp: { text: "hello" } },
      [CONTAINER_ID]: {
        compType: "container",
        name: CONTAINER_NAME,
        comp: { container: { showHeader: false, body: { 0: { view: simpleContainerData([{ id: INNER_ID, name: INNER_NAME, text: "inner" }]) } } } },
      },
    },
    layout: { [TEXT_ID]: layoutOf(TEXT_ID, 0, 0), [CONTAINER_ID]: layoutOf(CONTAINER_ID, 0, 5, 12, 10) },
  },
  hooks: [{ compType: "drawer", name: DRAWER_NAME, comp: { visible: "false" } }],
  queries: [
    {
      id: `id-${QUERY_NAME}`,
      name: QUERY_NAME,
      compType: "js",
      datasourceId: "",
      comp: { script: "return 7" },
      triggerType: "manual",
      variables: [{ key: QUERY_VARIABLE, value: "1" }],
    },
  ],
  tempStates: [{ name: STATE_NAME, value: "abc" }],
  transformers: [{ name: TRANSFORMER_NAME, script: "return 1" }],
  dataResponders: [{ name: RESPONDER_NAME }],
  folders: [{ id: "folder-id-1", name: FOLDER_NAME }],
};

async function mount(dsl: unknown = DSL, options: { isModule?: boolean } = {}) {
  return mountAppRoot(dsl as any, options);
}

const namesIn = (container: { realSimpleContainer: () => any }) =>
  Object.values(container.realSimpleContainer().children.items.children)
    .map((item: any) => item.children.name.getView() as string)
    .sort();
const uiTopNames = (app: MountedAppRoot) =>
  Object.values(app.root().children.ui.getComp()!.realSimpleContainer()!.children.items.children)
    .map((item: any) => item.children.name.getView() as string)
    .sort();

describe("EditorState: store-backed state", () => {
  slowIt("starts with the defaults of the store", async () => {
    const app = await mount();
    const state = app.editorState();
    expect(state.showPropertyPane).toBe(false);
    expect(state.selectedCompNames.size).toBe(0);
    expect(state.selectSource).toBeUndefined();
    expect(state.isDragging).toBe(false);
    expect(state.draggingCompType).toBe("button");
    expect(state.forceShowGrid).toBe(false);
    expect(state.disableInteract).toBe(false);
    expect(state.selectedBottomResName).toBe("");
    expect(state.selectedBottomResType).toBeUndefined();
    expect(state.showResultCompName).toBe("");
    expect(state.deviceType).toBe("desktop");
    expect(state.deviceOrientation).toBe("portrait");
    expect(state.showGridLines()).toBe(false);
  });

  slowIt("writes every setter through to the store and reads it back", async () => {
    const app = await mount();
    const state = app.editorState();

    state.setDeviceType("tablet");
    state.setDeviceOrientation("landscape");
    state.setDraggingCompType("table");
    state.setForceShowGrid(true);
    state.setDisableInteract(true);
    state.setShowPropertyPane(true);
    state.setSelectedBottomRes(QUERY_NAME, BottomResTypeEnum.Query);
    state.setShowResultCompName(QUERY_NAME);
    state.setSelectedCompNames(new Set([TEXT_NAME]), "leftPanel");

    expect(app.store.getState().deviceType).toBe("tablet");
    expect(state.deviceType).toBe("tablet");
    expect(state.deviceOrientation).toBe("landscape");
    // choosing a comp type to drag starts the drag
    expect(state.draggingCompType).toBe("table");
    expect(state.isDragging).toBe(true);
    expect(state.forceShowGrid).toBe(true);
    expect(state.disableInteract).toBe(true);
    expect(state.selectedBottomResName).toBe(QUERY_NAME);
    expect(state.selectedBottomResType).toBe(BottomResTypeEnum.Query);
    expect(state.showResultCompName).toBe(QUERY_NAME);
    expect(Array.from(state.selectedCompNames)).toEqual([TEXT_NAME]);
    expect(state.selectSource).toBe("leftPanel");
    expect(state.showPropertyPane).toBe(true);
    expect(state.showGridLines()).toBe(true);

    state.setDragging(false);
    state.setForceShowGrid(false);
    expect(state.showGridLines()).toBe(false);
    state.setShowResultCompName(undefined);
    expect(state.showResultCompName).toBeUndefined();
  });

  slowIt("builds its own store when none is given", () => {
    const setState = jest.fn();
    // a root comp is not needed for the store-backed getters
    const state = new EditorState({} as any, setState, true);
    state.setDeviceType("mobile");
    expect(state.deviceType).toBe("mobile");
    expect(new EditorState({} as any, setState, true, createEditorStore()).deviceType).toBe("desktop");
  });
});

describe("EditorState: collision status in local storage", () => {
  slowIt("an app root saves the disableCollision setting of its dsl", async () => {
    restoreLocalStorageItem("disableCollision");
    localStorage.removeItem("disableCollision");
    await mount({ ...DSL, settings: { disableCollision: true } });
    expect(localStorage.getItem("disableCollision")).toBe("true");
  });

  slowIt("an app root writes false when the setting is not in the dsl", async () => {
    restoreLocalStorageItem("disableCollision");
    localStorage.setItem("disableCollision", "true");
    const app = await mount();
    expect(app.editorState().getCollisionStatus()).toBe(false);
    expect(localStorage.getItem("disableCollision")).toBe("false");
  });

  slowIt("a module root leaves the value of the app alone", async () => {
    restoreLocalStorageItem("disableCollision");
    localStorage.setItem("disableCollision", "true");
    await mount(DSL, { isModule: true });
    expect(localStorage.getItem("disableCollision")).toBe("true");
  });

  slowIt("reads the setting from the app settings comp", async () => {
    const app = await mount({ ...DSL, settings: { disableCollision: true } });
    expect(app.editorState().getCollisionStatus()).toBe(true);
    expect(app.editorState().getAppSettings().disableCollision).toBe(true);
  });
});

describe("EditorState: comps of the page", () => {
  slowIt("lists the ui comps and the hook comps in the comp map", async () => {
    const app = await mount();
    const state = app.editorState();
    const names = Object.values(state.getAllCompMap()).map((item: any) => item.children.name.getView());
    expect(names).toEqual(expect.arrayContaining([TEXT_NAME, CONTAINER_NAME, INNER_NAME, DRAWER_NAME]));
  });

  slowIt("the ui comp map holds the ui hooks (drawer) but not the hooks of other categories", async () => {
    const app = await mount();
    const state = app.editorState();
    const names = Object.values(state.getAllUICompMap()).map((item: any) => item.children.name.getView());
    const hookNameOf = (type: string) => state.hooksCompInfoList().find((item) => item.type === type)!.name;
    expect(names).toEqual(expect.arrayContaining([TEXT_NAME, CONTAINER_NAME, INNER_NAME, DRAWER_NAME]));
    expect(names).not.toContain(hookNameOf("localStorage"));
    expect(names).not.toContain(hookNameOf("currentUser"));
  });

  slowIt("finds a ui comp by name, nested ones too", async () => {
    const app = await mount();
    const state = app.editorState();
    expect((state.getUICompByName(TEXT_NAME) as any).children.compType.getView()).toBe("text");
    expect((state.getUICompByName(INNER_NAME) as any).children.compType.getView()).toBe("text");
    expect(state.getUICompByName("missing")).toBeUndefined();
  });

  slowIt("describes the ui comps with their exposing values", async () => {
    const app = await mount();
    const info = app.editorState().uiCompInfoList();
    const text = info.find((item) => item.name === TEXT_NAME)!;
    expect(text.type).toBe("text");
    expect(text.data).toMatchObject({ text: "hello" });
    expect(Object.keys(text.dataDesc)).toContain("text");
    expect(info.map((item) => item.name)).toEqual(expect.arrayContaining([CONTAINER_NAME, INNER_NAME]));
  });

  slowIt("describes the hook comps", async () => {
    const app = await mount();
    const info = app.editorState().hooksCompInfoList();
    expect(info.map((item) => [item.name, item.type])).toEqual(expect.arrayContaining([[DRAWER_NAME, "drawer"]]));
    // the singleton hooks of the app are listed with the drawer
    expect(info.map((item) => item.type)).toEqual(expect.arrayContaining(["localStorage", "currentUser"]));
    expect(Object.keys(info.find((item) => item.name === DRAWER_NAME)!.dataDesc)).toContain("visible");
  });

  slowIt("generates names that continue the numbering of the page", async () => {
    const app = await mount();
    const generator = app.editorState().getNameGenerator();
    expect(generator.genItemName("text")).toBe("text2");
    expect(generator.genItemName("text")).toBe("text3");
    expect(generator.genItemName("button")).toBe("button1");
    expect(Object.keys(app.editorState().nameAndExposingInfo())).toEqual(
      expect.arrayContaining([TEXT_NAME, INNER_NAME, STATE_NAME, TRANSFORMER_NAME, QUERY_NAME])
    );
  });
});

describe("EditorState: selection", () => {
  slowIt("selects comps by name and tells whether one is selected", async () => {
    const app = await mount();
    const state = app.editorState();
    state.setSelectedCompNames(new Set([TEXT_NAME]));

    expect(Object.values(state.selectedComps()).map((item: any) => item.children.name.getView())).toEqual([TEXT_NAME]);
    expect((state.isCompSelected(TEXT_NAME) as any).children.name.getView()).toBe(TEXT_NAME);
    expect(state.isCompSelected(CONTAINER_NAME)).toBeUndefined();
    expect(state.isCompSelected("missing")).toBeUndefined();
  });

  slowIt("a single selected comp is the selected comp, several are none, and an explicit set overrides", async () => {
    const app = await mount();
    const state = app.editorState();
    state.setSelectedCompNames(new Set([TEXT_NAME]));
    expect((state.selectedComp() as any).children.name.getView()).toBe(TEXT_NAME);

    state.setSelectedCompNames(new Set([TEXT_NAME, CONTAINER_NAME]));
    expect(state.selectedComp()).toBeUndefined();
    expect((state.selectedComp(new Set([CONTAINER_NAME])) as any).children.name.getView()).toBe(CONTAINER_NAME);
  });

  slowIt("the selected comp is the layout's own comp when the layout is not a plain page", async () => {
    const app = await mount();
    const state = app.editorState();
    const uiComp = state.getUIComp();
    const spy = jest.spyOn(uiComp.children.compType, "getView").mockReturnValue("nav" as any);
    registerRestorer(() => spy.mockRestore());

    expect(state.selectedComp() === uiComp.children.comp).toBe(true);
  });

  slowIt("selects the page container when nothing is selected", async () => {
    const app = await mount();
    const state = app.editorState();
    expect(state.selectedContainer() === state.getUIComp().getComp()).toBe(true);
  });

  slowIt("selects the container itself when exactly one container is selected", async () => {
    const app = await mount();
    const state = app.editorState();
    state.setSelectedCompNames(new Set([CONTAINER_NAME]));
    const containerItem: any = state.getUICompByName(CONTAINER_NAME);
    // the same comp object, compared by identity (a failing toBe would try to print a whole comp)
    expect(state.selectedContainer() === containerItem.children.comp).toBe(true);
  });

  slowIt("selects the container that holds the selected comp", async () => {
    const app = await mount();
    const state = app.editorState();
    state.setSelectedCompNames(new Set([INNER_NAME]));
    // compared by the names inside: comps are far too large to print when an assertion fails
    expect(namesIn(state.selectedContainer() as any)).toEqual([INNER_NAME]);
  });

  slowIt("selecting a comp that is not a container selects its parent container", async () => {
    const app = await mount();
    const state = app.editorState();
    state.setSelectedCompNames(new Set([TEXT_NAME]));
    expect(state.selectedContainer() === state.getUIComp().getComp()).toBe(true);
  });

  slowIt("finds the container of a key, in the page and among the hooks", async () => {
    const app = await mount();
    const state = app.editorState();
    expect(state.findContainer(TEXT_ID) === state.getUIComp().getComp()).toBe(true);
    expect(state.findContainer("no-such-key")).toBeUndefined();
  });

  slowIt("finds the container item above a comp by name, optionally of one comp type", async () => {
    const app = await mount();
    const state = app.editorState();
    const nameOf = (item: any) => item?.children.name.getView();
    expect(nameOf(state.findUIParentContainer(INNER_NAME))).toBe(CONTAINER_NAME);
    expect(nameOf(state.findUIParentContainer(INNER_NAME, "container"))).toBe(CONTAINER_NAME);
    expect(state.findUIParentContainer(INNER_NAME, "tabbedContainer")).toBeFalsy();
    expect(state.findUIParentContainer("missing")).toBeFalsy();
  });

  slowIt("exposes the position parameters of the canvas", async () => {
    const app = await mount();
    const params = app.editorState().canvasPositionParams();
    expect(params).toEqual(expect.objectContaining({ cols: expect.any(Number), rowHeight: expect.any(Number) }));
  });

  slowIt("tells the app type and whether the root is a module", async () => {
    const app = await mount();
    expect(app.editorState().getAppType()).toBe("normal");
    expect(app.editorState().isModule()).toBe(false);
    expect(app.editorState().getModuleLayoutComp()).toBeUndefined();
  });

  slowIt("a module root is a module", async () => {
    const module = await mount(
      {
        ui: { compType: "module", comp: { container: simpleContainerData([{ id: TEXT_ID, name: TEXT_NAME, text: "m" }]) } },
        hooks: [],
      },
      { isModule: true }
    );
    expect(module.editorState().isModule()).toBe(true);
    expect(module.editorState().getAppType()).toBe("module");
    expect(module.editorState().getModuleLayoutComp()).toBeDefined();
  });
});

describe("EditorState: bottom resources", () => {
  slowIt("lists each kind of resource with its type, exposing values and descriptions", async () => {
    const app = await mount();
    const state = app.editorState();

    const queries = state.queryCompInfoList();
    expect(queries.map((item) => [item.name, item.type])).toEqual([[QUERY_NAME, BottomResTypeEnum.Query]]);
    expect(state.getTempStateCompInfoList().map((item) => [item.name, item.type])).toEqual([[STATE_NAME, BottomResTypeEnum.TempState]]);
    expect(state.getTransformerCompInfoList().map((item) => [item.name, item.type])).toEqual([
      [TRANSFORMER_NAME, BottomResTypeEnum.Transformer],
    ]);
    expect(state.getDataResponderInfoList().map((item) => [item.name, item.type])).toEqual([
      [RESPONDER_NAME, BottomResTypeEnum.DateResponder],
    ]);
    const all = state.bottomResComInfoList();
    expect(all.map((item) => item.name)).toEqual([QUERY_NAME, STATE_NAME, TRANSFORMER_NAME, RESPONDER_NAME]);
    expect(state.getTempStateCompInfoList()[0].data).toEqual(expect.anything());
  });

  slowIt("returns the list comp of each resource type", async () => {
    const app = await mount();
    const state = app.editorState();
    const same = (left: unknown, right: unknown) => left === right;
    expect(same(state.getBottomResListComp(BottomResTypeEnum.Query), state.getQueriesComp())).toBe(true);
    expect(same(state.getBottomResListComp(BottomResTypeEnum.TempState), state.getTempStatesComp())).toBe(true);
    expect(same(state.getBottomResListComp(BottomResTypeEnum.Transformer), state.getTransformersComp())).toBe(true);
    expect(same(state.getBottomResListComp(BottomResTypeEnum.DateResponder), state.getDataRespondersComp())).toBe(true);
    expect(same(state.getBottomResListComp(BottomResTypeEnum.Folder), state.getFoldersComp())).toBe(true);
    // each accessor reads its own child of the root
    expect(same(state.getQueriesComp(), app.root().children.queries)).toBe(true);
    expect(same(state.getFoldersComp(), app.root().children.folders)).toBe(true);
    expect(same(state.getAppSettingsComp(), app.root().children.settings)).toBe(true);
    expect(same(state.getHooksComp(), app.root().children.hooks)).toBe(true);
  });

  slowIt("finds a resource by name over every list, and none for an unknown name", async () => {
    const app = await mount();
    const state = app.editorState();
    expect(state.getBottomResComp(STATE_NAME)?.name()).toBe(STATE_NAME);
    expect(state.getBottomResComp(FOLDER_NAME)?.name()).toBe(FOLDER_NAME);
    expect(state.getBottomResComp("missing")).toBeUndefined();
  });

  slowIt("the selected resource follows the selection of the bottom panel", async () => {
    const app = await mount();
    const state = app.editorState();
    expect(state.selectedBottomResComp()).toBeUndefined();
    state.setSelectedBottomRes(TRANSFORMER_NAME, BottomResTypeEnum.Transformer);
    expect(state.selectedBottomResComp()?.name()).toBe(TRANSFORMER_NAME);
    const listComp: any = state.getTransformersComp();
    expect(state.getBottomResItemFromList(listComp)?.name()).toBe(TRANSFORMER_NAME);
    expect(state.getBottomResItemFromList(state.getTempStatesComp() as any)).toBeUndefined();
  });

  slowIt("the selected query is only a query that is selected as one", async () => {
    const app = await mount();
    const state = app.editorState();
    expect(state.selectedQueryComp()).toBeUndefined();
    state.setSelectedBottomRes(STATE_NAME, BottomResTypeEnum.TempState);
    expect(state.selectedQueryComp()).toBeUndefined();
    state.setSelectedBottomRes("", BottomResTypeEnum.Query);
    expect(state.selectedQueryComp()).toBeUndefined();
    state.setSelectedBottomRes("missing", BottomResTypeEnum.Query);
    expect(state.selectedQueryComp()).toBeUndefined();
    state.setSelectedBottomRes(QUERY_NAME, BottomResTypeEnum.Query);
    expect(state.selectedQueryComp()?.children.name.getView()).toBe(QUERY_NAME);
  });

  slowIt("the selected or first query falls back to the first query", async () => {
    const app = await mount();
    const state = app.editorState();
    expect(state.selectedOrFirstQueryComp().children.name.getView()).toBe(QUERY_NAME);
    state.setSelectedBottomRes(QUERY_NAME, BottomResTypeEnum.Query);
    expect(state.selectedOrFirstQueryComp().children.name.getView()).toBe(QUERY_NAME);
  });

  slowIt("the shown result is the resource of the result name, the default being the current name", async () => {
    const app = await mount();
    const state = app.editorState();
    expect(state.showResultComp()).toBeUndefined();
    state.setShowResultCompName(STATE_NAME);
    expect(state.showResultComp()?.name()).toBe(STATE_NAME);
    expect(state.showResultComp(TRANSFORMER_NAME)?.name()).toBe(TRANSFORMER_NAME);
    expect(state.showResultComp("missing")).toBeUndefined();
  });
});

describe("EditorState: renaming", () => {
  slowIt("accepts a free name and the unchanged name", async () => {
    const app = await mount();
    const state = app.editorState();
    expect(state.checkRename(TEXT_NAME, "title")).toBe("");
    expect(state.checkRename(TEXT_NAME, TEXT_NAME)).toBe("");
  });

  slowIt("refuses an invalid name with the message of the name check", async () => {
    const app = await mount();
    const message = app.editorState().checkRename(TEXT_NAME, "1bad");
    expect(message).not.toBe("");
    expect(message).not.toBe(trans("comp.nameExists", { name: "1bad" }));
  });

  slowIt("refuses the name of another comp", async () => {
    const app = await mount();
    expect(app.editorState().checkRename(TEXT_NAME, CONTAINER_NAME)).toBe(trans("comp.nameExists", { name: CONTAINER_NAME }));
  });

  slowIt("refuses the name of a query variable", async () => {
    const app = await mount();
    expect(app.editorState().checkRename(TEXT_NAME, QUERY_VARIABLE)).toBe(trans("comp.nameExists", { name: QUERY_VARIABLE }));
  });

  slowIt("renames a comp through the root and keeps what refers to it", async () => {
    const app = await mount();
    const state = app.editorState();

    await act(async () => {
      expect(state.rename(TEXT_NAME, "title")).toBe(true);
    });

    const names = uiTopNames(app);
    expect(names).toContain("title");
    expect(names).not.toContain(TEXT_NAME);
  });

  slowIt("renaming to the current name succeeds without a change", async () => {
    const app = await mount();
    const before = app.root();
    expect(app.editorState().rename(TEXT_NAME, TEXT_NAME)).toBe(true);
    expect(app.root()).toBe(before);
  });

  slowIt("a refused rename returns false and renames nothing", async () => {
    const app = await mount();
    const before = uiTopNames(app);
    expect(app.editorState().rename(TEXT_NAME, CONTAINER_NAME)).toBe(false);
    expect(app.editorState().rename(TEXT_NAME, "1bad")).toBe(false);
    expect(uiTopNames(app)).toEqual(before);
  });
});

describe("EditorState: replacing the root", () => {
  slowIt("setComp asks the setter for a new state that holds the comp the function returns", async () => {
    const app = await mount();
    const first = app.editorState();
    const rootBefore = app.root();

    first.setComp((root) => {
      expect(root).toBe(rootBefore);
      return rootBefore;
    });

    expect(app.editorState()).not.toBe(first);
    expect(app.editorState().rootComp).toBe(rootBefore);
    // the state is immutable: the old one still holds its own root and shares the store
    expect(first.rootComp).toBe(rootBefore);
    app.editorState().setDeviceType("mobile");
    expect(first.deviceType).toBe("mobile");
  });
});
