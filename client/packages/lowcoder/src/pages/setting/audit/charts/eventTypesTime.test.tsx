import { act, render, screen } from "@testing-library/react";
import {
  ECHARTS_TEST_ID,
  latestChart,
  latestDataZoomHandler,
  useFakeClock,
  ZOOM_DEBOUNCE_MS,
} from "test/auditUsage/auditUsage.test.helpers";
import EventTypeTimeChart from "./eventTypesTime";

jest.mock("echarts-for-react", () => require("test/auditUsage/auditUsage.test.helpers").createEchartsModule());

// The chart derives its axis, series and zoom range from the events; echarts itself (canvas) is replaced by a recorder of the
// option and of the registered `dataZoom` handler, so the tests assert the derived data and the range a zoom reports.

const EVENT_TYPES = [
  { value: "USER_LOGIN", color: "#111111" },
  { value: "FOLDER_CREATE", color: "#222222" },
];
const LABELS = { USER_LOGIN: "Login", FOLDER_CREATE: "New folder" };
const midday = (day: number) => `2025-03-${String(day).padStart(2, "0")}T12:00:00.000Z`;
const log = (day: number, eventType: string) => ({ eventTime: midday(day), eventType });

function renderChart(data: any[], overrides: { labels?: any; types?: any[] } = {}) {
  const setDateRange = jest.fn();
  render(
    <EventTypeTimeChart
      data={data}
      eventTypeLabels={overrides.labels ?? LABELS}
      eventTypes={overrides.types ?? EVENT_TYPES}
      setDateRange={setDateRange}
    />
  );
  return { setDateRange };
}

describe("[EventTypeTimeChart] derived data", () => {
  it("makes one stacked bar series per event type, counted per day with the days without events at zero", () => {
    renderChart([log(1, "USER_LOGIN"), log(1, "USER_LOGIN"), log(3, "USER_LOGIN"), log(2, "FOLDER_CREATE")]);

    const { option } = latestChart();
    expect(option.xAxis.data).toEqual(["2025-03-01", "2025-03-02", "2025-03-03"]);
    expect(option.series).toHaveLength(2);
    const [login, folder] = option.series;
    expect(login).toMatchObject({ name: "Login", type: "bar", stack: "total", data: [2, 0, 1] });
    expect(folder).toMatchObject({ name: "New folder", data: [0, 1, 0] });
  });

  it("colours a series with the colour of its event type and falls back to grey and to the raw type name", () => {
    renderChart([log(1, "USER_LOGIN"), log(1, "SERVER_INFO")]);

    const [known, unknown] = latestChart().option.series;
    expect(known.itemStyle.color).toBe("#111111");
    expect(unknown.itemStyle.color).toBe("#8c8c8c");
    expect(unknown.name).toBe("SERVER_INFO"); // no label for it
  });

  it("covers every day between the first and the last event, including a single day", () => {
    renderChart([log(5, "USER_LOGIN")]);
    expect(latestChart().option.xAxis.data).toEqual(["2025-03-05"]);
  });

  it("shows the last seven days up to today when there are no events", () => {
    useFakeClock(new Date(2025, 2, 10, 12, 0, 0));
    renderChart([]);

    const { option } = latestChart();
    expect(option.xAxis.data).toEqual([
      "2025-03-03",
      "2025-03-04",
      "2025-03-05",
      "2025-03-06",
      "2025-03-07",
      "2025-03-08",
      "2025-03-09",
      "2025-03-10",
    ]);
    expect(option.series).toEqual([]);
  });

  it("renders the echarts component with a fixed height and a slider and an inside zoom on the x axis", () => {
    renderChart([log(1, "USER_LOGIN")]);

    expect(screen.getByTestId(ECHARTS_TEST_ID)).toBeInTheDocument();
    const { option, style } = latestChart();
    expect(style).toMatchObject({ height: "400px" });
    expect(option.dataZoom.map((zoom: any) => zoom.type)).toEqual(["slider", "inside"]);
  });

  describe("COV-DEF-602 an event without a time does not blank the axis", () => {
    let option: any;

    beforeEach(() => {
      renderChart([log(1, "USER_LOGIN"), log(3, "USER_LOGIN"), { eventType: "USER_LOGIN" }]);
      option = latestChart().option;
    });

    it("draws the chart with an axis list and one series for the event type (fix-agnostic precondition)", () => {
      expect(Array.isArray(option.xAxis.data)).toBe(true);
      expect(option.series).toHaveLength(1);
      expect(option.series[0].name).toBe("Login");
      // the series has one value per axis entry, whatever the axis is
      expect(option.series[0].data).toHaveLength(option.xAxis.data.length);
    });

    // COV-DEF-602: eventTypesTime.tsx builds the day range from NaN when one event has no eventTime (plans/coverage-defects.md)
    it.failing("COV-DEF-602 the axis still covers the days of the events that have a time, with their counts", () => {
      expect(option.xAxis.data).toEqual(["2025-03-01", "2025-03-02", "2025-03-03"]);
      expect(option.series[0].data).toEqual([1, 0, 1]);
    });
  });

  describe("COV-DEF-602 (second symptom) an unparsable time does not blank the axis either", () => {
    let option: any;

    beforeEach(() => {
      renderChart([log(1, "USER_LOGIN"), log(3, "USER_LOGIN"), { eventTime: "not a date", eventType: "USER_LOGIN" }]);
      option = latestChart().option;
    });

    it("draws the chart with an axis list and one series with a value per axis entry (fix-agnostic precondition)", () => {
      expect(Array.isArray(option.xAxis.data)).toBe(true);
      expect(option.series).toHaveLength(1);
      expect(option.series[0].data).toHaveLength(option.xAxis.data.length);
    });

    // COV-DEF-602: the day range is built from NaN for an unparsable time as it is for a missing one (plans/coverage-defects.md)
    it.failing("COV-DEF-602 the axis still covers the days of the events that have a valid time, with their counts", () => {
      expect(option.xAxis.data).toEqual(["2025-03-01", "2025-03-02", "2025-03-03"]);
      expect(option.series[0].data).toEqual([1, 0, 1]);
    });
  });
});

describe("[EventTypeTimeChart] zoom", () => {
  // eleven days, so that 10 % is one day
  const ELEVEN_DAYS = Array.from({ length: 11 }, (_, index) => log(index + 1, "USER_LOGIN"));
  const endOfLocalDay = (day: number) => new Date(2025, 2, day, 23, 59, 59, 999).toISOString();

  it("reports the range of a batched zoom event as start of the first day to end of the last day, after the debounce", () => {
    useFakeClock();
    const { setDateRange } = renderChart(ELEVEN_DAYS);

    act(() => latestDataZoomHandler()({ batch: [{ start: 10, end: 50 }] }));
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

  it("reports the range of a direct zoom event the same way", () => {
    useFakeClock();
    const { setDateRange } = renderChart(ELEVEN_DAYS);

    act(() => latestDataZoomHandler()({ start: 0, end: 100 }));
    act(() => {
      jest.advanceTimersByTime(ZOOM_DEBOUNCE_MS);
    });

    expect(setDateRange).toHaveBeenCalledWith({
      fromTimestamp: "2025-03-01T00:00:00.000Z",
      toTimestamp: endOfLocalDay(11),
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
      jest.advanceTimersByTime(ZOOM_DEBOUNCE_MS - 1);
    });
    expect(setDateRange).not.toHaveBeenCalled();
    act(() => {
      jest.advanceTimersByTime(1);
    });

    expect(setDateRange).toHaveBeenCalledTimes(1);
    expect(setDateRange).toHaveBeenCalledWith({
      fromTimestamp: "2025-03-06T00:00:00.000Z",
      toTimestamp: endOfLocalDay(11),
    });
  });

  it.each([
    ["an empty batch", { batch: [] }],
    ["an event without a range", {}],
    ["a start without an end", { start: 10 }],
  ])("ignores %s", (_name, payload) => {
    useFakeClock();
    const { setDateRange } = renderChart(ELEVEN_DAYS);

    act(() => latestDataZoomHandler()(payload));
    act(() => {
      jest.advanceTimersByTime(ZOOM_DEBOUNCE_MS * 2);
    });

    expect(setDateRange).not.toHaveBeenCalled();
  });
});
