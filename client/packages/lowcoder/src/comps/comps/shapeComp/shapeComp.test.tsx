import { screen, cleanup } from "@testing-library/react";
import { sectionNames } from "lowcoder-design";
import { ShapeComp, defaultContainerData } from "comps/comps/shapeComp/shapeComp";
import { NameGenerator } from "comps/utils/nameGenerator";
import { mountAppRoot, mountComp, renderCompView, renderPropertyView } from "test/compHarness.test.helpers";
import { JSONObject } from "util/jsonTypes";

const renderShape = async (value: JSONObject, settings: JSONObject = {}) => {
  const app = await mountAppRoot({ ui: { items: {}, layout: {} }, hooks: [], settings });
  const rendered = await renderCompView(ShapeComp, value, { editor: { state: app.editorState(), store: app.store } });
  return { app, rendered };
};
const shapeMarkup = () => document.querySelector("svg")?.outerHTML ?? "";

describe("ShapeComp view", () => {
  it("draws a shape svg behind the body grid", async () => {
    await renderShape({ icon: "0_star" });
    expect(document.querySelector("svg")).not.toBeNull();
  });

  it("draws a different shape for a different icon value", async () => {
    await renderShape({ icon: "0_star" });
    const star = shapeMarkup();
    cleanup();

    await renderShape({ icon: "1_flower" });
    expect(shapeMarkup()).not.toBe("");
    expect(shapeMarkup()).not.toBe(star);
  });

  it("draws the default shape when the icon value is empty", async () => {
    await renderShape({ icon: "" });
    expect(document.querySelector("svg")).not.toBeNull();
  });

  it("still renders when disabled", async () => {
    await renderShape({ icon: "0_star", disabled: "true" });
    expect(document.querySelector("svg")).not.toBeNull();
  });

  it("applies the container style to the wrapper", async () => {
    await renderShape({ icon: "0_star", container: { style: { background: "#abcdef", radius: "13px" } } });
    const styled = Array.from(document.querySelectorAll("div")).find((div) => getComputedStyle(div).borderRadius === "13px");
    expect(styled).toBeDefined();
  });
});

describe("ShapeComp body style", () => {
  const BACKGROUND_IMAGE = "url(http://img/bg.png)";
  const bodyGrid = () =>
    Array.from(document.querySelectorAll("div")).find((div) => getComputedStyle(div).backgroundImage === BACKGROUND_IMAGE);

  it("paints the body with the background image and how it is laid out", async () => {
    await renderShape({
      icon: "0_star",
      container: {
        bodyStyle: {
          backgroundImage: BACKGROUND_IMAGE,
          backgroundImageRepeat: "no-repeat",
          backgroundImageSize: "cover",
          backgroundImagePosition: "center",
          backgroundImageOrigin: "border-box",
        },
      },
    });

    expect(bodyGrid()).toHaveStyle({
      backgroundRepeat: "no-repeat",
      backgroundSize: "cover",
      backgroundPosition: "center",
      backgroundOrigin: "border-box",
    });
  });

  it("leaves the layout of the background image to the browser when none is configured", async () => {
    await renderShape({ icon: "0_star", container: { bodyStyle: { backgroundImage: BACKGROUND_IMAGE } } });

    expect(bodyGrid()).toBeDefined();
    expect(bodyGrid()!.style.backgroundSize).toBe("");
    expect(getComputedStyle(bodyGrid()!).backgroundRepeat).not.toBe("no-repeat");
  });
});

describe("ShapeComp model", () => {
  it("accepts the old container format (layout and items directly under container) as a body", async () => {
    const mounted = await mountComp(ShapeComp, {
      container: { layout: {}, items: {} },
      autoHeight: "auto",
      scrollbars: true,
    });
    const container = (mounted.comp().children as any).container;
    expect(container.children.showBody.getView()).toBe(true);
    expect(container.children.showFooter.getView()).toBe(false);
    expect(container.children.autoHeight.getView()).toBe(true);
  });

  it("leaves a new-format value alone", async () => {
    const mounted = await mountComp(ShapeComp, { container: { showHeader: false, showFooter: true } });
    const container = (mounted.comp().children as any).container;
    expect(container.children.showHeader.getView()).toBe(false);
    expect(container.children.showFooter.getView()).toBe(true);
  });

  it("builds the default container data with a titled header text", () => {
    const names: string[] = [];
    const generator = { genItemName: (prefix: string) => (names.push(prefix), `${prefix}1`) } as unknown as NameGenerator;
    const data = defaultContainerData("shape", generator) as any;
    expect(names).toEqual(["containerTitle"]);
    expect(JSON.stringify(data.container.header)).toContain("containerTitle1");
    expect(JSON.stringify(data.container.header)).toContain("###");
  });
});

describe("ShapeComp property view", () => {
  it.each([
    { mode: "logic" as const, shown: sectionNames.interaction, hidden: sectionNames.layout },
    { mode: "layout" as const, shown: sectionNames.layout, hidden: sectionNames.interaction },
  ])("shows only $shown in $mode mode", async ({ mode, shown, hidden }) => {
    await renderPropertyView(ShapeComp, {}, { editorModeStatus: mode });
    expect(screen.getAllByText(shown).length).toBeGreaterThan(0);
    expect(screen.queryByText(hidden)).toBeNull();
  });

  it("offers the body style section when the body is shown", async () => {
    await renderPropertyView(ShapeComp, { container: { showBody: true } }, { editorModeStatus: "layout" });
    expect(screen.getAllByText("Body Style").length).toBeGreaterThan(0);
  });
});
