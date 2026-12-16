import React from "react";
import log from "loglevel";
import { registerComp, uiCompCategoryNames, uiCompRegistry, UICompManifest } from "comps/uiCompRegistry";
import { MountedAppRoot } from "test/compHarness.test.helpers";
import { registerRestorer } from "test/teardown.test.helpers";
import {
  findTargetComponent,
  generateComponentActionItems,
  getAllContainers,
  getComponentCategories,
  getEditorComponentInfo,
  getLayoutItemsOrder,
  runScript,
} from "./utils";
import {
  APP_DSL,
  BUTTON_ID,
  CONTAINER_ID,
  CONTAINER_LAYOUT,
  CONTAINER_NAME,
  INNER_ID,
  INNER_LAYOUT,
  INNER_NAME,
  mountEditor,
  restoreHostGlobal,
  ROOT_TEXT_ID,
  ROOT_TEXT_NAME,
  spyOnConsole,
} from "./preLoadFixtures.test.helpers";

const HOST_MARKER = "__p7HostMarker";
const SANDBOX_MARKER = "__p7SandboxMarker";
const SCRIPT_ERROR = "preload script failed";

function Icon(props: React.SVGProps<SVGSVGElement>) {
  return <svg data-testid="icon" {...props} />;
}

function manifest(name: string, categories: UICompManifest["categories"]): UICompManifest {
  return { name, enName: name, categories, keywords: name, icon: Icon } as UICompManifest;
}

describe("runScript", () => {
  beforeEach(() => {
    restoreHostGlobal(HOST_MARKER);
    restoreHostGlobal(SANDBOX_MARKER);
  });

  it("runs the code in the host page when asked to: the global it sets is visible on the real window", () => {
    runScript(`window.${HOST_MARKER} = "host";`, true);
    expect((window as any)[HOST_MARKER]).toBe("host");
  });

  it("runs the code in the sandbox otherwise: a window property it sets stays off the real window", () => {
    runScript(`window.${SANDBOX_MARKER} = "sandboxed";`, false);
    runScript(`window.${SANDBOX_MARKER} = "default mode";`);
    expect((window as any)[SANDBOX_MARKER]).toBeUndefined();
  });

  it("logs the error of a failing sandboxed script instead of throwing it", () => {
    const logged = jest.spyOn(log, "error").mockImplementation(() => undefined);
    registerRestorer(() => logged.mockRestore());
    expect(() => runScript(`throw new Error("${SCRIPT_ERROR}");`)).not.toThrow();
    expect(logged).toHaveBeenCalledWith(expect.objectContaining({ message: SCRIPT_ERROR }));
  });
});

describe("generateComponentActionItems", () => {
  it("builds a disabled heading per non-empty category followed by its components", () => {
    const first: [string, UICompManifest] = ["button", manifest("Button", ["forms"])];
    const second: [string, UICompManifest] = ["text", manifest("Text", ["forms", "layout"])];
    const items = generateComponentActionItems({ forms: [first, second], layout: [], legacy: [second] }) as any[];

    expect(items.map((item) => item.key)).toEqual(["category-forms", "comp-button", "comp-text", "category-legacy", "comp-text"]);
    expect(items[0]).toMatchObject({ label: uiCompCategoryNames.forms, disabled: true, style: { fontWeight: "bold" } });
    expect(items[1]).toMatchObject({ label: "Button" });
    expect(items[1].icon.type).toBe(Icon);
    expect(items[1].icon.props).toMatchObject({ width: 14, height: 14 });
  });

  it("returns an empty list when no category holds a component", () => {
    expect(generateComponentActionItems({ forms: [], layout: [] })).toEqual([]);
  });
});

describe("getComponentCategories", () => {
  it("has a bucket for every known category and files each registered component under its categories", () => {
    const added = ["p7Both", "p7Hidden"];
    registerRestorer(() => added.forEach((key) => delete uiCompRegistry[key]));
    registerComp("p7Both", manifest("P7 both", ["forms", "layout"]));
    registerComp("p7Hidden", manifest("P7 hidden", []));

    const categories = getComponentCategories();
    expect(Object.keys(categories).sort()).toEqual(Object.keys(uiCompCategoryNames).sort());
    expect(categories.forms.map(([name]) => name)).toContain("p7Both");
    expect(categories.layout.map(([name]) => name)).toContain("p7Both");
    expect(categories.legacy.map(([name]) => name)).not.toContain("p7Both");
    const everywhere = Object.values(categories).flatMap((entries) => entries.map(([name]) => name));
    expect(everywhere).not.toContain("p7Hidden");
    expect(categories.forms.find(([name]) => name === "p7Both")![1].name).toBe("P7 both");
  });
});

describe("getLayoutItemsOrder", () => {
  it("offers one position per layout item, numbered from 0", () => {
    expect(getLayoutItemsOrder([{}, {}, {}])).toEqual([
      { key: 0, label: "Position 0", value: "0" },
      { key: 1, label: "Position 1", value: "1" },
      { key: 2, label: "Position 2", value: "2" },
    ]);
  });

  it("offers nothing for an empty layout", () => {
    expect(getLayoutItemsOrder([])).toEqual([]);
  });
});

describe("on a real editor", () => {
  let app: MountedAppRoot;
  let consoleError: jest.SpyInstance;

  beforeEach(async () => {
    [consoleError] = spyOnConsole("error");
    app = await mountEditor();
  });

  describe("getEditorComponentInfo", () => {
    it("without a name returns the page grid, every item of the page and the nested ones, and no key", () => {
      const info = getEditorComponentInfo(app.editorState())!;
      expect(info.componentKey).toBeNull();
      expect(Object.keys(info.currentLayout).sort()).toEqual(Object.keys(APP_DSL.ui.layout).sort());
      expect(Object.keys(info.items).sort()).toEqual([BUTTON_ID, CONTAINER_ID, INNER_ID, ROOT_TEXT_ID, "t2"].sort());
      expect(info.simpleContainer).toBe(app.root().children.ui.getComp()!.realSimpleContainer());
      expect(info.allAppComponents.map((comp) => comp.name).sort()).toEqual(["button1", CONTAINER_NAME, INNER_NAME, ROOT_TEXT_NAME, "text2"].sort());
    });

    it("describes each component of the tree: type, key, nesting path and hidden flag", () => {
      const { allAppComponents } = getEditorComponentInfo(app.editorState())!;
      const inner = allAppComponents.find((comp) => comp.name === INNER_NAME);
      expect(inner).toMatchObject({ id: INNER_ID, key: INNER_ID, compType: "text", parentPath: [CONTAINER_ID], hidden: false });
      expect(inner.comp).toBe(app.editorState().getUICompByName(INNER_NAME)!.children.comp);
      expect(allAppComponents.find((comp) => comp.name === ROOT_TEXT_NAME).parentPath).toEqual([]);
    });

    it("with a name returns its key and type", () => {
      expect(getEditorComponentInfo(app.editorState(), ROOT_TEXT_NAME)).toMatchObject({ componentKey: ROOT_TEXT_ID, componentType: "text" });
      expect(getEditorComponentInfo(app.editorState(), CONTAINER_NAME)).toMatchObject({ componentKey: CONTAINER_ID, componentType: "container" });
    });

    it("finds a nested component's key but reports the PAGE layout, which does not hold it", () => {
      const info = getEditorComponentInfo(app.editorState(), INNER_NAME)!;
      expect(info.componentKey).toBe(INNER_ID);
      expect(info.currentLayout[INNER_ID]).toBeUndefined();
      expect(info.currentLayout[CONTAINER_ID]).toMatchObject(CONTAINER_LAYOUT);
    });

    it("returns a null key and type for a name nothing carries", () => {
      expect(getEditorComponentInfo(app.editorState(), "ghost")).toMatchObject({ componentKey: null, componentType: null });
    });

    it("returns null without an editor state", () => {
      expect(getEditorComponentInfo(undefined as any)).toBeNull();
    });

    it("returns null and logs when the editor state cannot be read", () => {
      expect(getEditorComponentInfo({} as any, ROOT_TEXT_NAME)).toBeNull();
      expect(consoleError).toHaveBeenCalledWith("Error getting editor component key:", expect.any(TypeError));
    });

    it("returns null when the page has no container or no grid", () => {
      const noContainer = { getUIComp: () => ({ getComp: () => undefined }) };
      const noGrid = { getUIComp: () => ({ getComp: () => ({ realSimpleContainer: () => undefined }), getTree: () => ({ items: {}, children: {} }) }) };
      expect(getEditorComponentInfo(noContainer as any)).toBeNull();
      expect(getEditorComponentInfo(noGrid as any)).toBeNull();
    });

    it("keeps the items but lists no component when the comp tree cannot be walked", () => {
      const layout = { children: { layout: { getView: () => ({}) } } };
      const brokenTree = {
        getUIComp: () => ({ getComp: () => ({ realSimpleContainer: () => layout }), getTree: () => ({ items: {} }) }),
      };
      const info = getEditorComponentInfo(brokenTree as any)!;
      expect(info.allAppComponents).toEqual([]);
      expect(consoleError).toHaveBeenCalledWith("Error getting all app components from tree:", expect.any(TypeError));
    });
  });

  describe("getAllContainers", () => {
    it("lists the page grid and the grids of nested containers with their paths", () => {
      const containers = getAllContainers(app.editorState());
      expect(containers[0]).toMatchObject({ path: [] });
      expect(containers[0].container).toBe(app.root().children.ui.getComp()!.realSimpleContainer());
      const nested = containers.filter((entry) => entry.path.join(".") === `items.${CONTAINER_ID}.comp.container.body.0.view`);
      expect(nested).toHaveLength(1);
      expect(Object.keys(nested[0].container.children.layout.getView())).toEqual([INNER_ID]);
    });

    it("is empty when the page has no root container", () => {
      expect(getAllContainers({ getUIComp: () => ({ getComp: () => undefined }) })).toEqual([]);
    });
  });

  describe("findTargetComponent", () => {
    it("finds a page component in the page grid with the layout of that grid", () => {
      const target = findTargetComponent(app.editorState(), ROOT_TEXT_NAME)!;
      expect(target.componentKey).toBe(ROOT_TEXT_ID);
      expect(target.container).toBe(app.root().children.ui.getComp()!.realSimpleContainer());
      expect(target.layout[ROOT_TEXT_ID]).toMatchObject({ x: 0, y: 0, w: 6, h: 5 });
    });

    it("finds a nested component in the grid of its own container", () => {
      const target = findTargetComponent(app.editorState(), INNER_NAME)!;
      expect(target.componentKey).toBe(INNER_ID);
      expect(target.container).not.toBe(app.root().children.ui.getComp()!.realSimpleContainer());
      expect(target.layout[INNER_ID]).toMatchObject(INNER_LAYOUT);
    });

    it("returns null for an unknown name", () => {
      expect(findTargetComponent(app.editorState(), "ghost")).toBeNull();
    });
  });
});
