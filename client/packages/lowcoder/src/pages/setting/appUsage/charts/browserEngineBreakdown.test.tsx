import { render } from "@testing-library/react";
import { latestChart } from "test/auditUsage/auditUsage.test.helpers";
import BrowserEngineBreakdownChart from "./browserEngineBreakdown";

jest.mock("echarts-for-react", () => require("test/auditUsage/auditUsage.test.helpers").createEchartsModule());

// Horizontal stacked bars: one bar per browser, one series per layout engine. Same construction as the device chart.

const log = (agentName?: string, layoutEngineName?: string) => ({ agentName, layoutEngineName });
const seriesOf = () => latestChart().option.series.map((series: any) => ({ name: series.name, data: series.data }));

describe("[BrowserEngineBreakdownChart]", () => {
  it("makes a bar per browser and a stacked series per layout engine with the number of views", () => {
    render(
      <BrowserEngineBreakdownChart
        data={[log("Chrome", "Blink"), log("Chrome", "Blink"), log("Edge", "Blink"), log("Firefox", "Gecko"), log("Firefox", "Gecko")]}
      />
    );

    const { option } = latestChart();
    expect(option.yAxis).toMatchObject({ type: "category", data: ["Chrome", "Edge", "Firefox"] });
    expect(option.xAxis.type).toBe("value");
    expect(seriesOf()).toEqual([
      { name: "Blink", data: [2, 1, undefined] },
      { name: "Gecko", data: [undefined, undefined, 2] },
    ]);
    expect(option.series.every((series: any) => series.type === "bar" && series.stack === "total")).toBe(true);
  });

  it("draws nothing for no logs", () => {
    render(<BrowserEngineBreakdownChart data={[]} />);

    expect(latestChart().option.yAxis.data).toEqual([]);
    expect(latestChart().option.series).toEqual([]);
  });

  describe("COV-DEF-605 a log without browser or engine is counted as unknown", () => {
    // each field is missing on its own, so the label of the bar and the count of the series fail independently
    describe("a view whose browser is missing", () => {
      let axis: string[];
      let series: Array<{ name: string; data: unknown[] }>;

      beforeEach(() => {
        render(<BrowserEngineBreakdownChart data={[log(undefined, "Gecko"), log(undefined, "Gecko")]} />);
        axis = latestChart().option.yAxis.data;
        series = seriesOf();
      });

      it("keeps the count of the views (fix-agnostic precondition)", () => {
        expect(axis).toHaveLength(1);
        expect(series).toEqual([{ name: "Gecko", data: [2] }]);
      });

      // COV-DEF-605: browserEngineBreakdown.tsx falls back to 'Unkown' for the bar label but counts unknown browsers as 'Unknown' (plans/coverage-defects.md)
      it.failing("COV-DEF-605 the bar of the views without a browser is labelled 'Unknown'", () => {
        expect(axis).toEqual(["Unknown"]);
      });
    });

    describe("a view whose layout engine is missing", () => {
      let axis: string[];
      let series: Array<{ name: string; data: unknown[] }>;

      beforeEach(() => {
        render(<BrowserEngineBreakdownChart data={[log("Firefox", undefined), log("Firefox", undefined)]} />);
        axis = latestChart().option.yAxis.data;
        series = seriesOf();
      });

      it("has one bar and one series for them (fix-agnostic precondition)", () => {
        expect(axis).toEqual(["Firefox"]);
        expect(series).toHaveLength(1);
        expect(series[0].data).toHaveLength(1);
      });

      // COV-DEF-605: browserEngineBreakdown.tsx counts unknown engines as 'Unknown' but looks the series up as 'Unkown', so the count is lost (plans/coverage-defects.md)
      it.failing("COV-DEF-605 the two views are counted in an 'Unknown' series", () => {
        expect(series).toEqual([{ name: "Unknown", data: [2] }]);
      });
    });
  });

  describe("COV-DEF-604 the chart follows its data", () => {
    it("redraws the bars and the series names of the new logs", () => {
      const { rerender } = render(<BrowserEngineBreakdownChart data={[log("Chrome", "Blink")]} />);
      rerender(<BrowserEngineBreakdownChart data={[log("Firefox", "Gecko")]} />);

      expect(latestChart().option.yAxis.data).toEqual(["Firefox"]);
      expect(seriesOf().map((entry: { name: string }) => entry.name)).toEqual(["Gecko"]);
    });

    // the same browser and engine with more views: only the counts change, not the axis or the series names
    describe("more views of the same browser and engine", () => {
      let afterChange: { axis: string[]; series: Array<{ name: string; data: unknown[] }> };

      beforeEach(() => {
        const { rerender } = render(<BrowserEngineBreakdownChart data={[log("Firefox", "Gecko")]} />);
        expect(seriesOf()).toEqual([{ name: "Gecko", data: [1] }]);
        rerender(<BrowserEngineBreakdownChart data={[log("Firefox", "Gecko"), log("Firefox", "Gecko"), log("Firefox", "Gecko")]} />);
        afterChange = { axis: latestChart().option.yAxis.data, series: seriesOf() };
      });

      it("still draws the same bar and one series with one number (fix-agnostic precondition)", () => {
        expect(afterChange.axis).toEqual(["Firefox"]);
        expect(afterChange.series).toHaveLength(1);
        expect(afterChange.series[0].name).toBe("Gecko");
        expect(afterChange.series[0].data).toHaveLength(1);
        expect(typeof afterChange.series[0].data[0]).toBe("number");
      });

      // COV-DEF-604: browserEngineBreakdown.tsx memoises the counts with an empty dependency list (plans/coverage-defects.md)
      it.failing("COV-DEF-604 the counts are those of the new logs", () => {
        expect(afterChange.series).toEqual([{ name: "Gecko", data: [3] }]);
      });
    });
  });
});
