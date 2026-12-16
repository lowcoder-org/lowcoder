import { screen, waitFor } from "@testing-library/react";
import { renameAction } from "lowcoder-core";
import { GridItemComp, defaultLayout } from "comps/comps/gridItemComp";
import { uiCompRegistry } from "comps/uiCompRegistry";
import { registerRestorer } from "test/teardown.test.helpers";
import { mountAppRoot } from "test/compHarness.test.helpers";
import { hasText } from "test/displayComps/displayComps.test.helpers";
import { JSONObject } from "util/jsonTypes";

const BUTTON_ITEM = "b1";
const LAZY_ITEM = "l1";
const LAZY_TYPE = "testLazyComp";
const REMOTE_ITEM = "r1";
const REMOTE_TYPE = "remote#npm#lowcoder-test-comp@1.0.0#TestComp";

const appDsl = (items: JSONObject) => ({
  ui: {
    items,
    layout: Object.fromEntries(Object.keys(items).map((key, index) => [key, { i: key, x: 0, y: index * 5, w: 6, h: 5 }])),
  },
  hooks: [],
});

const buttonItem = (name: string, text: string) => ({ compType: "button", name, comp: { text } });
const item = (app: Awaited<ReturnType<typeof mountAppRoot>>, key: string) =>
  app.root().children.ui.getAllCompItems()[key] as InstanceType<typeof GridItemComp>;

describe("defaultLayout", () => {
  it("returns the layout of a registered comp type", async () => {
    await mountAppRoot(appDsl({}));
    expect(defaultLayout("button")).toEqual(expect.objectContaining({ w: expect.any(Number), h: expect.any(Number) }));
    expect(defaultLayout("button")).not.toEqual({ w: 5, h: 5 });
  });

  it("falls back to 5 by 5 for a type the registry does not know", () => {
    expect(defaultLayout("noSuchComp" as any)).toEqual({ w: 5, h: 5 });
  });
});

describe("GridItemComp", () => {
  it("builds the comp of its type under its name", async () => {
    const app = await mountAppRoot(appDsl({ [BUTTON_ITEM]: buttonItem("button1", "Press") }));
    const grid = item(app, BUTTON_ITEM);

    expect(grid.children.name.getView()).toBe("button1");
    expect(grid.children.compType.getView()).toBe("button");
    expect(grid.toJsonValue()).toEqual(expect.objectContaining({ compType: "button", name: "button1" }));
  });

  it("renders the view of the comp", async () => {
    const app = await mountAppRoot(appDsl({ [BUTTON_ITEM]: buttonItem("button1", "Press") }));
    app.render({ views: () => item(app, BUTTON_ITEM).getView() });
    expect(await screen.findByText("Press")).toBeInTheDocument();
  });

  it("renders several items next to each other", async () => {
    const app = await mountAppRoot(
      appDsl({ [BUTTON_ITEM]: buttonItem("button1", "Press"), second: buttonItem("button2", "Other") })
    );
    app.render({
      views: () => (
        <>
          {item(app, BUTTON_ITEM).getView()}
          {item(app, "second").getView()}
        </>
      ),
    });
    expect(await screen.findByText("Press")).toBeInTheDocument();
    expect(screen.getByText("Other")).toBeInTheDocument();
  });

  it("shows its name above the property view of the comp", async () => {
    const app = await mountAppRoot(appDsl({ [BUTTON_ITEM]: buttonItem("button1", "Press") }));
    app.editorState().setSelectedCompNames(new Set(["button1"]));
    app.render({ views: () => item(app, BUTTON_ITEM).getPropertyView() });
    await waitFor(() => expect(hasText("button1") || screen.queryAllByDisplayValue("button1").length > 0).toBe(true));
  });

  it("delegates auto height, the ref and the exposing info to the comp", async () => {
    const app = await mountAppRoot(appDsl({ [BUTTON_ITEM]: buttonItem("button1", "Press") }));
    const grid = item(app, BUTTON_ITEM);

    expect(grid.autoHeight()).toBe(grid.children.comp.autoHeight());
    expect(grid.getRef()).toBe(grid.children.comp.getRef?.());
    expect(Object.keys(grid.exposingInfo())).toEqual(Object.keys(grid.children.comp.exposingInfo()));
    expect(Object.keys(grid.exposingInfo())).toEqual(expect.arrayContaining(["methods"]));
  });

  it("renames when its own name is renamed in the app", async () => {
    const app = await mountAppRoot(appDsl({ [BUTTON_ITEM]: buttonItem("button1", "Press") }));

    await app.dispatch(renameAction("button1", "renamed"));

    expect(item(app, BUTTON_ITEM).children.name.getView()).toBe("renamed");
  });

  it("builds the grid item (name, type and layout) for a registry entry that is marked lazy", async () => {
    registerRestorer(() => {
      delete (uiCompRegistry as Record<string, unknown>)[LAZY_TYPE];
    });
    (uiCompRegistry as Record<string, unknown>)[LAZY_TYPE] = {
      name: "Lazy",
      enName: "Lazy",
      lazyLoad: true,
      compName: "TourComp",
      compPath: "comps/tourComp/tourComp",
      layoutInfo: { w: 3, h: 4 },
    };
    const app = await mountAppRoot(appDsl({ [LAZY_ITEM]: { compType: LAZY_TYPE, name: "lazy1", comp: {} } }));

    expect(item(app, LAZY_ITEM).children.name.getView()).toBe("lazy1");
    expect(item(app, LAZY_ITEM).children.compType.getView()).toBe(LAZY_TYPE);
    expect(defaultLayout(LAZY_TYPE as any)).toEqual({ w: 3, h: 4 });
  });

  it("builds the grid item (name and type) for a remote comp type", async () => {
    const app = await mountAppRoot(appDsl({ [REMOTE_ITEM]: { compType: REMOTE_TYPE, name: "remote1", comp: {} } }));

    expect(item(app, REMOTE_ITEM).children.name.getView()).toBe("remote1");
    expect(item(app, REMOTE_ITEM).children.compType.getView()).toBe(REMOTE_TYPE);
  });
});
