import log from "loglevel";
import { CACHE_PREFIX } from "./cacheUtils";
import {
  containFields,
  getObjectId,
  lastValueIfEqual,
  limitExecutor,
  safeJSONStringify,
  setFields,
  setFieldsNoTypeCheck,
  shallowEqual,
  toType,
} from "./objectUtils";

class A {
  v1: string;
  private v2: number;
  constructor(v1: string, v2: number) {
    this.v1 = v1;
    this.v2 = v2;
  }
  getV2Add() {
    return this.v2 + 10;
  }
}
test("test bool control value", () => {
  const a = new A("XX", 10);
  let a2 = setFields(a, {});
  expect(a2.v1).toEqual("XX");
  expect(a2.getV2Add()).toEqual(20);
  a2 = setFields(a, { v1: "X2" });
  expect(a2.v1).toEqual("X2");
  a2 = setFieldsNoTypeCheck(a, { v1: "YY", v2: 13 });
  expect(a2.v1).toEqual("YY");
  expect(a2.getV2Add()).toEqual(23);
});

test("test limit executors", () => {
  jest.useFakeTimers();
  try {
    const target = {};
    const calls: string[] = [];
    limitExecutor(target, "test", "throttle", 200)(() => calls.push("first"));
    // the first call of a throttled executor runs at once
    expect(calls).toEqual(["first"]);

    jest.advanceTimersByTime(10);
    // same mode and delay: the same throttled executor, still inside its window, so the call is queued
    limitExecutor(target, "test", "throttle", 200)(() => calls.push("second"));
    expect(calls).toEqual(["first"]);

    // delay changed, so a new executor is created and its first call runs at once
    limitExecutor(target, "test", "throttle", 300)(() => calls.push("third"));
    expect(calls).toEqual(["first", "third"]);

    // the queued call of the old executor runs when its window ends
    jest.advanceTimersByTime(200);
    expect(calls).toEqual(["first", "third", "second"]);
  } finally {
    jest.useRealTimers();
  }
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe("lastValueIfEqual", () => {
  const sameJson = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

  it("returns the cached reference when the new result is equal", () => {
    const target = {};
    const first = { v: 1 };
    expect(lastValueIfEqual(target, "k", first, sameJson)).toBe(first);
    const second = { v: 1 };
    expect(lastValueIfEqual(target, "k", second, sameJson)).toBe(first);
  });

  it("replaces the cache with a result that is not equal", () => {
    const target = {};
    const first = { v: 1 };
    lastValueIfEqual(target, "k", first, sameJson);
    const changed = { v: 2 };
    expect(lastValueIfEqual(target, "k", changed, sameJson)).toBe(changed);
    // the changed value is the new cache
    expect(lastValueIfEqual(target, "k", { v: 2 }, sameJson)).toBe(changed);
  });

  it("keeps separate caches per key and per target", () => {
    const t1 = {};
    const t2 = {};
    const a = { v: 1 };
    lastValueIfEqual(t1, "k1", a, sameJson);
    const b = { v: 1 };
    expect(lastValueIfEqual(t1, "k2", b, sameJson)).toBe(b);
    expect(lastValueIfEqual(t2, "k1", { v: 1 }, sameJson)).not.toBe(a);
  });

  it("does not call isEqual for the first value, and compares later ones against the cache", () => {
    const isEqual = jest.fn(() => true);
    const target = {};
    lastValueIfEqual(target, "k", 5, isEqual);
    expect(isEqual).not.toHaveBeenCalled();
    expect(lastValueIfEqual(target, "k", 7, isEqual)).toBe(5);
    expect(isEqual).toHaveBeenCalledWith(5, 7);
  });

  it("stores the cache under a prefixed key on the target", () => {
    const target: Record<string, unknown> = {};
    lastValueIfEqual(target, "k", "v", sameJson);
    expect(target["__lvif__k"]).toBe("v");
  });
});

describe("limitExecutor", () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it("debounce runs only the last submitted function, once, after the delay", () => {
    const target = {};
    const calls: string[] = [];
    const run = (name: string) => limitExecutor(target, "d", "debounce", 100)(() => calls.push(name));
    run("one");
    jest.advanceTimersByTime(50);
    run("two");
    jest.advanceTimersByTime(50);
    expect(calls).toEqual([]);
    run("three");
    jest.advanceTimersByTime(99);
    expect(calls).toEqual([]);
    jest.advanceTimersByTime(1);
    expect(calls).toEqual(["three"]);
  });

  it("throttle runs the first call right away and drops calls inside the window except the trailing one", () => {
    const target = {};
    const calls: string[] = [];
    const run = (name: string) => limitExecutor(target, "t", "throttle", 100)(() => calls.push(name));
    run("one");
    expect(calls).toEqual(["one"]);
    run("two");
    run("three");
    expect(calls).toEqual(["one"]);
    jest.advanceTimersByTime(100);
    expect(calls).toEqual(["one", "three"]);
  });

  it("reuses the executor while mode and delay stay the same", () => {
    const target = {};
    expect(limitExecutor(target, "k", "debounce", 100)).toBe(limitExecutor(target, "k", "debounce", 100));
  });

  it("creates a new executor when the delay changes", () => {
    const target = {};
    const first = limitExecutor(target, "k", "debounce", 100);
    expect(limitExecutor(target, "k", "debounce", 200)).not.toBe(first);
  });

  it("creates a new executor when the mode changes", () => {
    const target = {};
    const first = limitExecutor(target, "k", "debounce", 100);
    expect(limitExecutor(target, "k", "throttle", 100)).not.toBe(first);
  });

  it("an executor without delay still runs the function (lodash waits 0 ms)", () => {
    const target = {};
    const fn = jest.fn();
    limitExecutor(target, "k", "debounce")(fn);
    jest.advanceTimersByTime(1);
    expect(fn).toHaveBeenCalledTimes(1);
  });
});

describe("shallowEqual", () => {
  it("is true for the same object and for equal flat contents in any key order", () => {
    const o = { a: 1 };
    expect(shallowEqual(o, o)).toBe(true);
    expect(shallowEqual({ a: 1, b: "x" }, { b: "x", a: 1 })).toBe(true);
    expect(shallowEqual({}, {})).toBe(true);
  });

  it("compares values by reference, not deeply", () => {
    expect(shallowEqual({ a: { n: 1 } }, { a: { n: 1 } })).toBe(false);
    const inner = { n: 1 };
    expect(shallowEqual({ a: inner }, { a: inner })).toBe(true);
  });

  it("is false when the key counts differ", () => {
    expect(shallowEqual({ a: 1 }, { a: 1, b: 2 })).toBe(false);
    expect(shallowEqual({ a: 1, b: 2 }, { a: 1 })).toBe(false);
  });

  it("is false for the same number of keys with different names", () => {
    expect(shallowEqual({ a: undefined }, { b: undefined })).toBe(false);
  });

  it("distinguishes a key holding undefined from a missing key", () => {
    expect(shallowEqual({ a: undefined, b: 1 }, { a: undefined, b: 1 })).toBe(true);
    expect(shallowEqual({ a: undefined }, { c: 1 })).toBe(false);
  });

  it("is false when one value differs", () => {
    expect(shallowEqual({ a: 1, b: 2 }, { a: 1, b: 3 })).toBe(false);
  });
});

describe("containFields", () => {
  it("is true when no fields are required", () => {
    expect(containFields({ a: 1 })).toBe(true);
    expect(containFields({ a: 1 }, undefined)).toBe(true);
    expect(containFields({ a: 1 }, {})).toBe(true);
  });

  it("is true when every field is held by reference-equal values", () => {
    const inner = {};
    expect(containFields({ a: 1, b: inner, c: "z" }, { a: 1, b: inner })).toBe(true);
  });

  it("is false when a field value differs or a field is missing", () => {
    expect(containFields({ a: 1 }, { a: 2 })).toBe(false);
    expect(containFields({ a: 1 }, { b: 1 })).toBe(false);
    expect(containFields({ a: {} }, { a: {} })).toBe(false);
  });

  it("a missing field matches a required undefined", () => {
    expect(containFields({}, { a: undefined })).toBe(true);
  });
});

describe("setFieldsNoTypeCheck cache keys", () => {
  const KEPT = "kept";
  const DROPPED = "dropped";
  function withCaches() {
    return Object.assign(new A("v", 1), {
      [CACHE_PREFIX + KEPT]: "cache-kept",
      [CACHE_PREFIX + DROPPED]: "cache-dropped",
    });
  }

  it("drops every cache entry by default", () => {
    const res: any = setFieldsNoTypeCheck(withCaches(), { v1: "new" });
    expect(res.v1).toBe("new");
    expect(Object.keys(res).filter((k) => k.startsWith(CACHE_PREFIX))).toEqual([]);
  });

  it("keeps only the cache entries named in keepCacheKeys", () => {
    const res: any = setFieldsNoTypeCheck(withCaches(), {}, { keepCacheKeys: [KEPT] });
    expect(res[CACHE_PREFIX + KEPT]).toBe("cache-kept");
    expect(res[CACHE_PREFIX + DROPPED]).toBeUndefined();
  });

  it("drops everything with an empty keepCacheKeys, and with params that carry no list", () => {
    expect((setFieldsNoTypeCheck(withCaches(), {}, { keepCacheKeys: [] }) as any)[CACHE_PREFIX + KEPT]).toBeUndefined();
    expect((setFieldsNoTypeCheck(withCaches(), {}, {}) as any)[CACHE_PREFIX + KEPT]).toBeUndefined();
  });

  it("does not touch the original object and keeps the prototype", () => {
    const original = withCaches();
    const res = setFieldsNoTypeCheck(original, { v1: "other" });
    expect(res).toBeInstanceOf(A);
    expect(res).not.toBe(original);
    expect(original.v1).toBe("v");
    expect((original as any)[CACHE_PREFIX + DROPPED]).toBe("cache-dropped");
  });

  it("fields passed in win over the copied ones, and may re-add a cache entry", () => {
    const res: any = setFieldsNoTypeCheck(withCaches(), { [CACHE_PREFIX + DROPPED]: "fresh" });
    expect(res[CACHE_PREFIX + DROPPED]).toBe("fresh");
  });
});

describe("toType", () => {
  it.each([
    [1, "number"],
    [NaN, "number"],
    [true, "boolean"],
    ["s", "string"],
    [{}, "object"],
    [[], "Array"],
    [null, "Null"],
    [undefined, "Undefined"],
    [new Date(0), "Date"],
    [/x/, "RegExp"],
    [() => 1, "Function"],
    [new Map(), "Map"],
    [Symbol("s"), "Symbol"],
  ])("names %p as %s", (value, name) => {
    expect(toType(value)).toBe(name);
  });
});

describe("safeJSONStringify", () => {
  it("serializes like JSON.stringify for ordinary values", () => {
    expect(safeJSONStringify({ a: [1, null] })).toBe('{"a":[1,null]}');
    expect(safeJSONStringify("x")).toBe('"x"');
    expect(safeJSONStringify(undefined)).toBeUndefined();
  });

  it("returns an empty string and logs when serialization throws", () => {
    const errorSpy = jest.spyOn(log, "error").mockImplementation(() => {});
    const circular: Record<string, unknown> = {};
    circular.self = circular;
    expect(safeJSONStringify(circular)).toBe("");
    expect(errorSpy).toHaveBeenCalledTimes(1);
    expect(errorSpy.mock.calls[0][0]).toBeInstanceOf(TypeError);
    expect(safeJSONStringify({ big: BigInt(1) })).toBe("");
    expect(errorSpy).toHaveBeenCalledTimes(2);
  });
});

describe("getObjectId", () => {
  it("gives nil values id 0 and does not consume an id for them", () => {
    const first = {};
    const firstId = getObjectId(first);
    expect(getObjectId(undefined)).toBe(0);
    expect(getObjectId(null as unknown as undefined)).toBe(0);
    const second = {};
    expect(getObjectId(second)).toBe(firstId + 1);
  });

  it("returns a stable id per object and different ids for equal-looking objects", () => {
    const a = { x: 1 };
    const b = { x: 1 };
    const idA = getObjectId(a);
    expect(idA).toBeGreaterThan(0);
    expect(getObjectId(a)).toBe(idA);
    expect(getObjectId(b)).not.toBe(idA);
    expect(getObjectId(a)).toBe(idA);
  });

  it("ids increase in the order of first sight", () => {
    const [x, y, z] = [{}, {}, {}];
    const ids = [getObjectId(x), getObjectId(y), getObjectId(z)];
    expect(ids[1]).toBe(ids[0] + 1);
    expect(ids[2]).toBe(ids[1] + 1);
  });

  it("works for functions and arrays as keys", () => {
    const fn = () => 1;
    const arr: number[] = [];
    expect(getObjectId(fn)).not.toBe(getObjectId(arr as unknown as object));
  });
});
