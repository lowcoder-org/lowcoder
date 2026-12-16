import log from "loglevel";
import { CACHE_PREFIX, memo, profilerCallback } from "./cacheUtils";

class A {
  cnt = 0;

  @memo
  getV() {
    return this.getWithoutMemo();
  }

  getWithoutMemo() {
    this.cnt += 1;
    return 1 + this.cnt;
  }
}

test("test memo", () => {
  let a = new A();
  expect(a.getWithoutMemo()).toEqual(2);
  expect(a.getWithoutMemo()).toEqual(3);
  expect(a.getWithoutMemo()).toEqual(4);
  a = new A();
  expect(a.getV()).toEqual(2);
  expect(a.getV()).toEqual(2);
  expect(a.getV()).toEqual(2);
});

describe("memo", () => {
  class Counter {
    calls = 0;
    @memo
    nothing() {
      this.calls += 1;
      return undefined;
    }
  }

  it("caches an undefined result too", () => {
    const counter = new Counter();
    counter.nothing();
    counter.nothing();
    expect(counter.calls).toBe(1);
  });

  it("keeps the cache per instance", () => {
    const first = new Counter();
    const second = new Counter();
    first.nothing();
    second.nothing();
    expect([first.calls, second.calls]).toEqual([1, 1]);
  });

  it("stores the cache under the documented prefixed key", () => {
    const counter = new Counter();
    counter.nothing();
    expect((counter as any)[CACHE_PREFIX + "nothing"]).toEqual([undefined]);
  });
});

describe("profilerCallback", () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  const callWith = (actualDuration: number) =>
    profilerCallback("tree", "update", actualDuration, 3, 100, 140);

  it("warns with all the profiling data when the commit took longer than 20 ms", () => {
    const warnSpy = jest.spyOn(log, "warn").mockImplementation(() => {});
    callWith(20.5);
    expect(warnSpy).toHaveBeenCalledWith("tree", "update", 20.5, 3, 100, 140);
  });

  it("stays silent at exactly 20 ms and below", () => {
    const warnSpy = jest.spyOn(log, "warn").mockImplementation(() => {});
    callWith(20);
    callWith(0);
    expect(warnSpy).not.toHaveBeenCalled();
  });
});
