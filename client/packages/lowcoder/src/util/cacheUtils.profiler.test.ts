import log from "loglevel";
import { profilerCallback } from "util/cacheUtils";

const SLOW_MS = 20;

describe("profilerCallback", () => {
  it("warns with all measurements when a render took more than 20 ms", () => {
    const warn = jest.spyOn(log, "warn").mockImplementation(() => undefined);
    profilerCallback("editor", "update", SLOW_MS + 0.5, 12, 100, 130);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith("editor", "update", SLOW_MS + 0.5, 12, 100, 130);
  });

  it("is quiet for exactly 20 ms and for faster renders", () => {
    const warn = jest.spyOn(log, "warn").mockImplementation(() => undefined);
    profilerCallback("editor", "mount", SLOW_MS, 5, 0, 1);
    profilerCallback("editor", "nested-update", 0, 0, 0, 0);
    expect(warn).not.toHaveBeenCalled();
  });
});
