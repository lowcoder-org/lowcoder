import { render, screen } from "@testing-library/react";
import { NameGenerator } from "comps/utils/nameGenerator";
import { loadTestComps, mountComp } from "test/compHarness.test.helpers";
import { appDsl, gridItem, renderApp, simpleContainerData } from "comps/comps/containerComp/containerFixtures.test.helpers";
import { TriContainerComp } from "./triContainerComp";
import { ContainerCompBuilder, containerChildren } from "./triContainerCompBuilder";
import { ContainerBodyChildComp } from "./containerBodyChildComp";

const VALUE = {
  header: simpleContainerData([{ id: "h", name: "headText", text: "H" }]),
  body: {
    0: {
      view: {
        layout: { b: { i: "b", x: 0, y: 0, w: 6, h: 5 }, k: { i: "k", x: 0, y: 5, w: 6, h: 5 } },
        items: {
          b: { compType: "text", name: "bodyText", comp: { text: "B" } },
          k: { compType: "input", name: "keyedInput", comp: { formDataKey: "customKey" } },
        },
      },
    },
  },
  footer: simpleContainerData([{ id: "f", name: "footText", text: "F" }]),
};

async function mounted(value: Record<string, unknown> = VALUE) {
  loadTestComps();
  return (await mountComp(TriContainerComp, value as any)).comp() as any;
}

describe("tri container model", () => {
  it("holds the comps of header, body and footer in one comp tree", async () => {
    const container = await mounted();
    expect(Object.keys(container.getCompTree().items).sort()).toEqual(["b", "f", "h", "k"]);
  });

  it("realSimpleContainer without a key is the body; with a key it is the area that holds it", async () => {
    const container = await mounted();
    const body = container.children.body.getView()["0"].children.view;
    expect(container.realSimpleContainer() === body).toBe(true);
    expect(container.realSimpleContainer("h") === container.children.header).toBe(true);
    expect(container.realSimpleContainer("f") === container.children.footer).toBe(true);
    expect(container.realSimpleContainer("b") === body).toBe(true);
    expect(container.realSimpleContainer("none")).toBeUndefined();
  });

  it("findContainer answers with the container itself for a comp in one of its areas", async () => {
    const container = await mounted();
    ["h", "b", "f"].forEach((key) => expect(container.findContainer(key) === container).toBe(true));
    expect(container.findContainer("none")).toBeUndefined();
  });

  it("findContainer answers with the nested container for a comp inside a nested container", async () => {
    const nested = {
      ...VALUE,
      body: {
        0: {
          view: {
            layout: { n: { i: "n", x: 0, y: 0, w: 6, h: 5 } },
            items: {
              n: { compType: "container", name: "inner", comp: { container: { body: { 0: { view: simpleContainerData([{ id: "deep", name: "deepText", text: "D" }]) } } } } },
            },
          },
        },
      },
    };
    const container = await mounted(nested);
    const inner = container.children.body.getView()["0"].children.view.children.items.children["n"].children.comp;
    expect(container.findContainer("deep") === inner).toBe(true);
  });

  it("getPasteValue copies the three areas with new keys and names", async () => {
    const container = await mounted();
    const paste = container.getPasteValue(new NameGenerator()) as any;
    expect(Object.keys(paste.header.items)).not.toContain("h");
    expect(Object.keys(paste.footer.items)).not.toContain("f");
    const bodyItems = paste.body[0].view.items;
    expect(Object.keys(bodyItems)).toHaveLength(2);
    expect(Object.values(bodyItems).map((item: any) => item.name).sort()).toEqual(["input1", "text2"]);
    expect(Object.values(paste.header.items).map((item: any) => item.name)).toEqual(["text1"]);
    expect(Object.values(paste.footer.items).map((item: any) => item.name)).toEqual(["text3"]);
  });

  it("autoHeight follows the setting", async () => {
    expect((await mounted({ ...VALUE, autoHeight: "auto" })).autoHeight()).toBe(true);
    expect((await mounted({ ...VALUE, autoHeight: "fixed" })).autoHeight()).toBe(false);
  });

  it("the property view groups the area, height and grid settings", async () => {
    const container = await mounted();
    expect(container.getPropertyView()).toHaveLength(3);
    expect(container.areaPropertyView()).toHaveLength(3);
    expect(container.gridPropertyView()).toHaveLength(1);
    [container.stylePropertyView(), container.headerStylePropertyView(), container.bodyStylePropertyView(), container.footerStylePropertyView()].forEach(
      (view) => expect(view).toBeTruthy()
    );
  });

  it("the height settings offer the vertical scrollbar only while the height is fixed", async () => {
    const fixed = await mounted({ ...VALUE, autoHeight: "fixed" });
    const auto = await mounted({ ...VALUE, autoHeight: "auto" });
    expect(fixed.heightPropertyView()[1]).toBeTruthy();
    expect(auto.heightPropertyView()[1]).toBe(false);
  });
});

describe("tri container exposing", () => {
  it("exposes each comp by its name, and adds the data key to comps that do not expose it", async () => {
    const container = await mounted();
    const node = container.exposingNode();
    expect(Object.keys(node.children).sort()).toEqual(["bodyText", "footText", "headText", "keyedInput"]);
    expect(Object.keys(node.children.keyedInput.children)).toContain("formDataKey");
    expect(Object.keys(node.children.bodyText.children)).not.toContain("formDataKey");
  });

  it("gives the same node again while the comps are unchanged, and a new one after a change", async () => {
    const mountedComp = await (async () => {
      loadTestComps();
      return mountComp(TriContainerComp, VALUE as any);
    })();
    const first = mountedComp.comp().exposingNode();
    expect(mountedComp.comp().exposingNode()).toBe(first);
    const bodyItems = mountedComp.comp().children.body.getView()["0"].children.view.children.items.children;
    bodyItems["b"].children.comp.children.text.dispatchChangeValueAction("changed");
    expect(mountedComp.comp().exposingNode()).not.toBe(first);
  });
});

describe("tri container parts", () => {
  it("the body child holds one simple container under the name view", () => {
    expect(Object.keys(new ContainerBodyChildComp({ dispatch: jest.fn(), value: { view: { layout: {}, items: {} } } } as any).children)).toEqual(["view"]);
  });

  it("the body child has no property settings of its own", () => {
    const child = new ContainerBodyChildComp({ dispatch: jest.fn(), value: { view: { layout: {}, items: {} } } } as any);
    const { container } = render(<>{child.getPropertyView()}</>);
    expect(container.childNodes).toHaveLength(0);
  });

  it("the builder needs a property view and refuses a children map that has a container", () => {
    expect(() => new ContainerCompBuilder({}, () => null).build()).toThrow("no propertyViewFn provided");
    expect(() => new ContainerCompBuilder({ container: TriContainerComp } as any, () => null).setPropertyViewFn(() => <></>).build()).toThrow(
      "already has container"
    );
  });

  it("containerChildren adds the tri container as the container child", () => {
    expect(containerChildren({}).container).toBe(TriContainerComp);
  });

  it("a built comp delegates the container interface and the height to its tri container", async () => {
    loadTestComps();
    const Built = new ContainerCompBuilder({}, () => null).setPropertyViewFn(() => <></>).build();
    const comp = (await mountComp(Built, { container: VALUE } as any)).comp() as any;
    expect(Object.keys(comp.getCompTree().items).sort()).toEqual(["b", "f", "h", "k"]);
    expect(comp.realSimpleContainer("h") === comp.children.container.children.header).toBe(true);
    expect(comp.findContainer("h") === comp).toBe(true);
    expect(comp.findContainer("none")).toBeUndefined();
    expect(Object.keys(comp.getPasteValue(new NameGenerator()))).toEqual(["container"]);
    expect(comp.autoHeight()).toBe(comp.children.container.autoHeight());
  });
});

describe("tri container view: the float text container", () => {
  function floatValue(overrides: Record<string, unknown> = {}, container: Record<string, unknown> = {}) {
    return {
      text: "Floating **text**",
      type: "text",
      container: {
        showHeader: true,
        showFooter: true,
        header: simpleContainerData([{ id: "h", name: "headText", text: "FLOAT-HEAD" }]),
        footer: simpleContainerData([{ id: "f", name: "footText", text: "FLOAT-FOOT" }]),
        body: { 0: { view: simpleContainerData([{ id: "b", name: "bodyText", text: "FLOAT-BODY" }]) } },
        ...container,
      },
      ...overrides,
    };
  }

  async function renderFloat(overrides: Record<string, unknown> = {}, container: Record<string, unknown> = {}, readyText = "FLOAT-BODY") {
    const rendered = await renderApp(appDsl([gridItem("ft", "floatTextContainer", "float1", floatValue(overrides, container))]));
    await screen.findByText(readyText);
    return rendered;
  }

  it("shows the text next to the comps of header, body and footer", async () => {
    await renderFloat();
    expect(screen.getByText("FLOAT-HEAD")).toBeTruthy();
    expect(screen.getByText("FLOAT-FOOT")).toBeTruthy();
    expect(screen.getByText("Floating **text**")).toBeTruthy();
  });

  it("puts the text of the markdown type in the markdown renderer, not in a paragraph (markdown makes its own blocks)", async () => {
    await renderFloat({ type: "markdown" });
    expect((await screen.findByText("Floating **text**")).tagName).not.toBe("P");
  });

  it("puts the text of the text type in a paragraph", async () => {
    await renderFloat({ type: "text" });
    expect((await screen.findByText("Floating **text**")).tagName).toBe("P");
  });

  it("makes the body full width when the text does not float", async () => {
    await renderFloat({ float: "none" });
    const grid = screen.getByText("FLOAT-BODY").closest<HTMLElement>(".react-grid-layout")!;
    expect(grid.style.width).toBe("100%");
    expect(grid.style.float).toBe("none");
  });

  it("gives the body the remaining width, floated to the side, when the text floats", async () => {
    await renderFloat({ float: "right", width: "30" });
    const grid = screen.getByText("FLOAT-BODY").closest<HTMLElement>(".react-grid-layout")!;
    expect(grid.style.width).toBe("30%");
    expect(grid.style.float).toBe("right");
  });

  it("shows the body when header, body and footer are off", async () => {
    await renderFloat({}, { showHeader: false, showBody: false, showFooter: false });
    expect(screen.queryByText("FLOAT-HEAD")).toBeNull();
  });

  it("hides the header, the footer and the body independently", async () => {
    await renderFloat({}, { showHeader: false, showBody: false }, "FLOAT-FOOT");
    expect(screen.queryByText("FLOAT-HEAD")).toBeNull();
    expect(screen.queryByText("FLOAT-BODY")).toBeNull();
    expect(screen.queryByText("Floating **text**")).toBeNull();
  });
});
