import { screen, cleanup } from "@testing-library/react";
import { sectionNames } from "lowcoder-design";
import { trans } from "i18n";
import { ProgressCircleComp } from "comps/comps/progressCircleComp";
import { mountComp, renderCompView, renderPropertyView } from "test/compHarness.test.helpers";

const circlePath = () => document.querySelector(".ant-progress-circle-path") as SVGElement;

describe("ProgressCircleComp view", () => {
  it("shows the rounded value in the middle of a circle", async () => {
    await renderCompView(ProgressCircleComp, { value: { defaultValue: "72.4" } });
    expect(screen.getByText("72%")).toBeInTheDocument();
    expect(document.querySelector(".ant-progress-circle")).not.toBeNull();
  });

  it("hides the text when showInfo is off", async () => {
    await renderCompView(ProgressCircleComp, { showInfo: false, value: { defaultValue: "72" } });
    expect(screen.queryByText("72%")).toBeNull();
  });

  it("shows the custom text instead of the percentage, ignoring surrounding whitespace", async () => {
    await renderCompView(ProgressCircleComp, { customFormat: { defaultValue: "  half way  " }, value: { defaultValue: "50" } });
    expect(screen.getByText("half way")).toBeInTheDocument();
    expect(screen.queryByText("50%")).toBeNull();
  });

  it("shows the percentage when the custom text is only whitespace", async () => {
    await renderCompView(ProgressCircleComp, { customFormat: { defaultValue: "   " }, value: { defaultValue: "50" } });
    expect(screen.getByText("50%")).toBeInTheDocument();
  });

  it("leaves a gap in the arc of a dashboard that a plain circle does not have", async () => {
    const dashArray = () => (document.querySelector(".ant-progress-inner .ant-progress-circle-path") as SVGElement).style.strokeDasharray;
    await renderCompView(ProgressCircleComp, { progressType: "circle", value: { defaultValue: "100" } });
    const circle = dashArray();
    cleanup();

    await renderCompView(ProgressCircleComp, { progressType: "dashboard", value: { defaultValue: "100" } });
    expect(dashArray()).not.toBe(circle);
  });

  it("ignores a configured gap for the circle type", async () => {
    const dashArray = () => (document.querySelector(".ant-progress-inner .ant-progress-circle-path") as SVGElement).style.strokeDasharray;
    await renderCompView(ProgressCircleComp, { progressType: "circle", gapDegree: 120, value: { defaultValue: "100" } });
    const withGap = dashArray();
    cleanup();

    await renderCompView(ProgressCircleComp, { progressType: "circle", value: { defaultValue: "100" } });
    expect(dashArray()).toBe(withGap);
  });

  it("uses the configured stroke width, or 6 by default", async () => {
    await renderCompView(ProgressCircleComp, { strokeWidth: 12 });
    expect(circlePath().getAttribute("stroke-width")).toBe("12");
    cleanup();

    await renderCompView(ProgressCircleComp, {});
    expect(circlePath().getAttribute("stroke-width")).toBe("6");
  });

  it("draws the progress in segments when steps are enabled with a count", async () => {
    await renderCompView(ProgressCircleComp, { stepsEnabled: true, stepsCount: 4, value: { defaultValue: "50" } });
    expect(document.querySelector(".ant-progress-steps")).not.toBeNull();
    expect(document.querySelectorAll(".ant-progress-circle-path").length).toBe(4);
  });

  it("draws no segments when steps are enabled without a count", async () => {
    await renderCompView(ProgressCircleComp, { stepsEnabled: true, stepsCount: 0 });
    expect(document.querySelector(".ant-progress-steps")).toBeNull();
  });

});

describe("ProgressCircleComp model and property view", () => {
  it("exposes value and custom text, and never sizes automatically", async () => {
    const mounted = await mountComp(ProgressCircleComp, { value: { defaultValue: "33" }, customFormat: { defaultValue: "x" } });
    expect(mounted.comp().exposingValues).toMatchObject({ value: 33, customFormat: "x" });
    expect(mounted.comp().autoHeight()).toBe(false);
  });

  it("offers the segment counts only when steps are enabled", async () => {
    const off = await renderPropertyView(ProgressCircleComp, { stepsEnabled: false });
    expect(screen.queryByText(trans("progressCircle.stepsCount"))).toBeNull();
    off.view.unmount();
    await renderPropertyView(ProgressCircleComp, { stepsEnabled: true });
    expect(screen.getByText(trans("progressCircle.stepsCount"))).toBeInTheDocument();
    expect(screen.getByText(trans("progressCircle.stepsGap"))).toBeInTheDocument();
  });

  it("offers the dashboard settings only for the dashboard type", async () => {
    const circle = await renderPropertyView(ProgressCircleComp, { progressType: "circle" });
    expect(screen.queryByText(trans("progressCircle.gapDegree"))).toBeNull();
    circle.view.unmount();
    await renderPropertyView(ProgressCircleComp, { progressType: "dashboard" });
    expect(screen.getByText(trans("progressCircle.gapDegree"))).toBeInTheDocument();
    expect(screen.getByText(trans("progressCircle.gapPosition"))).toBeInTheDocument();
  });

  it.each([
    { mode: "logic" as const, shown: sectionNames.interaction, hidden: sectionNames.style },
    { mode: "layout" as const, shown: sectionNames.style, hidden: sectionNames.interaction },
  ])("shows only $shown in $mode mode", async ({ mode, shown, hidden }) => {
    await renderPropertyView(ProgressCircleComp, {}, { editorModeStatus: mode });
    expect(screen.getAllByText(shown).length).toBeGreaterThan(0);
    expect(screen.queryByText(hidden)).toBeNull();
  });
});
