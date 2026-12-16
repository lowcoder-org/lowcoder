import log from "loglevel";
import { CALM_DOWN_TIMEOUT } from "constants/perf";
import { restoreProperty } from "test/teardown.test.helpers";

type PerfUtils = typeof import("util/perfUtils");

const FLUSH_INTERVAL_MS = 2000;

// the module keeps its records and its "interval started" flag at module level: every test gets a fresh copy
function loadPerfUtils(): PerfUtils {
  let loaded: PerfUtils | undefined;
  jest.isolateModules(() => {
    // the isolated copy would load its own logger: give it the one the test spies on
    jest.doMock("loglevel", () => log);
    loaded = require("util/perfUtils");
  });
  jest.dontMock("loglevel");
  return loaded as PerfUtils;
}

/** `performance.now` answering the given readings in order (the last one repeats). */
function stubNow(...readings: number[]) {
  let index = 0;
  return jest.spyOn(performance, "now").mockImplementation(() => readings[Math.min(index++, readings.length - 1)]);
}

/** jsdom's `performance` has no mark/measure API; this installs members for the test and removes them afterwards. */
function stubPerformance(members: Record<string, unknown>) {
  for (const [name, value] of Object.entries(members)) {
    restoreProperty(performance, name, Object.getOwnPropertyDescriptor(performance, name));
    Object.defineProperty(performance, name, { configurable: true, writable: true, value });
  }
}

beforeEach(() => {
  jest.useFakeTimers();
});
afterEach(() => {
  jest.useRealTimers();
});

describe("cost", () => {
  it("returns the elapsed time of the function, and runs it exactly once", () => {
    const { cost } = loadPerfUtils();
    stubNow(100, 142.5);
    const fn = jest.fn();
    expect(cost(fn)).toBe(42.5);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("propagates an error of the function", () => {
    const { cost } = loadPerfUtils();
    expect(() =>
      cost(() => {
        throw new Error("fails");
      })
    ).toThrow("fails");
  });
});

describe("statPerf / showCost with the cost switch off", () => {
  it("return the function's result without measuring", () => {
    const { statPerf, showCost } = loadPerfUtils();
    const now = stubNow(1);
    expect(statPerf("label", () => "result")).toBe("result");
    expect(showCost("label", () => 7)).toBe(7);
    expect(now).not.toHaveBeenCalled();
  });

  it("propagate an error of the function", () => {
    const { statPerf, showCost } = loadPerfUtils();
    const boom = () => {
      throw new Error("inner");
    };
    expect(() => statPerf("label", boom)).toThrow("inner");
    expect(() => showCost("label", boom)).toThrow("inner");
  });
});

describe("stop watch and the periodic report", () => {
  it("collects the count and average per key and prints them every two seconds, then forgets them", () => {
    const logSpy = jest.spyOn(log, "log").mockImplementation(() => undefined);
    const { startStopWatch } = loadPerfUtils();
    stubNow(0, 10, 100, 130, 200, 201); // watch 1: 10 ms, watch 2: 30 ms, other key: 1 ms
    startStopWatch("render").end();
    startStopWatch("render").end();
    startStopWatch("fetch").end();
    expect(logSpy).not.toHaveBeenCalled();

    jest.advanceTimersByTime(FLUSH_INTERVAL_MS - 1);
    expect(logSpy).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1);
    expect(logSpy.mock.calls.map((call) => call[0])).toEqual([
      "key: render, detail: count 2, avg 20",
      "key: fetch, detail: count 1, avg 1",
    ]);

    logSpy.mockClear();
    jest.advanceTimersByTime(FLUSH_INTERVAL_MS);
    expect(logSpy).not.toHaveBeenCalled(); // records were cleared by the previous report
  });

  it("starts one timer for any number of measurements", () => {
    jest.spyOn(log, "log").mockImplementation(() => undefined);
    const intervalSpy = jest.spyOn(window, "setInterval");
    const { startStopWatch } = loadPerfUtils();
    stubNow(1);
    startStopWatch("a").end();
    startStopWatch("b").end();
    startStopWatch("a").end();
    expect(intervalSpy).toHaveBeenCalledTimes(1);
    expect(intervalSpy).toHaveBeenCalledWith(expect.any(Function), FLUSH_INTERVAL_MS);
  });

  it("starts a new count after a report", () => {
    const logSpy = jest.spyOn(log, "log").mockImplementation(() => undefined);
    const { startStopWatch } = loadPerfUtils();
    stubNow(0, 4, 10, 16);
    startStopWatch("k").end();
    jest.advanceTimersByTime(FLUSH_INTERVAL_MS);
    startStopWatch("k").end();
    jest.advanceTimersByTime(FLUSH_INTERVAL_MS);
    expect(logSpy.mock.calls.map((call) => call[0])).toEqual(["key: k, detail: count 1, avg 4", "key: k, detail: count 1, avg 6"]);
  });
});

describe("perfMethod", () => {
  it("wraps the method: same result, same `this`, same arguments, and one measurement under the method's name", () => {
    const logSpy = jest.spyOn(log, "log").mockImplementation(() => undefined);
    const { perfMethod } = loadPerfUtils();
    stubNow(5, 9);
    const target = { factor: 3, scale(a: number, b: number) { return (a + b) * this.factor; } };
    const descriptor = Object.getOwnPropertyDescriptor(target, "scale") as PropertyDescriptor;
    perfMethod(target, "scale", descriptor);
    expect(descriptor.value.call(target, 1, 2)).toBe(9);
    jest.advanceTimersByTime(FLUSH_INTERVAL_MS);
    expect(logSpy).toHaveBeenCalledWith("key: scale, detail: count 1, avg 4");
  });

  it("does not record a measurement when the method throws", () => {
    const logSpy = jest.spyOn(log, "log").mockImplementation(() => undefined);
    const { perfMethod } = loadPerfUtils();
    stubNow(1);
    const descriptor: PropertyDescriptor = {
      value() {
        throw new Error("method failed");
      },
    };
    perfMethod({}, "failing", descriptor);
    expect(() => descriptor.value()).toThrow("method failed");
    jest.advanceTimersByTime(FLUSH_INTERVAL_MS * 2);
    expect(logSpy).not.toHaveBeenCalled();
  });
});

describe("perfMark", () => {
  it("does nothing when the browser has no performance.mark", () => {
    const { perfMark } = loadPerfUtils();
    expect(perfMark("x")).toBeUndefined();
  });

  it("delegates to performance.mark and returns its entry", () => {
    const { perfMark } = loadPerfUtils();
    const entry = { name: "x" };
    const mark = jest.fn(() => entry);
    stubPerformance({ mark });
    expect(perfMark("x")).toBe(entry);
    expect(mark).toHaveBeenCalledWith("x");
  });
});

describe("perfMeasure", () => {
  const START = "s";
  const END = "e";
  const marksPresent = (...names: string[]) => jest.fn((name: string) => (names.includes(name) ? [{ name }] : []));

  it("does nothing without performance.measure or getEntriesByName", () => {
    const { perfMeasure } = loadPerfUtils();
    expect(perfMeasure("m", START, END)).toBeUndefined();
    stubPerformance({ measure: jest.fn() });
    expect(perfMeasure("m", START, END)).toBeUndefined(); // still no getEntriesByName
  });

  it("does nothing when either mark is missing", () => {
    const { perfMeasure } = loadPerfUtils();
    const measure = jest.fn();
    stubPerformance({ measure, getEntriesByName: marksPresent(START) });
    expect(perfMeasure("m", START, END)).toBeUndefined();
    stubPerformance({ getEntriesByName: marksPresent(END) });
    expect(perfMeasure("m", START, END)).toBeUndefined();
    expect(measure).not.toHaveBeenCalled();
  });

  it("measures between the two marks, passing the detail, and returns the measure", () => {
    const { perfMeasure } = loadPerfUtils();
    const result = { duration: 12 };
    const measure = jest.fn(() => result);
    const getEntriesByName = marksPresent(START, END);
    stubPerformance({ measure, getEntriesByName });
    expect(perfMeasure("m", START, END, { why: "test" })).toBe(result);
    expect(measure).toHaveBeenCalledWith("m", { start: START, end: END, detail: { why: "test" } });
    expect(getEntriesByName).toHaveBeenCalledWith(START, "mark");
    expect(getEntriesByName).toHaveBeenCalledWith(END, "mark");
  });
});

describe("perfClear", () => {
  it("clears marks and measures", () => {
    const { perfClear } = loadPerfUtils();
    const clearMarks = jest.fn();
    const clearMeasures = jest.fn();
    stubPerformance({ clearMarks, clearMeasures });
    perfClear();
    expect(clearMarks).toHaveBeenCalledTimes(1);
    expect(clearMeasures).toHaveBeenCalledTimes(1);
  });
});

describe("window.printPerf", () => {
  const MARKS = [
    { name: "start", startTime: 10 },
    { name: "app-calm-down", startTime: 5000 },
  ];
  const MEASURES = [
    { name: "app-calm-down-from-dsl-loaded", duration: 4000, detail: { a: 1 } },
    { name: "other", duration: 7, detail: undefined },
  ];
  const install = () => {
    const getEntriesByType = jest.fn((type: string) => (type === "mark" ? MARKS : MEASURES));
    stubPerformance({ getEntriesByType });
    return getEntriesByType;
  };

  it("prints marks and measures as one JSON line by default, with the calm-down timeout taken off", () => {
    loadPerfUtils();
    install();
    const logSpy = jest.spyOn(log, "log").mockImplementation(() => undefined);
    window.printPerf();
    expect(logSpy).toHaveBeenCalledTimes(1);
    expect(JSON.parse(logSpy.mock.calls[0][0] as string)).toEqual([
      { type: "mark", name: "start", startTime: 10 },
      { type: "mark", name: "app-calm-down", startTime: 5000 - CALM_DOWN_TIMEOUT },
      { type: "measure", name: "app-calm-down-from-dsl-loaded", duration: 4000 - CALM_DOWN_TIMEOUT, detail: { a: 1 } },
      { type: "measure", name: "other", duration: 7 },
    ]);
    expect(logSpy.mock.calls[0][0]).not.toContain("\n");
  });

  it("indents the JSON for prettyJSON", () => {
    loadPerfUtils();
    install();
    const logSpy = jest.spyOn(log, "log").mockImplementation(() => undefined);
    (window.printPerf as (params?: unknown) => void)({ format: "prettyJSON", measure: false });
    const printed = logSpy.mock.calls[0][0] as string;
    expect(printed).toContain('\n    {\n        "type": "mark"');
    expect(JSON.parse(printed)).toHaveLength(2);
  });

  it("logs the rows themselves for the table format, with the detail serialized", () => {
    loadPerfUtils();
    install();
    const infoSpy = jest.spyOn(log, "info").mockImplementation(() => undefined);
    const logSpy = jest.spyOn(log, "log").mockImplementation(() => undefined);
    (window.printPerf as (params?: unknown) => void)({ format: "table" });
    expect(logSpy).not.toHaveBeenCalled();
    const rows = infoSpy.mock.calls[0][0] as unknown as { type: string; name: string; detail?: unknown }[];
    expect(rows.find((row) => row.name === "app-calm-down-from-dsl-loaded")?.detail).toBe('{"a":1}');
  });

  it("can leave out marks or measures", () => {
    loadPerfUtils();
    const getEntriesByType = install();
    const logSpy = jest.spyOn(log, "log").mockImplementation(() => undefined);
    (window.printPerf as (params?: unknown) => void)({ mark: false });
    expect(getEntriesByType).toHaveBeenCalledTimes(1);
    expect(getEntriesByType).toHaveBeenCalledWith("measure");
    expect((JSON.parse(logSpy.mock.calls[0][0] as string) as { type: string }[]).every((row) => row.type === "measure")).toBe(true);

    getEntriesByType.mockClear();
    (window.printPerf as (params?: unknown) => void)({ measure: false });
    expect(getEntriesByType).toHaveBeenCalledTimes(1);
    expect(getEntriesByType).toHaveBeenCalledWith("mark");
  });
});
