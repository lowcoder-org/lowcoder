import { render } from "@testing-library/react";
import { latestChart } from "test/auditUsage/auditUsage.test.helpers";
import DeviceOSBreakdownChart from "./deviceOSBreakdown";

jest.mock("echarts-for-react", () => require("test/auditUsage/auditUsage.test.helpers").createEchartsModule());

// Stacked bars: one bar per device class, one series per operating system. The counts of the series are looked up in a table
// the component builds from the logs.

const log = (deviceClass?: string, operatingSystemName?: string) => ({ deviceClass, operatingSystemName });
const seriesOf = () => latestChart().option.series.map((series: any) => ({ name: series.name, data: series.data }));

describe("[DeviceOSBreakdownChart]", () => {
  it("makes a bar per device class and a stacked series per operating system with the number of views", () => {
    render(
      <DeviceOSBreakdownChart
        data={[log("Phone", "Android"), log("Phone", "Android"), log("Phone", "iOS"), log("Desktop", "Linux"), log("Desktop", "Linux"), log("Desktop", "Linux")]}
      />
    );

    const { option } = latestChart();
    expect(option.xAxis.data).toEqual(["Phone", "Desktop"]);
    expect(seriesOf()).toEqual([
      { name: "Android", data: [2, undefined] },
      { name: "iOS", data: [1, undefined] },
      { name: "Linux", data: [undefined, 3] },
    ]);
    expect(option.series.every((series: any) => series.type === "bar" && series.stack === "total")).toBe(true);
  });

  it("draws nothing for no logs", () => {
    render(<DeviceOSBreakdownChart data={[]} />);

    expect(latestChart().option.xAxis.data).toEqual([]);
    expect(latestChart().option.series).toEqual([]);
  });

  it("counts an operating system on two devices on each of them", () => {
    render(<DeviceOSBreakdownChart data={[log("Phone", "Linux"), log("Desktop", "Linux"), log("Desktop", "Linux")]} />);

    expect(seriesOf()).toEqual([{ name: "Linux", data: [1, 2] }]);
  });

  describe("COV-DEF-605 a log without device or operating system is counted as unknown", () => {
    // each field is missing on its own, so the label of the bar and the count of the series fail independently
    describe("a view whose device is missing", () => {
      let axis: string[];
      let series: Array<{ name: string; data: unknown[] }>;

      beforeEach(() => {
        render(<DeviceOSBreakdownChart data={[log(undefined, "iOS"), log(undefined, "iOS")]} />);
        axis = latestChart().option.xAxis.data;
        series = seriesOf();
      });

      it("keeps the count of the views (fix-agnostic precondition)", () => {
        expect(axis).toHaveLength(1);
        expect(series).toEqual([{ name: "iOS", data: [2] }]);
      });

      // COV-DEF-605: deviceOSBreakdown.tsx falls back to 'Unkown' for the bar label but counts unknown devices as 'Unknown' (plans/coverage-defects.md)
      it.failing("COV-DEF-605 the bar of the views without a device is labelled 'Unknown'", () => {
        expect(axis).toEqual(["Unknown"]);
      });
    });

    describe("a view whose operating system is missing", () => {
      let axis: string[];
      let series: Array<{ name: string; data: unknown[] }>;

      beforeEach(() => {
        render(<DeviceOSBreakdownChart data={[log("Phone", undefined), log("Phone", undefined)]} />);
        axis = latestChart().option.xAxis.data;
        series = seriesOf();
      });

      it("has one bar and one series for them (fix-agnostic precondition)", () => {
        expect(axis).toEqual(["Phone"]);
        expect(series).toHaveLength(1);
        expect(series[0].data).toHaveLength(1);
      });

      // COV-DEF-605: deviceOSBreakdown.tsx counts unknown operating systems as 'Unknown' but looks the series up as 'Unkown', so the count is lost (plans/coverage-defects.md)
      it.failing("COV-DEF-605 the two views are counted in an 'Unknown' series", () => {
        expect(series).toEqual([{ name: "Unknown", data: [2] }]);
      });
    });
  });

  describe("COV-DEF-604 the chart follows its data", () => {
    const series = () => seriesOf();

    it("redraws the bars and the series names of the new logs", () => {
      const { rerender } = render(<DeviceOSBreakdownChart data={[log("Phone", "Android")]} />);
      rerender(<DeviceOSBreakdownChart data={[log("Desktop", "Linux")]} />);

      expect(latestChart().option.xAxis.data).toEqual(["Desktop"]);
      expect(series().map((entry: { name: string }) => entry.name)).toEqual(["Linux"]);
    });

    // the same device and operating system with more views: only the counts change, not the axis or the series names
    describe("more views of the same device and operating system", () => {
      let afterChange: { axis: string[]; series: Array<{ name: string; data: unknown[] }> };

      beforeEach(() => {
        const { rerender } = render(<DeviceOSBreakdownChart data={[log("Desktop", "Linux")]} />);
        expect(series()).toEqual([{ name: "Linux", data: [1] }]);
        rerender(<DeviceOSBreakdownChart data={[log("Desktop", "Linux"), log("Desktop", "Linux"), log("Desktop", "Linux")]} />);
        afterChange = { axis: latestChart().option.xAxis.data, series: series() };
      });

      it("still draws the same bar and one series with one number (fix-agnostic precondition)", () => {
        expect(afterChange.axis).toEqual(["Desktop"]);
        expect(afterChange.series).toHaveLength(1);
        expect(afterChange.series[0].name).toBe("Linux");
        expect(afterChange.series[0].data).toHaveLength(1);
        expect(typeof afterChange.series[0].data[0]).toBe("number");
      });

      // COV-DEF-604: deviceOSBreakdown.tsx memoises the counts with an empty dependency list (plans/coverage-defects.md)
      it.failing("COV-DEF-604 the counts are those of the new logs", () => {
        expect(afterChange.series).toEqual([{ name: "Linux", data: [3] }]);
      });
    });
  });
});
