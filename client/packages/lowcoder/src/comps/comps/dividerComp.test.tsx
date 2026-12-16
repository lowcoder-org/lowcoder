import { screen, cleanup } from "@testing-library/react";
import { sectionNames } from "lowcoder-design";
import { trans } from "i18n";
import { DividerComp } from "comps/comps/dividerComp";
import { mountComp, renderCompView, renderPropertyView } from "test/compHarness.test.helpers";

const divider = () => document.querySelector(".ant-divider") as HTMLElement;

describe("DividerComp view", () => {
  it("draws a horizontal line with the title in the middle", async () => {
    await renderCompView(DividerComp, { title: "Section", align: "center" });
    expect(divider()).toHaveClass("ant-divider-horizontal", "ant-divider-with-text");
    expect(divider()).toHaveTextContent("Section");
  });

  it.each([
    { align: "left", cls: "ant-divider-with-text-start" },
    { align: "center", cls: "ant-divider-with-text-center" },
    { align: "right", cls: "ant-divider-with-text-end" },
  ])("aligns the title $align", async ({ align, cls }) => {
    await renderCompView(DividerComp, { title: "Section", align });
    expect(divider()).toHaveClass(cls);
  });

  it("draws a plain horizontal line when there is no title", async () => {
    await renderCompView(DividerComp, {});
    expect(divider()).toHaveClass("ant-divider-horizontal");
    expect(divider()).not.toHaveClass("ant-divider-with-text");
  });

  it("draws a vertical line without text when the vertical type is on", async () => {
    await renderCompView(DividerComp, { title: "Hidden", type: true });
    expect(divider()).toHaveClass("ant-divider-vertical");
    expect(divider()).not.toHaveTextContent("Hidden");
    expect(divider()).toHaveStyle({ height: "200px" });
  });

  it("applies the style colour to the line next to a title", async () => {
    await renderCompView(DividerComp, { title: "Section", style: { color: "#aa0000", text: "#00aa00" } });
    expect(divider()).toHaveStyle({ color: "#00aa00" });
  });

  it("applies the border width and colour to a vertical line, defaulting to 1px for a zero width", async () => {
    await renderCompView(DividerComp, { type: true, style: { border: "#0000ff", borderWidth: "3px" } });
    expect(divider()).toHaveStyle({ borderLeftWidth: "3px" });
    cleanup();

    await renderCompView(DividerComp, { type: true, style: { border: "#0000ff", borderWidth: "0px" } });
    expect(divider()).toHaveStyle({ borderLeftWidth: "1px" });
  });
});

describe("DividerComp model and property view", () => {
  it("exposes title and align", async () => {
    const mounted = await mountComp(DividerComp, { title: "T", align: "right" });
    expect(mounted.comp().exposingValues).toMatchObject({ title: "T", align: "right" });
  });

  it("accepts old data that has a top-level color and keeps its title", async () => {
    const mounted = await mountComp(DividerComp, { title: "T", color: "#445566" });
    expect(mounted.comp().exposingValues.title).toBe("T");
  });

  it("follows its height mode in autoHeight()", async () => {
    expect((await mountComp(DividerComp, { autoHeight: "auto" })).comp().autoHeight()).toBe(true);
    expect((await mountComp(DividerComp, { autoHeight: "fixed" })).comp().autoHeight()).toBe(false);
  });

  it.each([
    { mode: "logic" as const, shown: sectionNames.interaction, hidden: sectionNames.layout },
    { mode: "layout" as const, shown: sectionNames.layout, hidden: sectionNames.interaction },
  ])("shows only $shown in $mode mode", async ({ mode, shown, hidden }) => {
    await renderPropertyView(DividerComp, {}, { editorModeStatus: mode });
    expect(screen.getAllByText(shown).length).toBeGreaterThan(0);
    expect(screen.queryByText(hidden)).toBeNull();
  });

  it("offers the title editor for a horizontal divider only, and the alignment only with a title", async () => {
    const horizontal = await renderPropertyView(DividerComp, { title: "T" });
    expect(screen.getByText(trans("divider.title"))).toBeInTheDocument();
    expect(screen.getByText(trans("divider.align"))).toBeInTheDocument();
    horizontal.view.unmount();

    const untitled = await renderPropertyView(DividerComp, {});
    expect(screen.queryByText(trans("divider.align"))).toBeNull();
    untitled.view.unmount();

    await renderPropertyView(DividerComp, { type: true, title: "T" });
    expect(screen.queryByText(trans("divider.title"))).toBeNull();
  });
});
