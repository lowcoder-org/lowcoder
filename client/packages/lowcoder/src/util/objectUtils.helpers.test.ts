import log from "loglevel";
import { CACHE_PREFIX } from "util/cacheUtils";
import {
  containAllFields,
  depthEqual,
  getObjectId,
  getParentNodeKeysByKey,
  getTreeNodeByKey,
  lastValueIfEqual,
  limitExecutor,
  safeJSONStringify,
  setFields,
  setFieldsNoTypeCheck,
  shallowEqual,
  toType,
} from "util/objectUtils";

type TreeNode = { key: string; children: TreeNode[] };
const node = (key: string, ...children: TreeNode[]): TreeNode => ({ key, children });
const TREE = [node("a", node("a1", node("a1x"), node("a1y")), node("a2")), node("b", node("b1"))];

describe("lastValueIfEqual", () => {
  const sameId = (a: { id: number }, b: { id: number }) => a.id === b.id;

  it("stores the first result and returns it", () => {
    const target: Record<string, any> = {};
    const first = { id: 1 };
    expect(lastValueIfEqual(target, "k", first, sameId)).toBe(first);
    expect(target["__lvif__k"]).toBe(first);
  });

  it("returns the cached object while the new result is equal, keeping the reference", () => {
    const target: Record<string, any> = {};
    const first = { id: 1 };
    lastValueIfEqual(target, "k", first, sameId);
    expect(lastValueIfEqual(target, "k", { id: 1 }, sameId)).toBe(first);
  });

  it("replaces the cache when the result differs", () => {
    const target: Record<string, any> = {};
    lastValueIfEqual(target, "k", { id: 1 }, sameId);
    const second = { id: 2 };
    expect(lastValueIfEqual(target, "k", second, sameId)).toBe(second);
    expect(target["__lvif__k"]).toBe(second);
  });

  it("keeps separate caches per key", () => {
    const target: Record<string, any> = {};
    const a = { id: 1 };
    const b = { id: 1 };
    lastValueIfEqual(target, "a", a, sameId);
    expect(lastValueIfEqual(target, "b", b, sameId)).toBe(b);
  });

  it("does not call the comparison when nothing is cached", () => {
    const isEqual = jest.fn(() => true);
    lastValueIfEqual({}, "k", { id: 1 }, isEqual);
    expect(isEqual).not.toHaveBeenCalled();
  });
});

describe("limitExecutor", () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it("debounce: runs once after the delay, after the last call", () => {
    const target = {};
    const run = jest.fn();
    limitExecutor(target, "d", "debounce", 100)(run);
    jest.advanceTimersByTime(60);
    limitExecutor(target, "d", "debounce", 100)(run);
    jest.advanceTimersByTime(60);
    expect(run).not.toHaveBeenCalled();
    jest.advanceTimersByTime(40);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("throttle: runs on the leading edge only, not on the trailing one", () => {
    const target = {};
    const run = jest.fn();
    limitExecutor(target, "t", "throttle", 100)(run);
    limitExecutor(target, "t", "throttle", 100)(run);
    expect(run).toHaveBeenCalledTimes(1);
    jest.advanceTimersByTime(500);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("returns the same limiter while mode and delay stay, a new one when either changes", () => {
    const target = {};
    const first = limitExecutor(target, "k", "debounce", 100);
    expect(limitExecutor(target, "k", "debounce", 100)).toBe(first);
    expect(limitExecutor(target, "k", "debounce", 200)).not.toBe(first);
    const second = limitExecutor(target, "k", "debounce", 200);
    expect(limitExecutor(target, "k", "throttle", 200)).not.toBe(second);
  });

  it("limiters under different keys of the same target are independent", () => {
    const target = {};
    const runA = jest.fn();
    const runB = jest.fn();
    limitExecutor(target, "a", "throttle", 100)(runA);
    limitExecutor(target, "b", "throttle", 100)(runB);
    expect(runA).toHaveBeenCalledTimes(1);
    expect(runB).toHaveBeenCalledTimes(1);
  });
});

describe("shallowEqual", () => {
  it("is true for the same object and for equal key/value pairs", () => {
    const obj = { a: 1 };
    expect(shallowEqual(obj, obj)).toBe(true);
    expect(shallowEqual({ a: 1, b: "x" }, { b: "x", a: 1 })).toBe(true);
    expect(shallowEqual({}, {})).toBe(true);
  });

  it("is false for a different number of keys", () => {
    expect(shallowEqual({ a: 1 }, { a: 1, b: 2 })).toBe(false);
    expect(shallowEqual({ a: 1, b: 2 }, { a: 1 })).toBe(false);
  });

  it("is false for a different value or a different key with the same count", () => {
    expect(shallowEqual({ a: 1 }, { a: 2 })).toBe(false);
    expect(shallowEqual({ a: 1 }, { b: 1 })).toBe(false);
  });

  it("compares values by reference, not deeply", () => {
    expect(shallowEqual({ a: [1] }, { a: [1] })).toBe(false);
    const shared = [1];
    expect(shallowEqual({ a: shared }, { a: shared })).toBe(true);
  });

  it("does not take an inherited property for an own one", () => {
    expect(shallowEqual({ toString: undefined }, { x: undefined })).toBe(false);
    expect(shallowEqual({ a: undefined }, { b: undefined })).toBe(false);
  });
});

describe("containAllFields", () => {
  it("is true when no fields are required", () => {
    expect(containAllFields({ a: 1 })).toBe(true);
    expect(containAllFields({ a: 1 }, {})).toBe(true);
  });

  it("is true when every field matches by reference or value, ignoring extra keys", () => {
    expect(containAllFields({ a: 1, b: 2, c: 3 }, { a: 1, c: 3 })).toBe(true);
  });

  it("is false when a field differs or is missing", () => {
    expect(containAllFields({ a: 1 }, { a: 2 })).toBe(false);
    expect(containAllFields({ a: 1 }, { a: 1, b: 2 })).toBe(false);
  });

  it("requires an own undefined field to match undefined only", () => {
    expect(containAllFields({}, { a: undefined })).toBe(true); // missing equals undefined here
    expect(containAllFields({ a: null }, { a: undefined })).toBe(false);
  });

  it("compares objects by reference", () => {
    expect(containAllFields({ a: { x: 1 } }, { a: { x: 1 } })).toBe(false);
  });
});

describe("depthEqual", () => {
  it("depth 0 is never equal, not even for the same value", () => {
    expect(depthEqual(1, 1, 0)).toBe(false);
    const obj = {};
    expect(depthEqual(obj, obj, 0)).toBe(false);
  });

  it("is true for identical references and equal primitives", () => {
    const obj = { a: 1 };
    expect(depthEqual(obj, obj)).toBe(true);
    expect(depthEqual(1, 1)).toBe(true);
    expect(depthEqual("x", "x")).toBe(true);
    expect(depthEqual(null, null)).toBe(true);
  });

  it("is false for different primitives and for a primitive against an object", () => {
    expect(depthEqual(1, 2)).toBe(false);
    expect(depthEqual(1, {})).toBe(false);
    expect(depthEqual({}, "x")).toBe(false);
    expect(depthEqual(null, {})).toBe(false);
  });

  it("compares nested structures without a limit by default", () => {
    expect(depthEqual({ a: [1, { b: 2 }] }, { a: [1, { b: 2 }] })).toBe(true);
    expect(depthEqual({ a: [1, { b: 2 }] }, { a: [1, { b: 3 }] })).toBe(false);
  });

  it("is false when the sizes differ", () => {
    expect(depthEqual({ a: 1 }, { a: 1, b: 2 })).toBe(false);
    expect(depthEqual([1, 2], [1])).toBe(false);
  });

  it("is false when a key is missing in the second object, even if the sizes match", () => {
    expect(depthEqual({ a: 1 }, { b: 1 })).toBe(false);
  });

  it("is false when the second object lacks the key and the first one's value is not undefined", () => {
    expect(depthEqual({ a: 1 }, { b: undefined })).toBe(false);
  });

  it("depth 2 looks one level into the children and compares those by reference", () => {
    const inner = { z: 1 };
    expect(depthEqual({ a: inner }, { a: inner }, 2)).toBe(true);
    expect(depthEqual({ a: { z: 1 } }, { a: { z: 1 } }, 2)).toBe(false); // children differ by reference
    expect(depthEqual({ a: 1, b: "x" }, { a: 1, b: "x" }, 2)).toBe(true);
    expect(depthEqual({ a: 1 }, { a: 2 }, 2)).toBe(false);
  });

  it("depth 3 looks two levels in", () => {
    expect(depthEqual({ a: { z: 1 } }, { a: { z: 1 } }, 3)).toBe(true);
    expect(depthEqual({ a: { z: { y: 1 } } }, { a: { z: { y: 1 } } }, 3)).toBe(false);
  });

  it("depth 1 on different non-empty objects is false", () => {
    expect(depthEqual({ a: 1 }, { a: 1 }, 1)).toBe(false);
  });

  // COV-DEF-054: depth 1 is documented as `o1 === o2` (objectUtils.ts:89), but two different empty objects or arrays are
  // reported equal because `_.every` of an empty collection is true (plans/coverage-defects.md)
  it.failing("COV-DEF-054 depth 1 treats two different empty objects as not equal, like ===", () => {
    expect(depthEqual({}, {}, 1)).toBe(false);
  });

  // COV-DEF-055: depth Infinity is documented as `_.isEqual` (objectUtils.ts:89), but objects without enumerable own
  // properties are all "equal": two different dates are reported equal (plans/coverage-defects.md)
  it.failing("COV-DEF-055 two different dates are not equal", () => {
    expect(depthEqual(new Date(1), new Date(2))).toBe(false);
  });

  // COV-DEF-055, additional symptom: a key that is missing is read as undefined (`o2[key]`), so {a: undefined} equals {b: undefined}
  it.failing("COV-DEF-055 objects with different keys are not equal when the values are undefined", () => {
    expect(depthEqual({ a: undefined }, { b: undefined })).toBe(false);
  });
});

describe("setFieldsNoTypeCheck cache handling", () => {
  class Holder {
    value = 1;
    constructor() {
      (this as any)[`${CACHE_PREFIX}derived`] = "stale";
      (this as any)[`${CACHE_PREFIX}other`] = "stale-other";
    }
  }

  it("drops every cached derived value by default", () => {
    const next = setFieldsNoTypeCheck(new Holder(), { value: 2 }) as Holder;
    expect(next.value).toBe(2);
    expect(Object.keys(next)).toEqual(["value"]);
  });

  it("keeps the cache entries named in keepCacheKeys and drops the others", () => {
    const next = setFieldsNoTypeCheck(new Holder(), { value: 2 }, { keepCacheKeys: ["derived"] }) as any;
    expect(next[`${CACHE_PREFIX}derived`]).toBe("stale");
    expect(next).not.toHaveProperty(`${CACHE_PREFIX}other`);
  });

  it("an empty keep list drops everything", () => {
    const next = setFieldsNoTypeCheck(new Holder(), {}, { keepCacheKeys: [] });
    expect(Object.keys(next as object)).toEqual(["value"]);
  });

  it("returns a new instance of the same class and leaves the original untouched", () => {
    const original = new Holder();
    const next = setFields(original, { value: 5 });
    expect(next).not.toBe(original);
    expect(next).toBeInstanceOf(Holder);
    expect(original.value).toBe(1);
    expect((original as any)[`${CACHE_PREFIX}derived`]).toBe("stale");
  });

  it("lets the supplied fields overwrite a cache entry", () => {
    const next = setFieldsNoTypeCheck(new Holder(), { [`${CACHE_PREFIX}derived`]: "fresh" }) as any;
    expect(next[`${CACHE_PREFIX}derived`]).toBe("fresh");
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
  ])("%p -> %p", (value, expected) => {
    expect(toType(value)).toBe(expected);
  });
});

describe("safeJSONStringify", () => {
  it("serializes like JSON.stringify", () => {
    expect(safeJSONStringify({ a: [1, "b"] })).toBe('{"a":[1,"b"]}');
    expect(safeJSONStringify(undefined)).toBeUndefined();
  });

  it("returns an empty string and logs the error for circular data", () => {
    const errorSpy = jest.spyOn(log, "error").mockImplementation(() => undefined);
    const circular: Record<string, unknown> = {};
    circular.self = circular;
    expect(safeJSONStringify(circular)).toBe("");
    expect(errorSpy).toHaveBeenCalledTimes(1);
    expect(errorSpy.mock.calls[0][0]).toBeInstanceOf(TypeError);
  });

  it("returns an empty string for a bigint", () => {
    jest.spyOn(log, "error").mockImplementation(() => undefined);
    expect(safeJSONStringify({ n: BigInt(1) })).toBe("");
  });
});

describe("getTreeNodeByKey", () => {
  it("finds a root, a nested node and a leaf", () => {
    expect(getTreeNodeByKey(TREE, "b")).toBe(TREE[1]);
    expect(getTreeNodeByKey(TREE, "a2")).toBe(TREE[0].children[1]);
    expect(getTreeNodeByKey(TREE, "a1y")).toBe(TREE[0].children[0].children[1]);
  });

  it("searches later roots after an earlier root had no match", () => {
    expect(getTreeNodeByKey(TREE, "b1")).toBe(TREE[1].children[0]);
  });

  it("returns null for an unknown key or an empty tree", () => {
    expect(getTreeNodeByKey(TREE, "zzz")).toBeNull();
    expect(getTreeNodeByKey([], "a")).toBeNull();
  });
});

describe("getParentNodeKeysByKey", () => {
  it("lists the ancestors of a deep node, nearest first, without the node itself", () => {
    expect(getParentNodeKeysByKey(TREE, "a1y")).toEqual(["a1", "a"]);
    expect(getParentNodeKeysByKey(TREE, "a2")).toEqual(["a"]);
  });

  it("is empty for a root node", () => {
    expect(getParentNodeKeysByKey(TREE, "b")).toEqual([]);
  });

  it("is empty for an unknown key, and does not leak ancestors of failed branches", () => {
    expect(getParentNodeKeysByKey(TREE, "zzz")).toEqual([]);
    expect(getParentNodeKeysByKey(TREE, "b1")).toEqual(["b"]);
  });
});

describe("getObjectId", () => {
  it("is 0 for null and undefined", () => {
    expect(getObjectId(undefined)).toBe(0);
    expect(getObjectId(null as unknown as undefined)).toBe(0);
  });

  it("gives an object the same positive id every time and distinct objects distinct ids", () => {
    const a = {};
    const b = {};
    const idA = getObjectId(a);
    const idB = getObjectId(b);
    expect(idA).toBeGreaterThan(0);
    expect(getObjectId(a)).toBe(idA);
    expect(idB).not.toBe(idA);
    expect(getObjectId({})).not.toBe(idA);
  });

  it("numbers objects in the order they are first seen", () => {
    const first = getObjectId({});
    const second = getObjectId({});
    expect(second).toBe(first + 1);
  });
});
