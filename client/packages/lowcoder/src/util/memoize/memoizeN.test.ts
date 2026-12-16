import { memoize } from "lodash";
import { memoizeN, sameValueZero, strictEquality } from "util/memoize/memoizeN";

const countedSum = () => {
  const spy = jest.fn((a: number, b: number) => a + b);
  return spy;
};

describe("comparison helpers", () => {
  it("sameValueZero treats NaN as equal to NaN and otherwise is ===", () => {
    expect(sameValueZero(NaN, NaN)).toBe(true);
    expect(sameValueZero(1, 1)).toBe(true);
    expect(sameValueZero(0, -0)).toBe(true);
    expect(sameValueZero(1, 2)).toBe(false);
    expect(sameValueZero(NaN, undefined)).toBe(false);
    expect(sameValueZero({}, {})).toBe(false);
  });

  it("strictEquality is ===, so NaN is not equal to NaN", () => {
    expect(strictEquality(NaN, NaN)).toBe(false);
    expect(strictEquality("a", "a")).toBe(true);
    expect(strictEquality(1, "1")).toBe(false);
  });
});

describe("memoizeN", () => {
  it("calls the function once per distinct argument list", () => {
    const fn = countedSum();
    const memo = memoizeN(fn, {});
    expect(memo(1, 2)).toBe(3);
    expect(memo(1, 2)).toBe(3);
    expect(memo(2, 1)).toBe(3);
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it("compares every argument, not only the first one (lodash's default key)", () => {
    const fn = countedSum();
    const memo = memoizeN(fn, {});
    memo(1, 2);
    expect(memo(1, 3)).toBe(4);
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it("finds NaN arguments again with the default comparison", () => {
    const fn = jest.fn((a: number) => String(a));
    const memo = memoizeN(fn, {});
    memo(NaN);
    memo(NaN);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("does not match object arguments by content unless a comparator says so", () => {
    const fn = jest.fn((o: { id: number }) => o.id);
    const memo = memoizeN(fn, {});
    memo({ id: 1 });
    memo({ id: 1 });
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it("uses one comparator for every position when a function is given", () => {
    const fn = jest.fn((a: { id: number }, b: { id: number }) => a.id + b.id);
    const memo = memoizeN(fn, { comparators: (x: any, y: any) => x.id === y.id });
    memo({ id: 1 }, { id: 2 });
    expect(memo({ id: 1 }, { id: 2 })).toBe(3);
    expect(fn).toHaveBeenCalledTimes(1);
    memo({ id: 1 }, { id: 3 });
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it("uses a comparator per position when an array is given, sameValueZero where there is none", () => {
    const fn = jest.fn((a: { id: number }, n: number) => a.id + n);
    const memo = memoizeN(fn, { comparators: [(x: any, y: any) => x.id === y.id] as any }); // the code takes an array; the declared type only allows a function
    memo({ id: 1 }, 5);
    memo({ id: 1 }, 5);
    expect(fn).toHaveBeenCalledTimes(1);
    memo({ id: 1 }, 6);
    expect(fn).toHaveBeenCalledTimes(2);
    memo({ id: 2 }, 6);
    expect(fn).toHaveBeenCalledTimes(3);
  });

  it("keeps the 8 most recent distinct calls by default and forgets the oldest one first", () => {
    const fn = jest.fn((a: number) => a);
    const memo = memoizeN(fn, {});
    for (let i = 0; i < 8; i++) memo(i);
    expect(fn).toHaveBeenCalledTimes(8);
    memo(0); // still cached
    expect(fn).toHaveBeenCalledTimes(8);
    memo(8); // the ninth distinct call evicts argument 0
    expect(fn).toHaveBeenCalledTimes(9);
    memo(1); // still cached
    expect(fn).toHaveBeenCalledTimes(9);
    memo(0); // gone
    expect(fn).toHaveBeenCalledTimes(10);
  });

  it("evicts by insertion order, not by use (a hit does not renew an entry)", () => {
    const fn = jest.fn((a: number) => a);
    const memo = memoizeN(fn, { capacity: 2 });
    memo(1);
    memo(2);
    memo(1); // hit, but 1 stays the oldest
    memo(3); // evicts 1
    expect(fn).toHaveBeenCalledTimes(3);
    memo(2); // still cached
    expect(fn).toHaveBeenCalledTimes(3);
    memo(1); // recomputed
    expect(fn).toHaveBeenCalledTimes(4);
  });

  it("honours a capacity of one", () => {
    const fn = jest.fn((a: number) => a);
    const memo = memoizeN(fn, { capacity: 1 });
    memo(1);
    memo(2);
    memo(1);
    expect(fn).toHaveBeenCalledTimes(3);
  });

  it("applies a custom resolver to build the key", () => {
    const fn = jest.fn((a: number, b: number) => a + b);
    const memo = memoizeN(fn, { resolver: (a: number) => [a] }); // the second argument is ignored by the key
    expect(memo(1, 10)).toBe(11);
    expect(memo(1, 99)).toBe(11);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("falls back to the argument list when the resolver is null", () => {
    const fn = countedSum();
    const memo = memoizeN(fn, { resolver: null as any });
    memo(1, 2);
    memo(1, 3);
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it("separate memoized functions do not share a cache", () => {
    const fn = jest.fn((a: number) => a);
    const first = memoizeN(fn, {});
    const second = memoizeN(fn, {});
    first(1);
    second(1);
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it("exposes the cache of lodash's memoize with its keys, has and delete", () => {
    const memo = memoizeN((a: number) => a * 2, {});
    memo(1);
    memo(2);
    const cache = memo.cache as any;
    expect(Array.from(cache.keys())).toEqual([[1], [2]]);
    expect(cache.has([2])).toBe(true);
    expect(cache.has([3])).toBe(false);
    expect(cache.get([2])).toBe(4);
    expect(cache.delete(cache.keys().next().value)).toBe(true);
    expect(cache.has([1])).toBe(false);
  });

  it("puts lodash's own cache class back, so plain `memoize` is not affected", () => {
    const before = memoize.Cache;
    memoizeN((a: number) => a, {});
    expect(memoize.Cache).toBe(before);
    const plain = memoize((a: number) => a);
    expect(plain.cache).toBeInstanceOf(before);
  });
});
