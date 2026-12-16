import { screen } from "@testing-library/react";
import { sectionNames } from "lowcoder-design";
import { trans } from "i18n";
import { ProgressComp } from "comps/comps/progressComp";
import { mountComp, renderCompView, renderPropertyView } from "test/compHarness.test.helpers";

describe("ProgressComp view", () => {
  it("shows the value as a rounded percentage", async () => {
    await renderCompView(ProgressComp, { showInfo: true, value: { defaultValue: "42.6" } });
    expect(screen.getByText("43%")).toBeInTheDocument();
    expect(document.querySelector(".ant-progress-bg")).toHaveStyle({ width: "43%" });
  });

  it("starts at 60 percent", async () => {
    await renderCompView(ProgressComp, { showInfo: true });
    expect(screen.getByText("60%")).toBeInTheDocument();
  });

  it("hides the percentage text unless showInfo is on, which is the default", async () => {
    await renderCompView(ProgressComp, { value: { defaultValue: "30" } });
    expect(screen.queryByText("30%")).toBeNull();
    expect(document.querySelector(".ant-progress-bg")).toHaveStyle({ width: "30%" });
  });

  it("shows the success state at 100 percent", async () => {
    await renderCompView(ProgressComp, { showInfo: true, value: { defaultValue: "100" } });
    expect(document.querySelector(".ant-progress-status-success")).not.toBeNull();
  });

  it("applies the fill colour of the style to the bar", async () => {
    await renderCompView(ProgressComp, { style: { fill: "#aa0000" } });
    expect(document.querySelector(".ant-progress-bg")).toHaveStyle({ backgroundColor: "#aa0000" });
  });
});

describe("ProgressComp model and property view", () => {
  it("exposes value and showInfo", async () => {
    const mounted = await mountComp(ProgressComp, { value: { defaultValue: "12" }, showInfo: false });
    expect(mounted.comp().exposingValues).toMatchObject({ value: 12, showInfo: false });
  });

  it.each([
    { mode: "logic" as const, shown: sectionNames.interaction, hidden: sectionNames.style },
    { mode: "layout" as const, shown: sectionNames.style, hidden: sectionNames.interaction },
  ])("shows only $shown in $mode mode", async ({ mode, shown, hidden }) => {
    await renderPropertyView(ProgressComp, {}, { editorModeStatus: mode });
    expect(screen.getAllByText(shown).length).toBeGreaterThan(0);
    expect(screen.queryByText(hidden)).toBeNull();
  });

  it("offers the show-info switch in the logic panel", async () => {
    await renderPropertyView(ProgressComp, {}, { editorModeStatus: "logic" });
    expect(screen.getByText(trans("progress.showInfo"))).toBeInTheDocument();
  });
});
