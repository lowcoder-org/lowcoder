import _ from "lodash";
import { render } from "@testing-library/react";
import { changeValueAction, customAction } from "lowcoder-core";
import { map } from "./map";
import { valueComp } from "./simpleGenerators";
import { withSimpleExposing } from "./withExposing";
import { evalAndReduce } from "comps/utils";

const TestComp = valueComp<string>("");
const MapComp = map(TestComp, true);

describe("mapComp", () => {
  it("map actions", () => {
    let comp = new MapComp({ value: {} });
    expect(_.size(comp.getView())).toEqual(0);

    comp = comp.reduce(MapComp.batchSetAction({ a: "a" }));
    expect(_.size(comp.getView())).toEqual(1);
    expect(comp.getView().a.getView()).toEqual("a");

    comp = comp.reduce(MapComp.batchSetAction({ a: "a0", b: "b" }));
    expect(_.size(comp.getView())).toEqual(2);
    expect(comp.getView().a.getView()).toEqual("a0");
    expect(comp.getView().b.getView()).toEqual("b");

    comp = comp.reduce(MapComp.batchSetAction({ a: "a", c: "c" }));
    expect(_.size(comp.getView())).toEqual(3);
    expect(comp.getView().a.getView()).toEqual("a");
    expect(comp.getView().b.getView()).toEqual("b");
    expect(comp.getView().c.getView()).toEqual("c");

    let comp1 = comp.reduce(MapComp.filterAction(["a", "c"]));
    expect(_.size(comp1.getView())).toEqual(2);
    expect(comp1.getView().a.getView()).toEqual("a");
    expect(comp1.getView().c.getView()).toEqual("c");

    comp = comp.reduce(MapComp.batchDeleteAction(["a", "c"]));
    expect(_.size(comp.getView())).toEqual(1);
    expect(comp.getView().b.getView()).toEqual("b");

    comp = comp.reduce(MapComp.clearAction());
    expect(_.size(comp.getView())).toEqual(0);
  });
});

describe("mapComp: more actions", () => {
  const view = (comp: InstanceType<typeof MapComp>) => _.mapValues(comp.getView(), (child) => child.getView());

  it("is built from data, keeps each child under its key and is saved as that data", () => {
    const comp = new MapComp({ value: { a: "1", b: "2" } });
    expect(view(comp)).toEqual({ a: "1", b: "2" });
    expect(comp.toJsonValue()).toEqual({ a: "1", b: "2" });
  });

  it("sets ready comps as children and wires them to the map", () => {
    const dispatched: unknown[] = [];
    let comp = new MapComp({ value: {}, dispatch: (action) => dispatched.push(action) });
    const standalone = new TestComp({ value: "ready" });

    comp = comp.reduce(MapComp.batchSetCompAction({ x: standalone }));

    expect(view(comp)).toEqual({ x: "ready" });
    comp.getView().x.dispatchChangeValueAction("moved");
    expect((dispatched[0] as any).path).toEqual(["x"]);
  });

  it("applies an action to every child", () => {
    let comp = new MapComp({ value: { a: "1", b: "2" } });

    comp = comp.reduce(MapComp.forEachAction(changeValueAction("same", true)));

    expect(view(comp)).toEqual({ a: "same", b: "same" });
  });

  it("a forEach action is an edit of the dsl when the action it carries is", () => {
    expect(MapComp.forEachAction(changeValueAction("x", true)).editDSL).toBe(true);
    expect(MapComp.forEachAction(changeValueAction("x", false)).editDSL).toBe(false);
  });

  it("the actions are edits of the dsl as the map was asked to, and not otherwise", () => {
    const NotInDsl = map(TestComp, false);
    expect(MapComp.clearAction().editDSL).toBe(true);
    expect(NotInDsl.clearAction().editDSL).toBe(false);
    expect(NotInDsl.batchSetAction({ a: "x" }).editDSL).toBe(false);
    expect(NotInDsl.batchDeleteAction(["a"]).editDSL).toBe(false);
    expect(NotInDsl.filterAction(["a"]).editDSL).toBe(false);
    expect(NotInDsl.batchSetCompAction({}).editDSL).toBe(false);
  });

  it("deleting a key that does not exist changes no child, and filtering by a key that does not exist retains no child", () => {
    let comp = new MapComp({ value: { a: "1" } });
    comp = comp.reduce(MapComp.batchDeleteAction(["zzz"]));
    expect(view(comp)).toEqual({ a: "1" });
    comp = comp.reduce(MapComp.filterAction(["zzz"]));
    expect(view(comp)).toEqual({});
  });

  it("has no property view", () => {
    const comp = new MapComp({ value: {} });
    expect(() => render(<>{comp.getPropertyView()}</>)).toThrow("Method not implemented.");
  });

  it("an unknown custom action does not change the children", () => {
    const comp = new MapComp({ value: { a: "1" } });
    expect(view(comp.reduce(customAction({ type: "unknown" } as any, false)))).toEqual({ a: "1" });
  });

  it("exposes the exposing values of its children by key", () => {
    const Exposing = map(withSimpleExposing(valueComp<string>("") as any, (child: any) => `exposed ${child.getView()}`) as any, false);
    const comp = evalAndReduce(new Exposing({ value: { k: "v", l: "w" } }));
    expect((comp.exposingNode() as any).evaluate()).toEqual({ k: "exposed v", l: "exposed w" });
    // the node is cached while nothing changed
    expect(comp.exposingNode()).toBe(comp.exposingNode());
  });
});
