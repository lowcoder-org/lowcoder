import { render, screen } from "@testing-library/react";
import { useContext } from "react";
import { NumberControl, StringControl } from "comps/controls/codeControl";
import { evalAndReduce } from "comps/utils";
import _ from "lodash";
import { changeValueAction, updateNodesV2Action, wrapChildAction } from "lowcoder-core";
import { CompExposingContext } from "./withContext";
import { getObjectId } from "util/objectUtils";
import { cost } from "util/perfUtils";
import { MultiCompBuilder } from "./multi";
import { withParamsForMap } from "./withParamsForMap";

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

const Comp = withParamsForMap(TestComp, ["a"]);
function checkNode(comp: InstanceType<typeof Comp>, str: string) {
  const coreComp = comp.getOriginalComp().getComp();
  console.info(`---- checkNode ${str}. node id: `, getObjectId(coreComp.node()));
  _.forEach(comp.getView(), (subComp, key) => {
    if (subComp.getComp().node() !== coreComp.node()) {
      console.info("  diff node id: ", getObjectId(subComp.getComp().node()), " key: ", key);
    }
  });
}

describe("withParamsForMap", () => {
  it("performance", () => {
    let comp = new Comp(testData);
    comp = evalAndReduce(comp);
    // checkNode(comp, "0");
    const paramValues = _.chain(_.range(5000))
      .map((idx) => [idx, { a: idx }] as const)
      .fromPairs()
      .value();
    comp = comp.batchSet(paramValues);
    // checkNode(comp, "1");
    // console.info("node: ", comp.node());
    // console.info("node[map]: ", (comp.node() as any).children.__map__);
    const costMs = cost(() => evalAndReduce(comp));
    // checkNode(comp, "2");
    // evalPerfUtil.print(0);
    expect(costMs < 10000).toBeTruthy();
  });

  it("test_node", () => {
    let comp = new TestComp({ value: { v1: "", v2: "2" } });
    comp = evalAndReduce(comp);
    const comp1 = comp.reduce(updateNodesV2Action(testData.value));
    expect(comp1.node() === comp.node()).toBeTruthy();
    expect(getObjectId(comp1.node()) === getObjectId(comp.node())).toBeTruthy();
  });
});

describe("withParamsForMap: rows", () => {
  const rowViews = (comp: InstanceType<typeof Comp>) =>
    _.mapValues(comp.getView(), (row) => row.getView() as { v1: string; v2: number });

  it("a batch of parameters makes one row per key, each evaluated with its own parameters", () => {
    let comp = evalAndReduce(new Comp(testData));

    comp = evalAndReduce(comp.batchSet({ first: { a: 1 }, second: { a: 10 } }));

    expect(Object.keys(comp.getView()).sort()).toEqual(["first", "second"]);
    expect(rowViews(comp).first).toMatchObject({ v1: "v1: 2", v2: 3 });
    expect(rowViews(comp).second).toMatchObject({ v1: "v1: 11", v2: 12 });
  });

  it("clearing removes all rows and leaves the template", () => {
    let comp = evalAndReduce(new Comp(testData));
    comp = evalAndReduce(comp.batchSet({ first: { a: 1 } }));

    comp = comp.clear();

    expect(comp.getView()).toEqual({});
    expect(comp.toJsonValue()).toEqual(testData.value);
  });

  it("an edit of the template reaches the rows, which keep their parameters", () => {
    let comp = evalAndReduce(new Comp(testData));
    comp = evalAndReduce(comp.batchSet({ first: { a: 1 }, second: { a: 10 } }));

    comp = evalAndReduce(
      comp.reduce(wrapChildAction("__comp__", wrapChildAction("comp", wrapChildAction("v2", changeValueAction("{{a * 3}}", true)))))
    );

    expect(rowViews(comp).first.v2).toBe(3);
    expect(rowViews(comp).second.v2).toBe(30);
    expect(comp.toJsonValue()).toMatchObject({ v2: "{{a * 3}}" });
  });

  it("an evaluation of the template does not rebuild the rows", () => {
    let comp = evalAndReduce(new Comp(testData));
    comp = evalAndReduce(comp.batchSet({ first: { a: 1 } }));
    const rowBefore = comp.getView().first;

    comp = evalAndReduce(comp);

    expect(comp.getView().first.getView()).toEqual(rowBefore.getView());
  });

  it("is saved as the template", () => {
    let comp = evalAndReduce(new Comp(testData));
    comp = comp.batchSet({ first: { a: 1 } });
    expect(comp.toJsonValue()).toEqual(testData.value);
  });
});

describe("withParamsForMap: property views", () => {
  function Reader() {
    return <span>params:{JSON.stringify(useContext(CompExposingContext))}</span>;
  }
  const Reading = withParamsForMap(
    new MultiCompBuilder({ v1: StringControl }, (props) => props).setPropertyViewFn(() => <Reader />).build(),
    ["a"]
  );

  it("the property view of the comp is the one of the template, with its own parameters", () => {
    const comp = new Reading({ value: { v1: "x" } });
    render(<>{comp.getPropertyView()}</>);
    expect(screen.getByText('params:{"a":""}')).toBeInTheDocument();
  });

  it("the property view of a row uses the parameters of that row", () => {
    const comp = new Reading({ value: { v1: "x" } }).batchSet({ row: { a: 42 } });
    render(<>{comp.propertyView("row")}</>);
    expect(screen.getByText('params:{"a":42}')).toBeInTheDocument();
  });

  it("the property view of a row that does not exist is the one of the template", () => {
    const comp = new Reading({ value: { v1: "x" } }).batchSet({ row: { a: 42 } });
    render(<>{comp.propertyView("missing")}</>);
    expect(screen.getByText('params:{"a":""}')).toBeInTheDocument();
  });
});
