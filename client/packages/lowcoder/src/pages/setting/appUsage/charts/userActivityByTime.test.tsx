import { act, render } from "@testing-library/react";
import { latestChart, latestDataZoomHandler, useFakeClock, ZOOM_DEBOUNCE_MS } from "test/auditUsage/auditUsage.test.helpers";
import UserActivityByTimeChart from "./userActivityByTime";

jest.mock("echarts-for-react", () => require("test/auditUsage/auditUsage.test.helpers").createEchartsModule());

// App views per day as one line series; zooming the chart reports a date range (debounced) to the dashboard.

const midday = (day: number) => `2025-03-${String(day).padStart(2, "0")}T12:00:00.000Z`;
const view = (day: number) => ({ eventTime: midday(day) });
const endOfLocalDay = (day: number) => new Date(2025, 2, day, 23, 59, 59, 999).toISOString();
const ELEVEN_DAYS = Array.from({ length: 11 }, (_, index) => view(index + 1));

function renderChart(data: any[]) {
  const setDateRange = jest.fn();
  render(<UserActivityByTimeChart data={data} setDateRange={setDateRange} />);
  return { setDateRange };
}

describe("[UserActivityByTimeChart] derived data", () => {
  it("counts the views per day on a day axis that includes the days without views", () => {
    renderChart([view(1), view(1), view(1), view(4)]);

    const { option } = latestChart();
    expect(option.xAxis.data).toEqual(["2025-03-01", "2025-03-02", "2025-03-03", "2025-03-04"]);
    expect(option.series).toHaveLength(1);
    expect(option.series[0]).toMatchObject({ name: "App Views", type: "line", data: [3, 0, 0, 1], itemStyle: { color: "#1890ff" } });
  });

  it("shows the last seven days up to today without views, all at zero", () => {
    useFakeClock(new Date(2025, 2, 10, 12, 0, 0));
    renderChart([]);

    const { option } = latestChart();
    expect(option.xAxis.data).toHaveLength(8);
    expect(option.xAxis.data[0]).toBe("2025-03-03");
    expect(option.xAxis.data[7]).toBe("2025-03-10");
    expect(option.series[0].data).toEqual(Array.from({ length: 8 }, () => 0));
  });

  it("registers a slider and an inside zoom on the x axis", () => {
    renderChart([view(1)]);

    expect(latestChart().option.dataZoom.map((zoom: any) => zoom.type)).toEqual(["slider", "inside"]);
  });

  describe("COV-DEF-602 a view without a time does not blank the axis", () => {
    let option: any;

    beforeEach(() => {
      renderChart([view(1), view(3), {}]);
      option = latestChart().option;
    });

    it("draws the chart with an axis list and one series with a value per axis entry (fix-agnostic precondition)", () => {
      expect(Array.isArray(option.xAxis.data)).toBe(true);
      expect(option.series).toHaveLength(1);
      expect(option.series[0].name).toBe("App Views");
      expect(option.series[0].data).toHaveLength(option.xAxis.data.length);
    });

    // COV-DEF-602: userActivityByTime.tsx builds the day range from NaN when one log has no eventTime (plans/coverage-defects.md)
    it.failing("COV-DEF-602 the axis still covers the days of the views that have a time, with their counts", () => {
      expect(option.xAxis.data).toEqual(["2025-03-01", "2025-03-02", "2025-03-03"]);
      expect(option.series[0].data).toEqual([1, 0, 1]);
    });
  });

  describe("COV-DEF-602 (second symptom) an unparsable time does not blank the axis either", () => {
    let option: any;

    beforeEach(() => {
      renderChart([view(1), view(3), { eventTime: "not a date" }]);
      option = latestChart().option;
    });

    it("draws the chart with an axis list and one series with a value per axis entry (fix-agnostic precondition)", () => {
      expect(Array.isArray(option.xAxis.data)).toBe(true);
      expect(option.series).toHaveLength(1);
      expect(option.series[0].data).toHaveLength(option.xAxis.data.length);
    });

    // COV-DEF-602: the day range is built from NaN for an unparsable time as it is for a missing one (plans/coverage-defects.md)
    it.failing("COV-DEF-602 the axis still covers the days of the views that have a valid time, with their counts", () => {
      expect(option.xAxis.data).toEqual(["2025-03-01", "2025-03-02", "2025-03-03"]);
      expect(option.series[0].data).toEqual([1, 0, 1]);
    });
  });
});

describe("[UserActivityByTimeChart] zoom", () => {
  it("reports the zoomed days as start of the first day to end of the last day after the debounce", () => {
    useFakeClock();
    const { setDateRange } = renderChart(ELEVEN_DAYS);

    act(() => latestDataZoomHandler()({ start: 10, end: 50 }));
    expect(setDateRange).not.toHaveBeenCalled();
    act(() => {
      jest.advanceTimersByTime(ZOOM_DEBOUNCE_MS);
    });

    expect(setDateRange).toHaveBeenCalledTimes(1);
    expect(setDateRange).toHaveBeenCalledWith({
      fromTimestamp: "2025-03-02T00:00:00.000Z",
      toTimestamp: endOfLocalDay(6),
    });
  });

  it("clamps a range past the end of the data to the first and the last day", () => {
    useFakeClock();
    const { setDateRange } = renderChart(ELEVEN_DAYS);

    act(() => latestDataZoomHandler()({ start: 150, end: 200 }));
    act(() => {
      jest.advanceTimersByTime(ZOOM_DEBOUNCE_MS);
    });

    expect(setDateRange).toHaveBeenCalledWith({
      fromTimestamp: "2025-03-01T00:00:00.000Z",
      toTimestamp: endOfLocalDay(11),
    });
  });

  it("reports only the last of several quick zooms", () => {
    useFakeClock();
    const { setDateRange } = renderChart(ELEVEN_DAYS);
    const handler = latestDataZoomHandler();

    act(() => handler({ start: 0, end: 20 }));
    act(() => {
      jest.advanceTimersByTime(ZOOM_DEBOUNCE_MS - 1);
    });
    act(() => handler({ start: 50, end: 100 }));
    act(() => {
      jest.advanceTimersByTime(ZOOM_DEBOUNCE_MS);
    });

    expect(setDateRange).toHaveBeenCalledTimes(1);
    expect(setDateRange).toHaveBeenCalledWith({
      fromTimestamp: "2025-03-06T00:00:00.000Z",
      toTimestamp: endOfLocalDay(11),
    });
  });

  it.each([
    ["an event without a range", {}],
    ["a start without an end", { start: 10 }],
    ["an end without a start", { end: 10 }],
  ])("ignores %s", (_name, payload) => {
    useFakeClock();
    const { setDateRange } = renderChart(ELEVEN_DAYS);

    act(() => latestDataZoomHandler()(payload));
    act(() => {
      jest.advanceTimersByTime(ZOOM_DEBOUNCE_MS * 2);
    });

    expect(setDateRange).not.toHaveBeenCalled();
  });

  describe("COV-DEF-603 a batched zoom event is a zoom", () => {
    const RANGE = { start: 0, end: 50 };
    const EXPECTED_RANGE = { fromTimestamp: "2025-03-01T00:00:00.000Z", toTimestamp: endOfLocalDay(6) };
    let batchedCalls: unknown[][];

    beforeEach(() => {
      useFakeClock();
      const { setDateRange } = renderChart(ELEVEN_DAYS);
      act(() => latestDataZoomHandler()({ batch: [RANGE] }));
      act(() => {
        jest.advanceTimersByTime(ZOOM_DEBOUNCE_MS);
      });
      batchedCalls = setDateRange.mock.calls;
    });

    it("reports the direct form of the same range (fix-agnostic precondition)", () => {
      const { setDateRange } = renderChart(ELEVEN_DAYS);
      act(() => latestDataZoomHandler()(RANGE));
      act(() => {
        jest.advanceTimersByTime(ZOOM_DEBOUNCE_MS);
      });

      expect(setDateRange.mock.calls).toEqual([[EXPECTED_RANGE]]);
    });

    // COV-DEF-603: userActivityByTime.tsx reads start/end only from the top of the event, not from `batch` as eventTypesTime.tsx does for the same two dataZoom components (plans/coverage-defects.md)
    it.failing("COV-DEF-603 the range of a batched zoom event is reported like the direct one", () => {
      expect(batchedCalls).toEqual([[EXPECTED_RANGE]]);
    });
  });
});
