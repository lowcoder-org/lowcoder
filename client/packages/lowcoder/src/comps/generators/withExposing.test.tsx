import { ExecuteAction } from "comps/controls/actionSelector/executeCompTypes";
import { BoolControl } from "comps/controls/boolControl";
import { StringControl } from "comps/controls/codeControl";
import { numberExposingStateControl } from "comps/controls/codeStateControl";
import { evalAndReduce } from "comps/utils";
import { customAction, Node, RecordNode } from "lowcoder-core";
import { shallowEqual } from "util/objectUtils";
import { MultiCompBuilder, valueComp } from ".";
import log from "loglevel";
import { withMethodExposingBase } from "./withMethodExposing";
import { registerRestorer } from "test/teardown.test.helpers";
import {
  CommonNameConfig,
  CompDepsConfig,
  DepsConfig,
  depsConfig,
  NameConfig,
  NameConfigDisabled,
  NameConfigHidden,
  NameConfigPlaceHolder,
  NameConfigRequired,
  withExposingConfigs,
  withExposingRaw,
  withSimpleExposing,
} from "./withExposing";

const TestComp = (function () {
  const childrenMap = {
    v1: valueComp("abc"),
    v2: valueComp("v2"),
    visible: BoolControl,
    value: StringControl,
    num: numberExposingStateControl("num"),
  };
  return new MultiCompBuilder(childrenMap, (props) => {
    return props;
  })
    .setPropertyViewFn(() => <></>)
    .build();
})();

const TestExposingComp = withExposingConfigs(TestComp, [
  new NameConfig("v1"),
  new NameConfig("visible"),
  new NameConfig("value"),
  new NameConfig("num"),
]);

test("exposing data and methods", () => {
  let comp = new TestExposingComp({});
  comp = evalAndReduce(comp);
  const oldNode = comp.extraNode()!.node;
  comp = evalAndReduce(comp.reduce(comp.changeChildAction("v2", "ppp")));
  expect(comp.children.v2.getView()).toBe("ppp");
  const newNode = comp.extraNode()!.node;
  expect(shallowEqual(oldNode, newNode)).toBe(true);
  comp = evalAndReduce(comp.reduce(comp.changeChildAction("v1", "v1_value")));
  expect(evalAndReduce(comp)).toBe(comp);
  expect(comp.exposingValues.v1).toBe("v1_value");
  expect(comp.exposingValues.visible).toBe(false);
  expect(Object.keys(comp.exposingInfo().methods)).toContain("setNum");
});

test("run exposing method", () => {
  let comp = new TestExposingComp({
    dispatch: (action) => {
      comp = evalAndReduce(comp.reduce(action));
    },
  });
  comp = evalAndReduce(comp);
  comp.reduce(
    customAction<ExecuteAction>(
      {
        type: "execute",
        methodName: "setNum",
        params: [100],
      },
      false
    )
  );
  expect(comp.getView().num.value).toEqual(100);
});

test("exposing deps", () => {
  const TestExposingComp2 = withExposingConfigs(TestComp, [
    new NameConfig("v1"),
    depsConfig({
      name: "X",
      desc: "",
      depKeys: ["v1", "visible"],
      func: (input) => {
        return input.v1 + " " + input.visible;
      },
    }),
  ]);
  let comp = new TestExposingComp2({});
  comp = evalAndReduce(comp);
  const oldNode = comp.exposingInfo().property;
  expect(comp.exposingValues.X).toBe("abc false");
  // Modifying v2 will not affect the reference of xx node
  comp = evalAndReduce(comp.reduce(comp.changeChildAction("v2", "ppp")));
  const newNode = comp.exposingInfo().property;

  function toX(node: RecordNode<Record<string, Node<unknown>>>) {
    return node.children["X"];
  }

  expect(toX(oldNode as any)).toBe(toX(newNode as any));
});

describe("withExposing: configurations", () => {
  const live = (Comp: any) => evalAndReduce(new Comp({})) as any;

  it("the common configurations expose hidden and disabled, the others placeholder and required", () => {
    expect(CommonNameConfig).toEqual([NameConfigHidden, NameConfigDisabled]);
    expect([NameConfigHidden.name, NameConfigDisabled.name, NameConfigPlaceHolder.name, NameConfigRequired.name]).toEqual([
      "hidden",
      "disabled",
      "placeholder",
      "required",
    ]);
    expect(typeof NameConfigHidden.desc).toBe("string");
    expect(NameConfigHidden.desc).not.toBe("");
  });

  it("a name configuration without a description has an empty description", () => {
    expect(new NameConfig("v1").desc).toBe("");
    expect(new NameConfig("v1", "my text").desc).toBe("my text");
  });

  it("exposes the descriptions of the configurations as the property description", () => {
    const Described = withExposingConfigs(TestComp, [new NameConfig("v1", "the first"), new NameConfig("value", "the value")]);
    expect(live(Described as any).exposingInfo().propertyDesc).toEqual({ v1: "the first", value: "the value" });
  });

  it("a name configuration for a child that cannot be exposed logs the child and throws", () => {
    const error = jest.spyOn(log, "error").mockImplementation(() => {});
    registerRestorer(() => error.mockRestore());
    // the configuration names a child that the comp does not have
    const Broken = withExposingConfigs(TestComp, [new NameConfig("noSuchChild" as any)]);

    expect(() => new Broken({}).exposingNode()).toThrow(TypeError);
    expect(error).toHaveBeenCalledWith("Comp: ", undefined);
  });

  it("a deprecated dependency configuration computes the value from the nodes of the children", () => {
    const Deps = withExposingConfigs(TestComp, [
      new DepsConfig(
        "joined",
        (children: any) => ({ first: children.v1.exposingNode(), flag: children.visible.exposingNode() }),
        (input: any) => `${input.first}/${input.flag}`,
        "joined text"
      ),
    ]);
    let comp = live(Deps as any) as any;
    expect(comp.exposingValues.joined).toBe("abc/false");
    expect(comp.exposingInfo().propertyDesc).toEqual({ joined: "joined text" });

    comp = evalAndReduce(comp.reduce(comp.changeChildAction("v1", "changed")));
    expect(comp.exposingValues.joined).toBe("changed/false");
  });

  it("a dependency configuration on the comp gets the comp itself", () => {
    const seen: unknown[] = [];
    const Deps = withExposingConfigs(TestComp, [
      new CompDepsConfig(
        "fromComp",
        (comp: any) => {
          seen.push(comp);
          return { value: comp.children.value.exposingNode() };
        },
        (input: any) => `value is [${input.value}]`
      ),
    ]);
    const comp = live(Deps as any) as any;

    expect(comp.exposingValues.fromComp).toBe("value is []");
    expect(seen[0]).toBeDefined();
    expect(comp.exposingInfo().propertyDesc).toEqual({ fromComp: "" });
  });

  it("the node of a dependency configuration stays the same while its dependencies do", () => {
    const Deps = withExposingConfigs(TestComp, [
      new CompDepsConfig(
        "fromComp",
        (comp: any) => ({ value: comp.children.value.exposingNode() }),
        (input: any) => input.value
      ),
    ]);
    let comp = live(Deps as any) as any;
    const before = (comp.exposingInfo().property as any).children.fromComp;

    comp = evalAndReduce(comp.reduce(comp.changeChildAction("v2", "other")));

    expect((comp.exposingInfo().property as any).children.fromComp).toBe(before);
  });
});

describe("withExposingRaw", () => {
  it("takes the property description from a function of the comp", () => {
    const Raw = withExposingRaw(
      TestComp,
      (target: any) => ({ v1: `v1 is ${target.children.v1.getView()}` }),
      (target: any) => target.children.v1.exposingNode()
    );
    const comp = evalAndReduce(new Raw({ value: { v1: "x" } } as any));
    expect(comp.exposingInfo().propertyDesc).toEqual({ v1: "v1 is x" });
  });

  it("an execute action that no method answers changes nothing", () => {
    const Raw = withExposingRaw(TestComp, {}, (target: any) => target.children.v1.exposingNode());
    const comp = evalAndReduce(new Raw({}));
    const action = customAction<ExecuteAction>({ type: "execute", methodName: "doesNotExist", params: [] }, false);
    expect(comp.reduce(action)).toBe(comp);
  });

  it("lists the methods of its children by name, with their parameters and a function that runs them", () => {
    const comp = evalAndReduce(new TestExposingComp({}));
    const { setNum } = comp.exposingInfo().methods;
    expect(setNum.description).toEqual(expect.any(String));
    expect(setNum.params).toEqual([{ name: "num", type: "number" }]);
    expect(typeof setNum.func).toBe("function");
  });
});

describe("withSimpleExposing", () => {
  const Simple = withSimpleExposing(TestComp, (comp) => ({ v2: comp.children.v2.getView() }));

  it("exposes what the function returns for the comp", () => {
    const comp = evalAndReduce(new Simple({ value: { v2: "two" } } as any));
    expect(comp.exposingNode()).toBeDefined();
    expect(comp.exposingValues).toEqual({ v2: "two" });
  });

  it("keeps the same node while the function returns the same value", () => {
    const constant = { fixed: true };
    const Constant = withSimpleExposing(TestComp, () => constant);
    let comp = evalAndReduce(new Constant({}));
    const before = comp.exposingNode();

    comp = evalAndReduce(comp.reduce(comp.changeChildAction("v1", "other")));

    expect(comp.exposingNode()).toBe(before);
  });

  it("follows a changed value", () => {
    let comp = evalAndReduce(new Simple({ value: { v2: "two" } } as any));

    comp = evalAndReduce(comp.reduce(comp.changeChildAction("v2", "three")));

    expect(comp.exposingValues).toEqual({ v2: "three" });
  });
});

describe("withExposing: methods of the comp itself", () => {
  const calls: string[] = [];
  const WithOwnMethod = withExposingConfigs(
    withMethodExposingBase(TestComp, [
      {
        method: { name: "ping", params: [] },
        execute: (_comp, params) => {
          calls.push(`ping ${JSON.stringify(params)}`);
        },
      },
    ]) as typeof TestComp,
    [new NameConfig("num")]
  );

  beforeEach(() => {
    calls.length = 0;
  });

  const execute = (methodName: string, params: unknown[] = []) =>
    customAction<ExecuteAction>({ type: "execute", methodName, params: params as any }, false);

  it("runs a method of the comp itself, and does not ask the children when the comp answered", () => {
    const comp = evalAndReduce(new WithOwnMethod({}));

    const after = comp.reduce(execute("ping", [1]));

    expect(calls).toEqual(["ping [1]"]);
    expect(after).toBe(comp);
    // `setNum` belongs to a child: it is not run by an execute action for another name
    expect(comp.getView().num.value).toBe(0);
  });

  it("runs the method of a child when the comp has no method of that name", () => {
    let comp = new WithOwnMethod({
      dispatch: (action) => {
        comp = evalAndReduce(comp.reduce(action));
      },
    });
    comp = evalAndReduce(comp);

    comp.reduce(execute("setNum", [5]));

    expect(calls).toEqual([]);
    expect(comp.getView().num.value).toBe(5);
  });

  it("lists the methods of the comp and of its children together", () => {
    const comp = evalAndReduce(new WithOwnMethod({}));
    expect(Object.keys(comp.exposingInfo().methods).sort()).toEqual(["clearNum", "ping", "resetNum", "setNum"]);
  });
});
