import { render, screen } from "@testing-library/react";
import { useContext } from "react";
import { NumberControl, StringControl } from "comps/controls/codeControl";
import { registerRestorer } from "test/teardown.test.helpers";
import { evalAndReduce } from "comps/utils";
import { MultiCompBuilder } from "./multi";
import { withParams, withParamsWithDefault } from "./withParams";
import { CompExposingContext } from "./withContext";

const TestComp = new MultiCompBuilder(
  {
    v1: StringControl,
    v2: NumberControl,
  },
  (props) => props
)
  .setPropertyViewFn(() => <></>)
  .build();

const testData = {
  value: {
    v1: "v1: {{a + 1}}",
    v2: "{{a + 2}}",
  },
};

describe("withParams", () => {
  it("normal", () => {
    const Comp = withParams(TestComp, ["a"]);
    let comp = new Comp(testData);
    comp = evalAndReduce(comp);
    let output = comp.getView();
    expect(output.v1).toEqual("v1: 1");
    expect(output.v2).toEqual(2);

    comp = comp.reduce(Comp.setPartialParamDataAction({ a: "10" }));
    comp = evalAndReduce(comp);
    output = comp.getView();
    expect(output.v1).toEqual("v1: 101");
    expect(output.v2).toEqual(102);
  });

  it("normal with default", () => {
    const Comp = withParamsWithDefault(TestComp, { a: 10 });
    let comp = new Comp(testData);
    comp = evalAndReduce(comp);
    let output = comp.getView();
    expect(output.v1).toEqual("v1: 11");
    expect(output.v2).toEqual(12);

    comp = comp.reduce(Comp.setPartialParamDataAction({ a: "10" } as any));
    comp = evalAndReduce(comp);
    output = comp.getView();
    expect(output.v1).toEqual("v1: 101");
    expect(output.v2).toEqual(102);
  });

  it("keep node stable", () => {
    const Comp = withParams(TestComp, ["a"]);
    let comp = new Comp(testData);
    comp = evalAndReduce(comp);
    const comp1 = comp.setParams({ a: 0 });
    expect(comp1.getComp().node() === comp.getComp().node()).toBeTruthy();
    expect(comp1.node()?.children.comp.child === comp.node()?.children.comp.child).toBeTruthy();
    expect((comp1 as any).extraNode() === (comp as any).extraNode()).toBeTruthy();
    expect(comp1.node()?.children.wrap === comp.node()?.children.wrap).toBeTruthy();
  });
});

describe("withParams: changing the parameters and the comp", () => {
  const Comp = withParams(TestComp, ["a"]);
  const view = (comp: InstanceType<typeof Comp>) => evalAndReduce(comp).getView();

  it("starts with an empty value for each parameter name", () => {
    const comp = new Comp(testData);
    expect(comp.getParams()).toEqual({ a: "" });
  });

  it("replaces all parameters with the set parameter data action", () => {
    let comp = evalAndReduce(new Comp(testData));

    comp = comp.reduce(Comp.setParamDataAction({ a: 5 }));

    expect(comp.getParams()).toEqual({ a: 5 });
    expect(view(comp).v2).toBe(7);
  });

  it("merges a partial change into the parameters and keeps the others", () => {
    const Two = withParams(TestComp, ["a", "b"]);
    let comp = evalAndReduce(new Two({ value: { v1: "{{a}}-{{b}}", v2: "1" } }));

    comp = comp.reduce(Two.setPartialParamDataAction({ b: "x" }));
    comp = evalAndReduce(comp.reduce(Two.setPartialParamDataAction({ a: "y" })));

    expect(comp.getParams()).toEqual({ a: "y", b: "x" });
    expect(comp.getView().v1).toBe("y-x");
  });

  it("setting equal parameters returns the same comp", () => {
    const comp = evalAndReduce(new Comp(testData)).setParams({ a: 3 });
    expect(comp.setParams({ a: 3 })).toBe(comp);
    expect(comp.setPartialParams({ a: 3 })).toBe(comp);
  });

  it("replaces the comp inside with another comp of the same shape, keeping the dispatch of the slot", () => {
    const dispatched: unknown[] = [];
    const slot = evalAndReduce(new Comp({ ...testData, dispatch: (action) => dispatched.push(action) }));
    const replacement = evalAndReduce(new TestComp({ value: { v1: "other {{a}}", v2: "{{a + 2}}" } }));
    const errorSpy = jest.spyOn(console, "error").mockImplementation(() => {});
    registerRestorer(() => errorSpy.mockRestore());

    const replaced = evalAndReduce(slot.reduce(Comp.setCompAction(replacement as any)));

    expect(replaced.getView().v1).toBe("other ");
    replaced.getComp().children.v1.dispatchChangeValueAction("x");
    expect(dispatched).toHaveLength(1);
    expect((dispatched[0] as any).path).toEqual(["comp", "v1"]);
  });

  it("reports when the replacing comp evaluates differently from the one it takes the place of", () => {
    const slot = evalAndReduce(new Comp(testData));
    const replacement = new TestComp({ value: { v1: "different", v2: "5" } });
    const errorSpy = jest.spyOn(console, "error").mockImplementation(() => {});
    registerRestorer(() => errorSpy.mockRestore());

    slot.reduce(Comp.setCompAction(replacement as any));

    expect(errorSpy).toHaveBeenCalledWith("withParams setComp node diff. action: ", expect.anything());
  });

  it("is saved as the comp inside", () => {
    const comp = new Comp(testData);
    expect(comp.toJsonValue()).toEqual(comp.getComp().toJsonValue());
    expect(comp.toJsonValue()).toEqual(testData.value);
  });

  it("gives the parameters to the property view as context, for the code prompts", () => {
    function Reader() {
      return <span>params:{JSON.stringify(useContext(CompExposingContext))}</span>;
    }
    const Reading = withParams(
      new MultiCompBuilder({ v1: StringControl }, (props) => props).setPropertyViewFn(() => <Reader />).build(),
      ["a", "b"]
    );
    const comp = new Reading({ value: { v1: "x" } }).setPartialParams({ a: 1 });

    render(<>{comp.getPropertyView()}</>);

    expect(screen.getByText('params:{"a":1,"b":""}')).toBeInTheDocument();
  });
});
