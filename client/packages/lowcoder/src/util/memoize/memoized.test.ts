import { memoized } from "util/memoize/memoized";

// the decorator is applied by hand: `memoized(equals)(prototype, name, descriptor)` returns the replaced descriptor
function memoizedMethod<Args extends any[], R>(
  fn: (this: any, ...args: Args) => R,
  equals?: Array<(a: any, b: any) => boolean>
) {
  class Host {
    calls = 0;
    run(this: Host, ...args: any[]) {
      this.calls++;
      return (fn as any).apply(this, args);
    }
  }
  const descriptor = Object.getOwnPropertyDescriptor(Host.prototype, "run") as PropertyDescriptor;
  const replaced = memoized(equals)(Host.prototype, "run", descriptor);
  Object.defineProperty(Host.prototype, "run", replaced);
  return Host;
}

describe("memoized", () => {
  it("returns the cached value for the same argument (strict equality) without calling again", () => {
    const Host = memoizedMethod((a: number) => a * 2);
    const host = new Host();
    expect(host.run(4)).toBe(8);
    expect(host.run(4)).toBe(8);
    expect(host.calls).toBe(1);
  });

  it("recomputes when an argument changes, and keeps only the last result", () => {
    const Host = memoizedMethod((a: number) => a * 2);
    const host = new Host();
    host.run(1);
    expect(host.run(2)).toBe(4);
    expect(host.calls).toBe(2);
    expect(host.run(1)).toBe(2); // one slot only: the first result is gone
    expect(host.calls).toBe(3);
  });

  it("compares objects by reference by default", () => {
    const Host = memoizedMethod((o: { v: number }) => o.v);
    const host = new Host();
    const arg = { v: 1 };
    host.run(arg);
    host.run(arg);
    expect(host.calls).toBe(1);
    host.run({ v: 1 });
    expect(host.calls).toBe(2);
  });

  it("caches a call without arguments", () => {
    const Host = memoizedMethod(() => ({ made: true }));
    const host = new Host();
    const first = host.run();
    expect(host.run()).toBe(first);
    expect(host.calls).toBe(1);
  });

  it("caches an undefined result too (the call is not repeated)", () => {
    const Host = memoizedMethod(() => undefined);
    const host = new Host();
    host.run();
    host.run();
    expect(host.calls).toBe(1);
  });

  it("uses a custom comparison per argument position, and strict equality for positions without one", () => {
    const Host = memoizedMethod((o: { id: number }, n: number) => o.id + n, [(a, b) => a.id === b.id]);
    const host = new Host();
    expect(host.run({ id: 1 }, 10)).toBe(11);
    expect(host.run({ id: 1 }, 10)).toBe(11); // different object, same id: hit
    expect(host.calls).toBe(1);
    host.run({ id: 1 }, 11); // second position differs under strict equality
    expect(host.calls).toBe(2);
    host.run({ id: 2 }, 11);
    expect(host.calls).toBe(3);
  });

  it("keeps a separate cache per instance", () => {
    const Host = memoizedMethod((a: number) => a + 1);
    const one = new Host();
    const two = new Host();
    one.run(1);
    two.run(1);
    expect(one.calls).toBe(1);
    expect(two.calls).toBe(1);
  });

  it("keeps a separate cache per method name on one instance", () => {
    class Two {
      aCalls = 0;
      bCalls = 0;
      a(x: number) {
        this.aCalls++;
        return x;
      }
      b(x: number) {
        this.bCalls++;
        return -x;
      }
    }
    for (const name of ["a", "b"] as const) {
      const descriptor = Object.getOwnPropertyDescriptor(Two.prototype, name) as PropertyDescriptor;
      Object.defineProperty(Two.prototype, name, memoized()(Two.prototype, name, descriptor));
    }
    const instance = new Two();
    expect(instance.a(1)).toBe(1);
    expect(instance.b(1)).toBe(-1);
    instance.a(1);
    instance.b(1);
    expect([instance.aCalls, instance.bCalls]).toEqual([1, 1]);
  });

  it("calls the original method with the instance as `this`", () => {
    const Host = memoizedMethod(function (this: { tag: string }, a: number) {
      return `${this.tag}:${a}`;
    });
    const host = new Host() as any;
    host.tag = "x";
    expect(host.run(1)).toBe("x:1");
  });

  it("a recursive call made while the value is computed gets undefined instead of looping", () => {
    const Host = memoizedMethod(function (this: any, depth: number) {
      return depth > 0 ? ["outer", this.run(depth)] : "leaf";
    });
    const host = new Host();
    expect(host.run(1)).toEqual(["outer", undefined]);
    expect(host.calls).toBe(1);
  });

  describe("COV-DEF-056: a first call that threw", () => {
    let attempts: number;
    let host: { run: (n: number) => string };
    let firstError: unknown;
    beforeEach(() => {
      attempts = 0;
      const Host = memoizedMethod(() => {
        attempts++;
        if (attempts === 1) {
          throw new Error("first attempt fails");
        }
        return "recovered";
      });
      host = new Host() as any;
      try {
        host.run(1);
      } catch (error) {
        firstError = error;
      }
    });

    // precondition that holds with or without the defect
    it("surfaces the exception of the first call", () => {
      expect(firstError).toEqual(new Error("first attempt fails"));
      expect(attempts).toBe(1);
    });

    // the cache keeps whatever the function threw as "in progress" forever, so after one exception the method
    // answers undefined for every later call instead of running again (plans/coverage-defects.md)
    it.failing("COV-DEF-056 runs again after the first call threw", () => {
      expect(host.run(1)).toBe("recovered");
    });
  });

  describe("COV-DEF-057: a call with more arguments than the cached call", () => {
    let host: { run: (a: number, b?: number) => number };
    let shortResult: number;
    beforeEach(() => {
      const Host = memoizedMethod((a: number, b?: number) => a + (b ?? 0));
      host = new Host() as any;
      shortResult = host.run(1);
    });

    // precondition that holds with or without the defect
    it("answers the first call with its own result", () => {
      expect(shortResult).toBe(1);
    });

    // a hit is decided on the arguments of the cached call only, so extra arguments are ignored (plans/coverage-defects.md)
    it.failing("COV-DEF-057 does not answer a call with more arguments from the cache of a shorter call", () => {
      expect(host.run(1, 5)).toBe(6);
    });
  });
});
