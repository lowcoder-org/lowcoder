import { screen } from "@testing-library/react";
import { NameGenerator } from "comps/utils/nameGenerator";
import { trans } from "i18n";
import { buildComp, loadTestComps, renderPropertyView } from "test/compHarness.test.helpers";
import { presentTexts, simpleContainerData } from "./containerFixtures.test.helpers";
import { ContainerComp as TextContainerComp, defaultContainerData } from "./textContainerComp";

describe("text container: old data", () => {
  it("reads layout and items beside the settings as the body, without header and footer", () => {
    loadTestComps();
    const old = { ...simpleContainerData([{ id: "t", name: "oldText", text: "OLD" }]), autoHeight: "fixed" };
    const container = buildComp(TextContainerComp, old as any).children.container as any;
    expect(Object.keys(container.getCompTree().items)).toEqual(["t"]);
    expect(container.children.showHeader.getView()).toBe(false);
    expect(container.children.showBody.getView()).toBe(true);
    expect(container.children.showFooter.getView()).toBe(false);
    expect(container.children.autoHeight.getView()).toBe(false);
  });

  it("reads a container with layout and items the same way", () => {
    loadTestComps();
    const container = buildComp(TextContainerComp, { container: simpleContainerData([{ id: "t", name: "oldText", text: "OLD" }]) } as any).children
      .container as any;
    expect(Object.keys(container.getCompTree().items)).toEqual(["t"]);
    expect(container.children.showHeader.getView()).toBe(false);
  });

  it("reads the current format as it is", () => {
    loadTestComps();
    const container = buildComp(TextContainerComp, { container: { showHeader: true } } as any).children.container as any;
    expect(container.children.showHeader.getView()).toBe(true);
  });
});

describe("text container property view", () => {
  const probe = () =>
    presentTexts({
      value: trans("value"),
      width: trans("container.flowWidth"),
      floatType: trans("container.floatType"),
      containerStyle: "Container Style",
      headerStyle: "Header Style",
      bodyStyle: "Body Style",
      footerStyle: "Footer Style",
    });

  it("in logic mode shows the text settings only", async () => {
    await renderPropertyView(TextContainerComp, { container: {} } as any, { editorModeStatus: "logic" });
    expect(probe()).toMatchObject({ value: true, width: false, floatType: false, containerStyle: false });
  });

  it("in layout mode shows the float settings and the style of the areas that are shown", async () => {
    await renderPropertyView(TextContainerComp, { container: { showHeader: true, showBody: true, showFooter: true } } as any, { editorModeStatus: "layout" });
    expect(probe()).toMatchObject({ width: true, floatType: true, containerStyle: true, headerStyle: true, bodyStyle: true, footerStyle: true });
  });

  it("leaves out the style of the areas that are off", async () => {
    await renderPropertyView(TextContainerComp, { container: { showHeader: false, showBody: false, showFooter: false } } as any, { editorModeStatus: "layout" });
    expect(probe()).toMatchObject({ headerStyle: false, bodyStyle: false, footerStyle: false });
  });
});

describe("text container defaults", () => {
  it("defaultContainerData is a container whose header holds a title text", () => {
    const data = defaultContainerData("textContainer1", new NameGenerator()) as any;
    const header = Object.values(data.container.header.items)[0] as any;
    expect(header.compType).toBe("text");
    expect(header.name).toBe("containerTitle1");
    expect(header.comp.text).toBe("### " + trans("container.title"));
  });
});
