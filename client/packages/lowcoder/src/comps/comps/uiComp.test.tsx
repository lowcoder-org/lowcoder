import UIComp, { registerLayoutMap } from "comps/comps/uiComp";
import { AppLayoutComp } from "comps/comps/gridLayoutComp";
import { screen } from "@testing-library/react";
import { stubElementSizes } from "test/browser.test.helpers";
import { registerRestorer } from "test/teardown.test.helpers";
import { mountAppRoot } from "test/compHarness.test.helpers";

const LAYOUT = { b1: { i: "b1", x: 0, y: 0, w: 6, h: 5 } };
const ITEMS = { b1: { compType: "button", name: "button1", comp: { text: "Press" } } };
/** The `ui` child of a mounted app root (mounting registers the test comps the grid items need). */
async function uiOf(ui: unknown, options: { isModule?: boolean } = {}) {
  const app = await mountAppRoot({ ui, hooks: [] } as any, options);
  return { app, ui: app.root().children.ui };
}

const GRID = { items: ITEMS, layout: LAYOUT };

describe("UIComp data format", () => {
  it("reads the old format, a bare grid layout without a layout type, as a normal layout", async () => {
    const { ui } = await uiOf(GRID);

    expect(ui.children.compType.getView()).toBe("normal");
    expect(Object.keys(ui.getAllCompItems())).toEqual(["b1"]);
  });

  it("reads the new format with an explicit layout type", async () => {
    const { ui } = await uiOf({ compType: "normal", comp: GRID });

    expect(ui.children.compType.getView()).toBe("normal");
    expect(Object.keys(ui.getAllCompItems())).toEqual(["b1"]);
  });

  it("writes a normal layout back in the old format, without the type wrapper", async () => {
    const { ui } = await uiOf({ compType: "normal", comp: GRID });

    const json = ui.toJsonValue() as any;

    expect(json.compType).toBeUndefined();
    expect(Object.keys(json.items)).toEqual(["b1"]);
    expect(json.layout.b1).toEqual(expect.objectContaining({ i: "b1", w: 6, h: 5 }));
  });

  it("keeps the type wrapper for a layout that is not normal", async () => {
    const { ui } = await uiOf(
      { compType: "module", comp: { containers: {}, inputs: [], events: [], outputs: [], layout: {}, items: {} } },
      { isModule: true }
    );

    const json = ui.toJsonValue() as any;

    expect(json.compType).toBe("module");
    expect(json.comp).toBeDefined();
  });
});

describe("UIComp accessors", () => {
  it("gives the layout comp of a known layout type and nothing for an unknown one", async () => {
    const { ui: normal } = await uiOf({ compType: "normal", comp: GRID });
    expect(normal.getComp()).toBe(normal.children.comp);

    // a layout type the map does not know cannot be evaluated by a root, so it is built on its own
    const unknown = new UIComp({ dispatch: () => {}, value: { compType: "noSuchLayout", comp: {} } as any });
    expect(unknown.getComp()).toBeUndefined();
  });

  it("gives the module layout only for a module", async () => {
    const { ui: normal } = await uiOf(GRID);
    expect(normal.getModuleLayoutComp()).toBeUndefined();

    const { ui: module } = await uiOf({ compType: "module", comp: {} }, { isModule: true });
    expect(module.getModuleLayoutComp()).toBe(module.children.comp);
  });

  it("lists the top items and the whole tree of the layout", async () => {
    const { ui } = await uiOf(GRID);

    expect(Object.keys(ui.getTopCompItems())).toEqual(["b1"]);
    expect(ui.getTree().items).toBeDefined();
    expect(ui.findParentContainer("button1")).toBeUndefined();
  });

  it("names its items with their exposed values", async () => {
    const { ui } = await uiOf(GRID);
    expect(Object.keys(ui.nameAndExposingInfo())).toEqual(["button1"]);
  });

  it("renders the view of its layout", async () => {
    stubElementSizes(1200);
    const app = await mountAppRoot({ ui: GRID, hooks: [] });
    app.render({ views: (root) => <>{root.children.ui.getView()}</> });
    expect(await screen.findByText("Press")).toBeInTheDocument();
  });
});

describe("registerLayoutMap", () => {
  const buildUi = () => new UIComp({ dispatch: () => {}, value: { compType: "normal", comp: GRID } as any });

  it("replaces the comp used for a layout type, for the ui comps built afterwards, until the original is registered back", () => {
    class MarkedLayout extends AppLayoutComp {}
    registerRestorer(() => registerLayoutMap({ compType: "normal", comp: AppLayoutComp }));

    registerLayoutMap({ compType: "normal", comp: MarkedLayout });
    expect(buildUi().children.comp).toBeInstanceOf(MarkedLayout);

    registerLayoutMap({ compType: "normal", comp: AppLayoutComp });
    expect(buildUi().children.comp).toBeInstanceOf(AppLayoutComp);
    expect(buildUi().children.comp).not.toBeInstanceOf(MarkedLayout);
  });
});
