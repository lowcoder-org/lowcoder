import { CodeNode, fromUnevaledValue } from "./codeNode";
import { ValueAndMsg } from "./types/valueAndMsg";
import { FunctionNode } from "./functionNode";
import { fromRecord } from "./recordNode";
import { fromValue } from "./simpleNode";

describe("simple evaluation", () => {
  it("two adjacent expressions", () => {
    const node = fromUnevaledValue("{{1}}{{1}}");
    expect(node.evaluate()).toStrictEqual("11");
  });
});

describe("depends evaluation", () => {
  const exposingNodes = {
    n1: fromValue(1),
    n2: fromValue(2),
    s1: fromValue("a"),
    s2: fromValue("b"),
    o1: fromRecord({ n1: fromValue(1), s1: fromValue("a") }),
    o2: fromRecord({ n2: fromValue(2), s2: fromValue("b") }),
  };

  // evaluation1: add number
  const e1 = fromUnevaledValue("{{n1+n2}}");

  it("eval1: add 1 and 2 should return 3", () => {
    expect(e1.evaluate(exposingNodes)).toStrictEqual(3);
  });

  // evaluation2: add string
  const e2 = fromUnevaledValue("hello {{s1+s2}}");

  it("eval2: add 'a' and 'b' should return 'ab'", () => {
    expect(e2.evaluate(exposingNodes)).toStrictEqual("hello ab");
  });

  // evaluation3: extend object
  const e3 = fromUnevaledValue("{{{...o1, ...o2}}}");

  it("eval3: mix two objects into one object should work well", () => {
    expect(e3.evaluate(exposingNodes)).toStrictEqual({ n1: 1, n2: 2, s1: "a", s2: "b" });
  });

  // evaluation4: eval after eval
  const e4 = fromUnevaledValue("hello {{e1}} and {{e2}}");

  it("eval4: eval with two variables should work well", () => {
    const nodes = { ...exposingNodes, e1, e2 };
    const tmp = e4.evaluate(nodes);
    expect(tmp).toStrictEqual("hello 3 and hello ab");
  });

  // evaluation5: cyclic dependency
  const e5Code = new CodeNode("{{n1+e6}}");
  const e6Code = new CodeNode("{{n1+e5}}");
  const e5 = new FunctionNode(e5Code, (valueAndMsg) => valueAndMsg.value);
  const e6 = new FunctionNode(e6Code, (valueAndMsg) => valueAndMsg.value);

  it("eval5: additional node causing cyclic dependency should not be evaled", () => {
    const nodes = { e6, e5, ...exposingNodes };
    expect(e5Code.evaluate(nodes)).toStrictEqual(
      new ValueAndMsg(
        "11",
        `DependencyError: "${e5Code.unevaledValue}" caused a cyclic dependency.`,
        { segments: [{ value: "{{n1+e6}}", success: false }] }
      )
    );
  });

  // it("eval6: eval error should be returned as errorMessage", () => {
  //   expect(e6Code.evaluate(exposingNodes)).toStrictEqual(
  //     new ValueAndMsg("", "ReferenceError: e5 not exist", {
  //       segments: [{ value: "{{n1+e5}}", success: false }],
  //     })
  //   );
  // });
});

describe("additional evaluation", () => {
  it("additional test", () => {
    const result = new CodeNode("{{input1.x}}").evaluate({
      input1: fromRecord({
        disabled: fromValue(false),
      }),
    });
    expect(result).toStrictEqual(
      new ValueAndMsg(undefined, undefined, {
        segments: [{ value: "{{input1.x}}", success: true }],
      })
    );
  });
});

describe("function evaluation", () => {
  const exposingNodes = {
    n1: fromValue(1),
    n2: fromValue(2),
  };

  it("eval1", async () => {
    const e1 = new CodeNode("var tmp = 10; return tmp+n1+n2;", { codeType: "Function" });
    const ret = await (e1.evaluate(exposingNodes).value as Function)();
    expect(ret).toStrictEqual(13);
  });
});

// #1504: CodeNodeOptions.isAsync reaches the evaluator of a "Function" node.
describe("async function evaluation", () => {
  const exposingNodes = {
    n1: fromValue(1),
  };
  const SCRIPT = "const v = await Promise.resolve(n1); return v + 41";

  async function runNode(isAsync?: boolean) {
    const node = new CodeNode(SCRIPT, { codeType: "Function", isAsync });
    try {
      const value = await (node.evaluate(exposingNodes).value as Function)();
      console.log("input:", { script: SCRIPT, isAsync }, "result:", value);
      return { value, error: undefined as Error | undefined };
    } catch (error) {
      console.log("input:", { script: SCRIPT, isAsync }, "result:", String(error));
      return { value: undefined, error: error as Error };
    }
  }

  it("with isAsync the function resolves the awaited value", async () => {
    const outcome = await runNode(true);
    expect(outcome.error).toBeUndefined();
    expect(outcome.value).toBe(42);
  });

  it("without isAsync calling the function is a SyntaxError", async () => {
    const outcome = await runNode();
    expect(outcome.error?.name).toBe("SyntaxError");
  });
});

describe("CodeNode: comp methods", () => {
  const callSetValue = (options?: { evalWithMethods?: boolean }) => {
    const setValue = jest.fn((v: number) => v * 2);
    const node = new CodeNode("return input1.setValue(5)", { codeType: "Function", ...options });
    const exposing = { input1: fromRecord({ value: fromValue(1) }) };
    const fn = node.evaluate(exposing, { input1: { setValue } }).value as Function;
    return { setValue, call: () => fn() };
  };

  it("hands the comp methods to the code by default", () => {
    const { setValue, call } = callSetValue();
    expect(call()).toBe(10);
    expect(setValue).toHaveBeenCalledWith(5);
  });

  it("withholds them when evalWithMethods is false", () => {
    const { setValue, call } = callSetValue({ evalWithMethods: false });
    expect(call).toThrow(TypeError);
    expect(setValue).not.toHaveBeenCalled();
  });
});

describe("CodeNode: Function type finds its dependencies in the function body", () => {
  it("re-evaluates when a dependency used inside the body is replaced", () => {
    const node = new CodeNode("return n1 * 10", { codeType: "Function" });
    const first = (node.evaluate({ n1: fromValue(1) }).value as Function)();
    const second = (node.evaluate({ n1: fromValue(2) }).value as Function)();
    expect([first, second]).toEqual([10, 20]);
    expect(node.dependNames()).toEqual(["n1"]);
  });
});

describe("CodeNode: children and dependency values", () => {
  it("has no children before the first evaluation and the depended nodes after it", () => {
    const n1 = fromValue(1);
    const node = new CodeNode("{{n1}}");
    expect(node.getChildren()).toEqual([]);
    node.evaluate({ n1 });
    expect(node.getChildren()).toEqual([n1]);
    expect(node.getChildren()[0]).toBe(n1);
  });

  it("reports the evaluated value of every depended node under its path", () => {
    const node = new CodeNode("{{o.a}} {{n1}}");
    node.evaluate({ n1: fromValue(1), o: fromRecord({ a: fromValue("A"), b: fromValue("B") }) });
    expect(node.dependValues()).toEqual({ "o.a": "A", n1: 1 });
  });

  it("is empty before the first evaluation", () => {
    expect(new CodeNode("{{n1}}").dependValues()).toEqual({});
  });

  it("skips depended nodes that do not keep an evaluation cache", () => {
    const external = {
      type: "external",
      evaluate: () => 5,
      hasCycle: () => false,
      dependNames: () => [],
      dependValues: () => ({}),
      filterNodes: () => new Map(),
      fetchInfo: () => ({ isFetching: false, ready: true }),
    };
    const node = new CodeNode("{{ext + n1}}");
    const result = node.evaluate({ ext: external, n1: fromValue(1) });
    expect(result.value).toBe(6);
    expect(node.dependValues()).toEqual({ n1: 1 });
  });
});

describe("CodeNode: cyclic dependency details", () => {
  it("appends the dependency error after an evaluation error of the same node", () => {
    const aCode = new CodeNode("{{ b + missing() }}");
    const bCode = new CodeNode("{{ a }}");
    const a = new FunctionNode(aCode, (v) => v.value);
    const b = new FunctionNode(bCode, (v) => v.value);
    const result = aCode.evaluate({ a, b });
    // first line: the original evaluation error, second line: the dependency error
    expect(result.msg).toBe(
      'TypeError: missing is not a function\nDependencyError: "{{ b + missing() }}" caused a cyclic dependency.'
    );
    expect(result.extra?.segments).toEqual([{ value: "{{ b + missing() }}", success: false }]);
  });

  it("a cyclic Function node (no segment information) still reports the dependency error", () => {
    const aCode = new CodeNode("return b", { codeType: "Function" });
    const bCode = new CodeNode("return a", { codeType: "Function" });
    const a = new FunctionNode(aCode, (v) => v.value);
    const b = new FunctionNode(bCode, (v) => v.value);
    const result = aCode.evaluate({ a, b });
    expect(result.msg).toBe(`DependencyError: "return b" caused a cyclic dependency.`);
    expect(result.extra).toBeUndefined();
    expect(aCode.hasCycle()).toBe(true);
  });
});

describe("CodeNode.fetchInfo", () => {
  const queryNode = (fields: { isFetching?: boolean; latestEndTime?: number; triggerType?: string }) =>
    fromRecord(
      Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, fromValue(v)])) as Record<
        string,
        ReturnType<typeof fromValue>
      >
    );

  it("is idle and ready without query dependencies", () => {
    expect(new CodeNode("{{n1}}").fetchInfo({ n1: fromValue(1) })).toEqual({ isFetching: false, ready: true });
  });

  it("reflects a depended query that is running and has not finished yet", () => {
    const node = new CodeNode("{{ q.data }}");
    expect(node.fetchInfo({ q: queryNode({ isFetching: true, latestEndTime: 0 }) })).toEqual({
      isFetching: true,
      ready: false,
    });
  });

  it("is ready when the depended query finished at least once, and not fetching when it is idle", () => {
    const node = new CodeNode("{{ q.data }}");
    expect(node.fetchInfo({ q: queryNode({ isFetching: false, latestEndTime: 100 }) })).toEqual({
      isFetching: false,
      ready: true,
    });
  });

  it("ignores a depended record that has neither field", () => {
    const node = new CodeNode("{{ o.x }}");
    expect(node.fetchInfo({ o: queryNode({}) })).toEqual({ isFetching: false, ready: true });
  });

  it("only a boolean true counts as fetching", () => {
    const node = new CodeNode("{{ q }}");
    const odd = fromRecord({ isFetching: fromValue("yes"), latestEndTime: fromValue(1) });
    expect(node.fetchInfo({ q: odd }).isFetching).toBe(false);
  });

  it("a query that depends on itself does not wait for itself (queryName)", () => {
    const self = queryNode({ isFetching: true, latestEndTime: 0 });
    const node = new CodeNode("{{ q1.data }}");
    expect(node.fetchInfo({ q1: self }, { queryName: "q1" })).toEqual({ isFetching: false, ready: true });
    // another query name does not match
    const other = new CodeNode("{{ q1.data }}");
    expect(other.fetchInfo({ q1: self }, { queryName: "q2" })).toEqual({ isFetching: true, ready: false });
  });

  describe("ignoreManualDepReadyStatus", () => {
    const manual = () => queryNode({ isFetching: true, latestEndTime: 0, triggerType: "manual" });
    const automatic = () => queryNode({ isFetching: true, latestEndTime: 0, triggerType: "automatic" });

    it("skips manually triggered queries when asked to", () => {
      expect(new CodeNode("{{q}}").fetchInfo({ q: manual() }, { ignoreManualDepReadyStatus: true })).toEqual({
        isFetching: false,
        ready: true,
      });
    });

    it("still counts them when not asked to", () => {
      expect(new CodeNode("{{q}}").fetchInfo({ q: manual() }, { ignoreManualDepReadyStatus: false })).toEqual({
        isFetching: true,
        ready: false,
      });
    });

    it("still counts queries triggered otherwise", () => {
      expect(new CodeNode("{{q}}").fetchInfo({ q: automatic() }, { ignoreManualDepReadyStatus: true })).toEqual({
        isFetching: true,
        ready: false,
      });
    });
  });

  it("follows dependencies of dependencies", () => {
    const query = queryNode({ isFetching: true, latestEndTime: 0 });
    const middle = new FunctionNode(new CodeNode("{{ q }}"), (v) => v.value);
    const top = new CodeNode("{{ middle }}");
    expect(top.fetchInfo({ q: query, middle })).toEqual({ isFetching: true, ready: false });
  });

  it("answers idle and ready, without recursing, when a dependency asks the same node again", () => {
    const code = new CodeNode("{{x}}");
    const askedBack = jest.fn();
    const exposing: Record<string, any> = {};
    exposing.x = {
      type: "external",
      evaluate: () => 1,
      hasCycle: () => false,
      dependNames: () => [],
      dependValues: () => ({}),
      filterNodes: () => new Map(),
      // a dependency whose fetch status is derived from the node that depends on it
      fetchInfo: () => {
        askedBack();
        return { ...code.fetchInfo(exposing), isFetching: true };
      },
    };
    const result = code.fetchInfo(exposing);
    expect(askedBack).toHaveBeenCalledTimes(1);
    // the inner question got the idle answer, the dependency then reported fetching
    expect(result).toEqual({ isFetching: true, ready: true });
  });

  it("a cyclic pair of nodes is idle and ready", () => {
    const aCode = new CodeNode("{{ b }}");
    const bCode = new CodeNode("{{ a }}");
    const a = new FunctionNode(aCode, (v) => v.value);
    const b = new FunctionNode(bCode, (v) => v.value);
    expect(aCode.fetchInfo({ a, b })).toEqual({ isFetching: false, ready: true });
  });
});

describe("fromUnevaledValue", () => {
  it("evaluates to the plain value, without the message wrapper", () => {
    expect(fromUnevaledValue("{{ n }}").evaluate({ n: fromValue(4) })).toBe(4);
  });

  it("a failing code evaluates to the empty fallback", () => {
    expect(fromUnevaledValue("{{ (function(){ throw new Error('x') })() }}").evaluate()).toBe("");
  });
});
