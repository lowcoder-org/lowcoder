import { screen } from "@testing-library/react";
import { NameGenerator } from "comps/utils/nameGenerator";
import { trans } from "i18n";
import { buildComp, loadTestComps, mountComp, renderPropertyView } from "test/compHarness.test.helpers";
import { appDsl, gridItem, presentTexts, renderApp, simpleContainerData } from "./containerFixtures.test.helpers";
import { ContainerComp, defaultContainerData } from "./containerComp";
import { defaultCollapsibleContainerData } from "./collapsibleContainerComp";
import { TriContainerComp } from "../triContainerComp/triContainerComp";

const CONTAINER_ID = "c1";

const TEXT = (id: string, name: string, text: string) => simpleContainerData([{ id, name, text }]);

describe("container comp: old data formats", () => {
  it("reads the oldest format (layout and items beside the settings) as the body of a container", () => {
    loadTestComps();
    const old = { ...TEXT("t", "oldText", "OLD"), autoHeight: "fixed", showVerticalScrollbar: true };
    const container = buildComp(ContainerComp, old as any).children.container as TriContainerComp;
    expect(Object.keys(container.getCompTree().items)).toEqual(["t"]);
    expect(container.children.showHeader.getView()).toBe(true);
    expect(container.children.showBody.getView()).toBe(true);
    expect(container.children.showFooter.getView()).toBe(false);
    expect(container.children.autoHeight.getView()).toBe(false);
    expect(container.children.scrollbars.getView()).toBe(true);
  });

  it("reads the previous format (a container with layout and items) the same way", () => {
    loadTestComps();
    const old = { container: TEXT("t", "oldText", "OLD"), autoHeight: "auto" };
    const container = buildComp(ContainerComp, old as any).children.container as TriContainerComp;
    expect(Object.keys(container.getCompTree().items)).toEqual(["t"]);
    expect(container.children.autoHeight.getView()).toBe(true);
    expect(container.children.showFooter.getView()).toBe(false);
  });

  it("reads the current format as it is", () => {
    loadTestComps();
    const current = { container: { showHeader: false, showFooter: true, body: { 0: { view: TEXT("t", "newText", "NEW") } } } };
    const container = buildComp(ContainerComp, current as any).children.container as TriContainerComp;
    expect(container.children.showHeader.getView()).toBe(false);
    expect(container.children.showFooter.getView()).toBe(true);
    expect(Object.keys(container.getCompTree().items)).toEqual(["t"]);
  });

  describe("with the old colour settings bgColor and headerBgColor", () => {
    let container: any;
    let headerStyle: Record<string, unknown>;
    let headerBackground: unknown;

    beforeEach(() => {
      loadTestComps();
      container = buildComp(ContainerComp, { container: { bgColor: "#112233", headerBgColor: "#445566" } } as any).children.container;
      headerStyle = container.children.headerStyle.toJsonValue();
      headerBackground = headerStyle?.headerBackground;
    });

    it("precondition: the header style is a serialized settings object", () => {
      expect(headerStyle).not.toBeNull();
      expect(typeof headerStyle).toBe("object");
    });

    it("maps the old background colour to the container style", () => {
      expect(container.children.style.toJsonValue().background).toBe("#112233");
    });

    // COV-DEF-155: the old header colour is written into the container style, which has no such field, and is lost
    // (plans/coverage-defects.md)
    it.failing("COV-DEF-155 maps the old header colour to the header style", () => {
      expect(headerBackground).toBe("#445566");
    });
  });
});

describe("container comp as a container", () => {
  async function appWithContainer() {
    const container = { container: { showHeader: false, body: { 0: { view: TEXT("t", "innerText", "INNER") } } } };
    const rendered = await renderApp(appDsl([gridItem(CONTAINER_ID, "container", "container1", container)]));
    await screen.findByText("INNER");
    return rendered;
  }

  it("finds the comps of its body, and takes its height setting from its container", async () => {
    const { app } = await appWithContainer();
    const comp = app.root().children.ui.getAllCompItems()[CONTAINER_ID].children.comp as any;
    expect(Object.keys(comp.getCompTree().items)).toEqual(["t"]);
    expect(comp.findContainer("t") === comp).toBe(true);
    expect(comp.autoHeight()).toBe(comp.children.container.children.autoHeight.getView());
  });

  it("hands out the comps of its body to the editor by their ids", async () => {
    const { app } = await appWithContainer();
    expect(Object.keys(app.root().children.ui.getAllCompItems()).sort()).toEqual([CONTAINER_ID, "t"]);
  });
});

describe("container comp property view", () => {
  const probe = () =>
    presentTexts({
      hidden: trans("prop.hide"),
      disabled: trans("prop.disabled"),
      showHeader: trans("prop.showHeader"),
      bodyStyle: "Body Style",
    });

  it("in logic mode shows the interaction settings only", async () => {
    await renderPropertyView(ContainerComp, { container: {} } as any, { editorModeStatus: "logic" });
    console.log(`[container] logic ${JSON.stringify(probe())}`);
    expect(probe()).toMatchObject({ showHeader: false, bodyStyle: false });
  });

  it("in layout mode shows the layout and style sections, with the style of each shown area", async () => {
    await renderPropertyView(ContainerComp, { container: { showHeader: true, showBody: true, showFooter: true } } as any, { editorModeStatus: "layout" });
    expect(probe()).toMatchObject({ showHeader: true, bodyStyle: true });
    expect(screen.getByText("Header Style")).toBeTruthy();
    expect(screen.getByText("Footer Style")).toBeTruthy();
  });

  it("leaves out the style section of an area that is off", async () => {
    await renderPropertyView(ContainerComp, { container: { showHeader: false, showBody: false, showFooter: false } } as any, { editorModeStatus: "layout" });
    expect(screen.queryByText("Header Style")).toBeNull();
    expect(screen.queryByText("Body Style")).toBeNull();
    expect(screen.queryByText("Footer Style")).toBeNull();
  });
});

describe("container defaults", () => {
  it("defaultContainerData is a container whose header holds a title text", () => {
    const data = defaultContainerData("container1", new NameGenerator()) as any;
    const header = Object.values(data.container.header.items)[0] as any;
    expect(header.compType).toBe("text");
    expect(header.name).toBe("containerTitle1");
    expect(header.comp.text).toBe("### " + trans("container.title"));
    expect(Object.values(data.container.header.layout)[0]).toMatchObject({ h: 5, w: 24, x: 0, y: 0 });
  });
});

describe("defaultCollapsibleContainerData", () => {
  const data = (generator = new NameGenerator()) => defaultCollapsibleContainerData("collapsible1", generator) as any;

  // the header items are keyed by random keys, and an all-digit key sorts first in Object.values: look items up by compType, never by position
  const headerItemOfType = (result: any, compType: string) =>
    (Object.values(result.container.header.items) as any[]).find((item) => item.compType === compType);

  it("is a header with a title and a toggle button, and a body that shows while the toggle is on", () => {
    const result = data();
    const items = Object.values(result.container.header.items) as any[];
    expect(items.map((item) => item.compType).sort()).toEqual(["text", "toggleButton"]);
    expect(headerItemOfType(result, "text").name).toBe("collapsibleTitle1");
    const toggle = headerItemOfType(result, "toggleButton");
    expect(toggle.name).toBe("collapsibleToggle1");
    expect(toggle.comp).toMatchObject({ value: "true", showText: false, alignment: "right", showBorder: false });
    expect(result.container.showBody).toBe("{{collapsibleToggle1.value}}");
  });

  it("binds the body to the toggle that was just created when others exist (single digit)", () => {
    const generator = new NameGenerator().init(["collapsibleToggle1", "collapsibleToggle2"]);
    const result = data(generator);
    const toggle = headerItemOfType(result, "toggleButton");
    expect(toggle.name).toBe("collapsibleToggle3");
    expect(result.container.showBody).toBe("{{collapsibleToggle3.value}}");
  });

  describe("with nine collapsible containers already in the app", () => {
    const result = data(new NameGenerator().init(["collapsibleToggle9"]));
    const toggle = headerItemOfType(result, "toggleButton");

    it("precondition: the new toggle is named collapsibleToggle10", () => {
      expect(toggle.name).toBe("collapsibleToggle10");
    });

    // COV-DEF-154: the body binding reads only the last digit of the generated name (plans/coverage-defects.md)
    it.failing("COV-DEF-154 binds the body to the toggle of its own header", () => {
      expect(result.container.showBody).toBe("{{collapsibleToggle10.value}}");
    });
  });
});
