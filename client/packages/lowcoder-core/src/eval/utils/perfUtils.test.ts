import { evalPerfUtil } from "./perfUtils";

describe("evalPerfUtil", () => {
  let infoSpy: jest.SpyInstance;
  // the profiler is a process-wide singleton: keep its state and put it back after each test
  let savedRecord: typeof evalPerfUtil.record;
  let savedStack: typeof evalPerfUtil.stack;
  beforeEach(() => {
    savedRecord = evalPerfUtil.record;
    savedStack = evalPerfUtil.stack;
    infoSpy = jest.spyOn(console, "info").mockImplementation(() => {});
    evalPerfUtil.clear();
    evalPerfUtil.stack = [];
  });
  afterEach(() => {
    evalPerfUtil.record = savedRecord;
    evalPerfUtil.stack = savedStack;
    jest.restoreAllMocks();
  });

  it("is published on globalThis for console debugging", () => {
    expect((globalThis as any).evalPerfUtil).toBe(evalPerfUtil);
  });

  describe("perf (profiling switched off)", () => {
    it("runs the function and returns its result", () => {
      const fn = jest.fn(() => "result");
      expect(evalPerfUtil.perf({}, "name", fn)).toBe("result");
      expect(fn).toHaveBeenCalledTimes(1);
    });

    it("hands the function a log callback that records nothing", () => {
      evalPerfUtil.perf({}, "name", (log) => {
        expect(() => log("key", "value")).not.toThrow();
      });
      expect(evalPerfUtil.record.childrenPerfInfo).toEqual([]);
      expect(evalPerfUtil.record.info).toEqual({});
    });

    it("propagates what the function throws and leaves no state behind", () => {
      expect(() =>
        evalPerfUtil.perf({}, "name", () => {
          throw new Error("inner");
        })
      ).toThrow("inner");
      expect(evalPerfUtil.stack).toEqual([]);
    });

    it("supports nesting by simply running both functions", () => {
      const result = evalPerfUtil.perf({}, "outer", () => evalPerfUtil.perf({}, "inner", () => 21) * 2);
      expect(result).toBe(42);
    });
  });

  describe("log", () => {
    it("stores the value on the info object under the key", () => {
      const info: Record<string, any> = {};
      evalPerfUtil.log(info, "k", { v: 1 });
      evalPerfUtil.log(info, "k2", 2);
      expect(info).toEqual({ k: { v: 1 }, k2: 2 });
    });

    it("a later log under the same key replaces the earlier one", () => {
      const info: Record<string, any> = {};
      evalPerfUtil.log(info, "k", 1);
      evalPerfUtil.log(info, "k", 2);
      expect(info).toEqual({ k: 2 });
    });
  });

  describe("clear", () => {
    it("resets the record to an empty root", () => {
      evalPerfUtil.record.childrenPerfInfo.push({
        obj: {},
        name: "x",
        childrenPerfInfo: [],
        costMs: 5,
        depth: 1,
        info: {},
      });
      evalPerfUtil.record.costMs = 5;
      evalPerfUtil.clear();
      expect(evalPerfUtil.record).toMatchObject({
        name: "@root",
        childrenPerfInfo: [],
        costMs: 0,
        depth: 0,
        info: {},
      });
      expect(evalPerfUtil.record.obj).toBe(evalPerfUtil.root);
    });
  });

  describe("print", () => {
    const child = (name: string, costMs: number, info: Record<string, any> = {}) => ({
      obj: { owner: name },
      name,
      childrenPerfInfo: [],
      costMs,
      depth: 1,
      info,
    });

    it("prints the root summary with cost, stack, name, info, size", () => {
      evalPerfUtil.record.costMs = 1.23456;
      evalPerfUtil.record.info = { note: "n" };
      evalPerfUtil.print([]);
      expect(infoSpy).toHaveBeenCalledTimes(1);
      const [head, info, objLabel, obj, tail] = infoSpy.mock.calls[0];
      expect(head).toBe("~~ PerfInfo. costMs: 1.235, stack: , [name]@root, [info]");
      expect(info).toEqual({ note: "n" });
      expect(objLabel).toBe(", obj: ");
      expect(obj).toBe(evalPerfUtil.root);
      expect(tail).toBe(", depth: 0, size: 0");
    });

    it("prints every child at or above the threshold, with its index", () => {
      evalPerfUtil.record.childrenPerfInfo.push(child("fast", 0.5), child("slow", 12.3456, { why: "w" }));
      evalPerfUtil.print([], 1);
      // root + the slow child only
      expect(infoSpy).toHaveBeenCalledTimes(2);
      const [label, info, objLabel, obj] = infoSpy.mock.calls[1];
      expect(label).toBe("  costMs: 12.346 [1]slow [info]");
      expect(info).toEqual({ why: "w" });
      expect(objLabel).toBe(". obj: ");
      expect(obj).toEqual({ owner: "slow" });
    });

    it("a threshold equal to the child's cost still prints it", () => {
      evalPerfUtil.record.childrenPerfInfo.push(child("edge", 2));
      evalPerfUtil.print([], 2);
      expect(infoSpy).toHaveBeenCalledTimes(2);
    });

    it("by default prints children whatever they cost", () => {
      evalPerfUtil.record.childrenPerfInfo.push(child("zero", 0), child("some", 3));
      evalPerfUtil.print([]);
      expect(infoSpy).toHaveBeenCalledTimes(3);
    });

    it("follows the stack down to a nested record", () => {
      const nested = child("nested", 4);
      const parent = { ...child("parent", 9), childrenPerfInfo: [nested] };
      evalPerfUtil.record.childrenPerfInfo.push(parent);
      evalPerfUtil.print([0]);
      expect(infoSpy.mock.calls[0][0]).toBe("~~ PerfInfo. costMs: 9.000, stack: 0, [name]parent, [info]");
      expect(infoSpy.mock.calls[0][4]).toBe(", depth: 1, size: 1");
      expect(infoSpy.mock.calls[1][0]).toBe("  costMs: 4.000 [0]nested [info]");
    });
  });
});
