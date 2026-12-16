import { render, screen } from "@testing-library/react";
import { useContext } from "react";
import { NumberControl, StringControl } from "comps/controls/codeControl";
import { evalAndReduce } from "comps/utils";
import { valueComp } from ".";
import { MultiCompBuilder } from "./multi";
import { CompExposingContext, withContext } from "./withContext";

const emptyViewFunc = (props: Record<string, any>) => {
  return <div></div>;
};
export const TestComp = (function () {
  const childrenMap = {
    v1: valueComp<number>(0),
    v2: NumberControl,
    vStr: StringControl,
  };

  return new MultiCompBuilder(childrenMap, (props) => {
    return {
      v1: props.v1,
      v2: props.v2,
      v3: props.v1 + props.v2,
      vStr: props.vStr,
    };
  })
    .setPropertyViewFn(emptyViewFunc)
    .build();
})();

const testData = {
  value: {
    v1: 11,
    v2: "{{testParam + 10}}",
  },
};
test("without context", () => {
  let comp = new TestComp(testData);
  // comp = evalAndReduce(comp);
  comp = evalAndReduce(comp);
  let output = comp.getView();
  expect(output.v1).toEqual(11);
  expect(output.v2).toEqual(0);
  expect(output.v3).toEqual(11);
});

test("test with context", () => {
  const NewComp = withContext(TestComp, ["testParam"]);
  let comp = new NewComp(testData);
  // comp = evalAndReduce(comp);
  comp = evalAndReduce(comp);
  let output = comp.getView()({
    testParam: 100,
  });
  expect(output.v1).toEqual(11);
  expect(output.v2).toEqual(110);
  expect(output.v3).toEqual(121);

  output = comp.getView()({
    testParam: -100,
  });
  expect(output.v1).toEqual(11);
  expect(output.v2).toEqual(-90);
  expect(output.v3).toEqual(-79);
});

test("test with multi context", () => {
  const testDataTmp = {
    value: {
      v1: 11,
      v2: "{{param1+param2*2}}",
    },
  };
  const NewComp = withContext(TestComp, ["param1", "param2"]);
  let comp = new NewComp(testDataTmp);
  comp = evalAndReduce(comp);
  let output = comp.getView()({
    param1: 100,
    param2: 102,
  });
  expect(output.v1).toEqual(11);
  // get the correct eval value
  expect(output.v2).toEqual(304);
});

test("test with context bad input", () => {
  const testDataBad = {
    value: {
      v1: 11,
      v2: "{{tstParam}}",
    },
  };
  const NewComp = withContext(TestComp, ["testParam"]);
  let comp = new NewComp(testDataBad);
  comp = evalAndReduce(comp);
  let output = comp.getView()({
    testParam: 100,
  });
  expect(output.v1).toEqual(11);
});

test("with context Date value", () => {
  const testData = {
    value: {
      v1: 11,
      v2: "{{testParam}}",
      vStr: "{{testParam}}",
    },
  };
  const NewComp = withContext(TestComp, ["testParam"]);
  let comp = new NewComp(testData);
  comp = evalAndReduce(comp);
  let output = comp.getView()({
    testParam: new Date(1664887576000), // 2022-10-04T12:46:16.000Z
  });
  expect(output.v1).toEqual(11);
  expect(output.v2).toEqual(1664887576000);
  expect(output.vStr).toEqual("2022-10-04T12:46:16.000Z");
});

test("with context Date method", () => {
  const testData = {
    value: {
      v1: 11,
      v2: "{{testParam.getTime()}}",
      vStr: "{{testParam.getTime()}}",
    },
  };
  const NewComp = withContext(TestComp, ["testParam"]);
  let comp = new NewComp(testData);
  comp = evalAndReduce(comp);
  let output = comp.getView()({
    testParam: new Date(1664887576000),
  });
  expect(output.v1).toEqual(11);
  expect(output.v2).toEqual(1664887576000);
  expect(output.vStr).toEqual("1664887576000");
});

describe("withContext: the context of the comp that is being edited", () => {
  function ContextReader() {
    const context = useContext(CompExposingContext);
    return <span>context:{context ? JSON.stringify(context) : "none"}</span>;
  }

  const ReadingComp = new MultiCompBuilder({ v2: NumberControl }, (props) => props.v2)
    .setPropertyViewFn(() => <ContextReader />)
    .build();
  const WithCtx = withContext(ReadingComp, ["testParam"]);
  const editData = { value: { v2: "{{testParam + 10}}" } };

  it("offers no context to the property view until context data has been set", () => {
    const comp = evalAndReduce(new WithCtx(editData));
    render(<>{comp.getPropertyView()}</>);
    expect(screen.getByText("context:none")).toBeInTheDocument();
  });

  it("offers the context data to the property view, for the code prompts", () => {
    let comp = evalAndReduce(new WithCtx(editData));
    comp = comp.reduce(WithCtx.changeContextDataAction({ testParam: 5 }));
    render(<>{comp.getPropertyView()}</>);
    expect(screen.getByText('context:{"testParam":5}')).toBeInTheDocument();
  });

  it("evaluates the children with the context data, so that the editor can show the result", () => {
    let comp = evalAndReduce(new WithCtx(editData));

    comp = comp.reduce(WithCtx.changeContextDataAction({ testParam: 5 }));
    expect(comp.children.v2.getView()).toBe(15);

    comp = comp.reduce(WithCtx.changeContextDataAction({ testParam: 50 }));
    expect(comp.children.v2.getView()).toBe(60);
  });

  it("setting the same context data again changes nothing", () => {
    let comp = evalAndReduce(new WithCtx(editData));
    comp = comp.reduce(WithCtx.changeContextDataAction({ testParam: 5 }));

    expect(comp.reduce(WithCtx.changeContextDataAction({ testParam: 5 }))).toBe(comp);
  });

  it("context data that is set before the first evaluation is applied once the evaluation has happened", () => {
    let comp = new WithCtx(editData);
    comp = comp.reduce(WithCtx.changeContextDataAction({ testParam: 7 }));

    comp = evalAndReduce(comp);

    expect(comp.children.v2.getView()).toBe(17);
  });

  it("does not evaluate again when the result for the context data has not changed", () => {
    let comp = evalAndReduce(new WithCtx(editData));
    comp = comp.reduce(WithCtx.changeContextDataAction({ testParam: 5 }));
    const before = comp.children.v2;

    // the value function of the evaluation is the same object, so a refresh finds the same result
    const again = comp.reduce(WithCtx.changeContextDataAction({ testParam: 5 }));

    expect(again.children.v2).toBe(before);
  });
});

describe("withContext: a comp without a node", () => {
  /** A comp that is pure data for the evaluation: it has no node, so there is nothing that a context could change. */
  class NoNodeComp extends valueComp<number>(3) {
    override node() {
      return undefined as any;
    }
    override nodeWithoutCache() {
      return undefined as any;
    }
  }
  const NoNodeWithContext = withContext(NoNodeComp as any, ["x"]);

  it("has no node and shows its own view whatever the context", () => {
    const comp = new NoNodeWithContext({ value: 4 }) as any;
    expect(comp.node()).toBeUndefined();
    expect(comp.nodeWithContext()).toBeUndefined();
    expect(comp.getView()({ x: 1 })).toBe(4);
    expect(comp.getView()({ x: 2 })).toBe(4);
  });
});
