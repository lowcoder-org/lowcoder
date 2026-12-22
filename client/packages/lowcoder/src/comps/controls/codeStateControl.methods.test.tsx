import { MultiCompBuilder } from "comps/generators";
import { evalAndReduce } from "comps/utils";
import { changeChildAction, CompAction, fromValue, isNodeInvalidatedByReduce, updateNodesV2Action, wrapChildAction } from "lowcoder-core";
import { wrapWithPromiseHandling } from "util/promiseUtils";
import {
  arrayNumberExposingStateControl,
  arrayObjectExposingStateControl,
  arrayStringExposingStateControl,
  booleanExposingStateControl,
  jsonExposingStateControl,
  jsonObjectExposingStateControl,
  jsonValueExposingStateControl,
  numberExposingStateControl,
  stringExposingStateControl,
  withLinkedDefaultValue,
} from "./codeStateControl";

type StateComp = any;

// Builds the control with a dispatch loop that reduces every action (promise handling included) and evaluates the result,
// the way the comp container does.
function host(Control: new (params: any) => StateComp, value: unknown, exposingNodes?: any) {
  const ref: { comp: StateComp } = { comp: undefined };
  const dispatch = wrapWithPromiseHandling((action: CompAction) => {
    ref.comp = evalAndReduce(ref.comp.reduce(action), exposingNodes);
  });
  ref.comp = evalAndReduce(new Control(value === undefined ? { dispatch } : { value, dispatch }), exposingNodes);
  const method = (name: string) => {
    const found = ref.comp.getMethodConfigInfo().find((m: any) => m.method.name === name);
    if (!found) throw new Error(`method ${name} is not exposed`);
    return (...args: unknown[]) => found.execute(ref.comp, args);
  };
  return { ref, method, value: () => ref.comp.getView().value };
}

describe("exposed state methods: names", () => {
  it.each([
    ["string", stringExposingStateControl("title", "x")],
    ["boolean", booleanExposingStateControl("title")],
    ["number", numberExposingStateControl("title", 1)],
    ["arrayString", arrayStringExposingStateControl("title", ["a"])],
    ["arrayNumber", arrayNumberExposingStateControl("title", [1])],
    ["arrayObject", arrayObjectExposingStateControl("title")],
    ["JSON", jsonObjectExposingStateControl("title", { a: 1 })],
    ["JSONValue", jsonValueExposingStateControl("title", 1)],
  ])("%s control exposes set/clear/reset with the capitalised parameter name", (_type, Control) => {
    const { ref } = host(Control as any, undefined);
    const names = ref.comp.getMethodConfigInfo().map((m: any) => m.method.name);
    expect(names).toEqual(["setTitle", "clearTitle", "resetTitle"]);
  });

  it("the set method declares the parameter it converts", () => {
    const { ref } = host(numberExposingStateControl("count", 1) as any, undefined);
    const set = ref.comp.getMethodConfigInfo().find((m: any) => m.method.name === "setCount");
    expect(set.method.params).toEqual([{ name: "count", type: "number" }]);
  });
});

describe("exposed state methods: behaviour", () => {
  it("string: set converts to string, clear empties, reset returns to the default", async () => {
    const h = host(stringExposingStateControl("t", "init") as any, undefined);
    expect(h.value()).toBe("init");
    await h.method("setT")(42);
    expect(h.value()).toBe("42");
    await h.method("clearT")();
    expect(h.value()).toBe("");
    await h.method("setT")("again");
    await h.method("resetT")();
    expect(h.value()).toBe("init");
  });

  it("boolean: set converts truthy text, clear gives false", async () => {
    const h = host(booleanExposingStateControl("b") as any, undefined);
    await h.method("setB")(true);
    expect(h.value()).toBe(true);
    await h.method("clearB")();
    expect(h.value()).toBe(false);
    await h.method("setB")("false");
    expect(h.value()).toBe(false);
    await h.method("setB")("true");
    expect(h.value()).toBe(true);
  });

  it("number: set converts numeric text, clear gives 0, reset returns to the default", async () => {
    const h = host(numberExposingStateControl("n", 5) as any, undefined);
    expect(h.value()).toBe(5);
    await h.method("setN")("12");
    expect(h.value()).toBe(12);
    await h.method("clearN")();
    expect(h.value()).toBe(0);
    await h.method("resetN")();
    expect(h.value()).toBe(5);
  });

  it("number without a default: the default expression is empty", () => {
    const h = host(numberExposingStateControl("n") as any, undefined);
    expect(h.value()).toBe(0);
  });

  it("arrayString: set keeps strings, clear gives an empty array, reset returns to the default", async () => {
    const h = host(arrayStringExposingStateControl("a", ["x", "y"]) as any, undefined);
    expect(h.value()).toEqual(["x", "y"]);
    await h.method("setA")(["p", "q"]);
    expect(h.value()).toEqual(["p", "q"]);
    await h.method("clearA")();
    expect(h.value()).toEqual([]);
    await h.method("resetA")();
    expect(h.value()).toEqual(["x", "y"]);
  });

  it("arrayString without a default starts empty", () => {
    expect(host(arrayStringExposingStateControl("a") as any, undefined).value()).toEqual([]);
  });

  it("arrayNumber: set converts numbers, clear gives an empty array", async () => {
    const h = host(arrayNumberExposingStateControl("a", [1, 2]) as any, undefined);
    expect(h.value()).toEqual([1, 2]);
    await h.method("setA")(["3", "4"]);
    expect(h.value()).toEqual([3, 4]);
    await h.method("clearA")();
    expect(h.value()).toEqual([]);
    await h.method("resetA")();
    expect(h.value()).toEqual([1, 2]);
  });

  it("arrayNumber without a default starts empty", () => {
    expect(host(arrayNumberExposingStateControl("a") as any, undefined).value()).toEqual([]);
  });

  it("arrayObject: set keeps objects, clear gives an empty array", async () => {
    const h = host(arrayObjectExposingStateControl("rows", [{ id: 1 }]) as any, undefined);
    await h.method("setRows")([{ id: 2 }, { id: 3 }]);
    expect(h.value()).toEqual([{ id: 2 }, { id: 3 }]);
    await h.method("clearRows")();
    expect(h.value()).toEqual([]);
  });

  it("JSON: set keeps an object, clear gives an empty object, reset returns to the default", async () => {
    const h = host(jsonObjectExposingStateControl("o", { a: 1 }) as any, undefined);
    expect(h.value()).toEqual({ a: 1 });
    await h.method("setO")({ b: 2 });
    expect(h.value()).toEqual({ b: 2 });
    await h.method("clearO")();
    expect(h.value()).toEqual({});
    await h.method("resetO")();
    expect(h.value()).toEqual({ a: 1 });
  });

  it("JSONValue: set keeps any value, clear gives an empty string", async () => {
    const h = host(jsonValueExposingStateControl("v", 7) as any, undefined);
    expect(h.value()).toBe(7);
    await h.method("setV")([1, "a"]);
    expect(h.value()).toEqual([1, "a"]);
    await h.method("clearV")();
    expect(h.value()).toBe("");
    await h.method("resetV")();
    expect(h.value()).toBe(7);
  });

  it("custom transformer: set and clear go through the transformer instead of the type conversion", async () => {
    const upper = (value: unknown) => String(value ?? "").toUpperCase() || "EMPTY";
    const h = host(jsonExposingStateControl("t", upper, "DEF") as any, undefined);
    await h.method("setT")("abc");
    expect(h.value()).toBe("ABC");
    await h.method("clearT")();
    expect(h.value()).toBe("EMPTY");
  });

  it("a set method resolves once the change was reduced", async () => {
    const h = host(stringExposingStateControl("t", "init") as any, undefined);
    await expect(h.method("setT")("x")).resolves.toBeUndefined();
  });
});

describe("tmp state reduce", () => {
  it("the state follows the default expression when its evaluation changes, and keeps a user value otherwise", () => {
    const Control = stringExposingStateControl("t") as any;
    const s1 = fromValue("one");
    const s1b = fromValue("two");
    const h = host(Control, "x-{{s}}", { s: s1 });
    expect(h.value()).toBe("x-one");
    h.ref.comp = evalAndReduce(h.ref.comp.reduce(h.ref.comp.changeChildAction("value", "typed")), { s: s1 });
    expect(h.value()).toBe("typed");
    h.ref.comp = evalAndReduce(h.ref.comp, { s: s1 });
    expect(h.value()).toBe("typed");
    h.ref.comp = evalAndReduce(h.ref.comp, { s: s1b });
    expect(h.value()).toBe("x-two");
  });

  it("only the default is persisted, and a plain string from older data is read as the default", () => {
    const Control = stringExposingStateControl("t", "d") as any;
    const comp = new Control({ value: "stored" });
    expect(comp.toJsonValue()).toBe("stored");
    expect(evalAndReduce(comp).getView().value).toBe("stored");
    // data in the object form is taken as it is: the state is not persisted, the missing default falls back to its default
    const objectForm = evalAndReduce(new Control({ value: { value: "ignored" } }));
    expect(objectForm.toJsonValue()).toBe("d");
  });

  it("reset dispatches the evaluated default as the new value", async () => {
    const h = host(stringExposingStateControl("t") as any, "{{1+1}}");
    await h.method("setT")("custom");
    expect(h.value()).toBe("custom");
    await h.method("resetT")();
    expect(h.value()).toBe("2");
  });
});

describe("withLinkedDefaultValue", () => {
  // the shape of the rating comp: a default and a value child, both state controls
  function build(transform?: (defaultValue: any, comp: any) => any) {
    const Base = new MultiCompBuilder(
      {
        defaultValue: numberExposingStateControl("defaultValue"),
        value: numberExposingStateControl("value"),
      },
      (props) => props.value
    )
      .setPropertyViewFn(() => <></>)
      .build();
    return withLinkedDefaultValue(Base, "defaultValue", "value", transform) as any;
  }
  const valueOf = (comp: any) => comp.children.value.getView().value;
  const setValue = (comp: any, v: number) =>
    evalAndReduce(comp.reduce(wrapChildAction("value", changeChildAction("value", v, false))));
  const setDefaultAction = (code: string) =>
    wrapChildAction("defaultValue", changeChildAction("defaultValue", code, true));
  const setDefault = (comp: any, code: string) => evalAndReduce(comp.reduce(setDefaultAction(code)));
  const create = (Linked: any, defaultCode: string) =>
    evalAndReduce(new Linked({ defaultValue: { defaultValue: defaultCode, value: 0 }, value: "" }));

  it("construction alone leaves the value child at its own state; the link acts when the default changes", () => {
    const comp = create(build(), "3");
    expect(valueOf(comp)).toBe(0);
    expect(valueOf(setDefault(comp, "5"))).toBe(5);
  });

  it("an explicitly set value stays while the default does not change", () => {
    let comp = create(build(), "3");
    comp = setValue(comp, 9);
    expect(valueOf(comp)).toBe(9);
    comp = evalAndReduce(comp);
    expect(valueOf(comp)).toBe(9);
  });

  it("a new default replaces the value", () => {
    let comp = create(build(), "3");
    comp = setValue(comp, 9);
    comp = setDefault(comp, "4");
    expect(valueOf(comp)).toBe(4);
  });

  it("the transform maps the default before it is applied", () => {
    const transform = jest.fn((d: number) => d * 10);
    let comp = create(build(transform), "3");
    comp = setDefault(comp, "4");
    expect(valueOf(comp)).toBe(40);
    expect(transform).toHaveBeenCalledWith(4, expect.anything());
  });

  it("a new default equal to the current value leaves the value child alone", () => {
    let comp = create(build(), "3");
    comp = setValue(comp, 4);
    const before = comp.children.value;
    comp = setDefault(comp, "4");
    expect(valueOf(comp)).toBe(4);
    expect(comp.children.value).toBe(before);
  });

  // the default expression changed but the evaluation was computed before it was applied: it carries the old value state
  function staleScenario() {
    let comp = create(build(), "3");
    comp = setValue(comp, 9);
    comp = comp.reduce(setDefaultAction("4"));
    const staleEvaluation = comp.node().evaluate();
    const applied = comp.reduce(updateNodesV2Action(comp.node().evaluate()));
    return { applied, staleEvaluation };
  }

  it("a stale evaluation computed before the default was applied does not put the old value back", () => {
    const { applied, staleEvaluation } = staleScenario();
    expect(valueOf(applied)).toBe(4);
    expect(valueOf(applied.reduce(updateNodesV2Action(staleEvaluation)))).toBe(4);
  });

  it("marks the comp that applied a changed default, so the stored values and the nodes are refreshed", () => {
    const { applied } = staleScenario();
    expect(isNodeInvalidatedByReduce(applied)).toBe(true);
  });

  it("marks the comp that discarded a stale evaluation: it keeps the exposed values of that evaluation", () => {
    const { applied, staleEvaluation } = staleScenario();
    expect(isNodeInvalidatedByReduce(applied.reduce(updateNodesV2Action(staleEvaluation)))).toBe(true);
  });

  it("a stale evaluation delivered through a parent marks the parent, and the evaluation after it stores the kept value", () => {
    const Linked = build();
    const Parent = new MultiCompBuilder({ field: Linked }, (props) => props.field)
      .setPropertyViewFn(() => <></>)
      .build() as any;
    const fieldAction = (action: CompAction) => wrapChildAction("field", action);
    let parent = evalAndReduce(
      new Parent({ field: { defaultValue: { defaultValue: "3", value: 0 }, value: "" } })
    );
    parent = evalAndReduce(parent.reduce(fieldAction(wrapChildAction("value", changeChildAction("value", 9, false)))));
    parent = parent.reduce(fieldAction(setDefaultAction("4")));
    const staleEvaluation = parent.node().evaluate();
    const applied = parent.reduce(updateNodesV2Action(parent.node().evaluate()));
    expect(valueOf(applied.children.field)).toBe(4);

    // the stale evaluation would put the old value back: it is discarded, but its exposed values stay in the result
    const afterStale = applied.reduce(updateNodesV2Action(staleEvaluation));
    expect(valueOf(afterStale.children.field)).toBe(4);
    // the node is the one of the kept value, but the stored values are those of the stale evaluation: the mark asks the
    // container for another evaluation
    expect(isNodeInvalidatedByReduce(afterStale)).toBe(true);

    // the evaluation that follows still reads the kept value
    expect(valueOf(evalAndReduce(afterStale).children.field)).toBe(4);
  });

  it("does not mark the comp for an evaluation that has nothing to apply", () => {
    const comp = create(build(), "3");
    expect(isNodeInvalidatedByReduce(comp.reduce(updateNodesV2Action(comp.node().evaluate())))).toBe(false);
  });

  it("changeDispatch carries the replaced-value record over to the copy", () => {
    const { applied, staleEvaluation } = staleScenario();
    const copy = applied.changeDispatch(() => {});
    expect(copy.children.value).not.toBe(applied.children.value);
    expect(valueOf(copy)).toBe(4);
    expect(valueOf(copy.reduce(updateNodesV2Action(staleEvaluation)))).toBe(4);
  });
});
