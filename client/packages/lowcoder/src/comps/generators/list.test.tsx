import { render, screen } from "@testing-library/react";
import { arrayMove, evalAndReduce } from "comps/utils";
import { customAction } from "lowcoder-core";
import { registerRestorer } from "test/teardown.test.helpers";
import { valueComp } from ".";
import { ConstructorToComp } from "lowcoder-core";
import { list, pushAction } from "./list";
import { NameConfig, withExposingConfigs } from "./withExposing";
import { MultiCompBuilder } from "./multi";

const emptyViewFunc = (props: Record<string, any>) => {
  return <div></div>;
};
const TestComp = (function () {
  const childrenMap = {
    v1: valueComp<string>("abc"),
  };
  return new MultiCompBuilder(childrenMap, (props) => {
    return props.v1;
  })
    .setPropertyViewFn(emptyViewFunc)
    .build();
})();
const ListTestComp = list(TestComp);

/**
 * The result of deserialization after serialization is the same
 */
function expectToJsonPass(comp: ConstructorToComp<typeof ListTestComp>) {
  let comp2 = new ListTestComp({ value: comp.toJsonValue() });
  expect(comp2.getView().length).toEqual(comp.getView().length);
  for (let i = 0; i < comp2.getView().length; i++) {
    expect(comp2.getView()[i].getView()).toEqual(comp.getView()[i].getView());
  }
}

test("array move", () => {
  const data = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
  expect(arrayMove(data, 8, 3)).toEqual([0, 1, 2, 8, 3, 4, 5, 6, 7, 9]);
  expect(arrayMove(data, 0, 4)).toEqual([1, 2, 3, 4, 0, 5, 6, 7, 8, 9]);
});

test("list actions", () => {
  let comp = new ListTestComp({ value: [] });
  expect(comp.getView().length).toEqual(0);
  comp = comp.reduce(comp.pushAction({ v1: "value1" }));
  expect(comp.getView().length).toEqual(1);
  expect(comp.getView()[0].getView()).toEqual("value1");
  comp = comp.reduce(comp.pushAction({ v1: "value2" }));
  expect(comp.getView().length).toEqual(2);
  expect(comp.getView()[1].getView()).toEqual("value2");

  expectToJsonPass(comp);

  comp = comp.reduce(comp.pushAction({ v1: "value3" }));
  expect(comp.getView().length).toEqual(3);

  comp = comp.reduce(comp.arrayMoveAction(2, 0));
  expect(comp.getView().length).toEqual(3);
  expect(comp.getView()[0].getView()).toEqual("value3");
  expect(comp.getView()[1].getView()).toEqual("value1");
  expect(comp.getView()[2].getView()).toEqual("value2");

  expectToJsonPass(comp);
  comp = comp.reduce(comp.deleteAction(1));
  expect(comp.getView().length).toEqual(2);
  expect(comp.getView()[0].getView()).toEqual("value3");
  expect(comp.getView()[1].getView()).toEqual("value2");

  const item1 = comp.getView()[0];

  comp = comp.reduce(comp.clearAction());
  expect(comp.getView().length).toEqual(0);
  comp = comp.reduce(comp.pushCompAction(item1));
  expect(comp.getView().length).toEqual(1);
  expect(comp.getView()[0].getView()).toEqual("value3");
});

test("list multi action", () => {
  let comp = new ListTestComp({ value: [] });
  expect(comp.getView().length).toEqual(0);
  comp = comp.reduce(comp.pushAction({ v1: "value1" }));
  comp = comp.reduce(comp.pushAction({ v1: "value2" }));
  expect(comp.getView().length).toEqual(2);
  comp = comp.reduce(comp.multiAction([comp.deleteAction(0), comp.pushAction({ v1: "value3" })]));
  expect(comp.getView().length).toEqual(2);
  expect(comp.getView()[0].getView()).toEqual("value2");
  expect(comp.getView()[1].getView()).toEqual("value3");
});

const values = (comp: ConstructorToComp<typeof ListTestComp>) => comp.getView().map((item) => item.getView());
const PropertyViewComp = new MultiCompBuilder({ v1: valueComp<string>("abc") }, (props) => props.v1)
  .setPropertyViewFn((children) => <span data-testid="item-property-view">{children.v1.getView()}</span>)
  .build();

describe("list: building", () => {
  it.each([{ label: "no value", value: undefined }, { label: "an empty array", value: [] }])("is empty for $label", ({ value }) => {
    const comp = new ListTestComp({ value: value as any });
    expect(comp.getView()).toEqual([]);
    expect(comp.toJsonValue()).toEqual([]);
  });

  it("builds one child per entry of the data, in order", () => {
    const comp = new ListTestComp({ value: [{ v1: "a" }, { v1: "b" }] });
    expect(values(comp)).toEqual(["a", "b"]);
    expect(comp.toJsonValue()).toEqual([{ v1: "a" }, { v1: "b" }]);
  });

  it("shows the property views of all its children", () => {
    const comp = new (list(PropertyViewComp))({ value: [{ v1: "a" }, { v1: "b" }] });
    render(<>{comp.getPropertyView()}</>);
    expect(screen.getAllByTestId("item-property-view").map((node) => node.textContent)).toEqual(["a", "b"]);
  });
});

describe("list: actions", () => {
  it("inserts a child at an index", () => {
    let comp = new ListTestComp({ value: [{ v1: "a" }, { v1: "c" }] });
    comp = comp.reduce(comp.insertAction(1, { v1: "b" }));
    expect(values(comp)).toEqual(["a", "b", "c"]);
    comp = comp.reduce(comp.insertAction(0, { v1: "first" }));
    expect(values(comp)).toEqual(["first", "a", "b", "c"]);
    comp = comp.reduce(comp.insertAction(4, { v1: "last" }));
    expect(values(comp)).toEqual(["first", "a", "b", "c", "last"]);
  });

  it("replaces all children at once", () => {
    let comp = new ListTestComp({ value: [{ v1: "a" }] });
    comp = comp.reduce(comp.setChildrensAction([{ v1: "x" }, { v1: "y" }, { v1: "z" }]));
    expect(values(comp)).toEqual(["x", "y", "z"]);
    expect(comp.toJsonValue()).toEqual([{ v1: "x" }, { v1: "y" }, { v1: "z" }]);
    comp = comp.reduce(comp.setChildrensAction([]));
    expect(values(comp)).toEqual([]);
  });

  it("the module level push action adds a child like the method", () => {
    let comp = new ListTestComp({ value: [{ v1: "a" }] });
    comp = comp.reduce(pushAction({ v1: "b" }));
    expect(values(comp)).toEqual(["a", "b"]);
  });

  it("applies an action to every child with forEach", () => {
    let comp = new ListTestComp({ value: [{ v1: "a" }, { v1: "b" }] });
    comp = comp.reduce(comp.forEachAction(wrapChildActionFor("v1", "same")));
    expect(values(comp)).toEqual(["same", "same"]);
  });

  it("a forEach action keeps the flag of the action it carries", () => {
    const comp = new ListTestComp({ value: [] });
    expect(comp.forEachAction(wrapChildActionFor("v1", "x")).editDSL).toBe(true);
  });

  it("the keys of the children stay the same when another one is deleted, and a new child gets a new key", () => {
    let comp = new ListTestComp({ value: [{ v1: "a" }, { v1: "b" }, { v1: "c" }] });
    comp = comp.reduce(comp.deleteAction(0));
    comp = comp.reduce(comp.pushAction({ v1: "d" }));

    expect(Object.keys(comp.children).sort()).toEqual(["1", "2", "3"]);
    expect(values(comp)).toEqual(["b", "c", "d"]);
  });

  it("the key of a deleted last child is used again by the next one", () => {
    let comp = new ListTestComp({ value: [{ v1: "a" }, { v1: "b" }] });
    comp = comp.reduce(comp.deleteAction(1));
    comp = comp.reduce(comp.pushAction({ v1: "c" }));

    expect(Object.keys(comp.children).sort()).toEqual(["0", "1"]);
    expect(values(comp)).toEqual(["a", "c"]);
  });

  it("dispatches the actions of a child to the list under the key of the child", () => {
    const dispatched: any[] = [];
    const comp = new ListTestComp({ value: [{ v1: "a" }, { v1: "b" }], dispatch: (action) => dispatched.push(action) });
    const second = comp.getView()[1];

    second.children.v1.dispatchChangeValueAction("changed");

    expect(dispatched).toHaveLength(1);
    expect(dispatched[0].path).toEqual(["1", "v1"]);
    expect(comp.reduce(dispatched[0]).getView()[1].getView()).toBe("changed");
  });

  it("warns when the actions of a multi action disagree about editDSL", () => {
    const assertSpy = jest.spyOn(console, "assert").mockImplementation(() => {});
    registerRestorer(() => assertSpy.mockRestore());
    const comp = new ListTestComp({ value: [] });

    comp.multiAction([comp.pushAction({ v1: "a" }), customAction({ type: "clear" } as any, false) as any]);
    expect(assertSpy.mock.calls.some((call) => call[0] === false)).toBe(true);

    assertSpy.mockClear();
    comp.multiAction([comp.pushAction({ v1: "a" }), comp.pushAction({ v1: "b" })]);
    expect(assertSpy.mock.calls.every((call) => call[0] === true)).toBe(true);
  });

  describe("an action of a type the list does not know", () => {
    // COV-DEF-509: `reduceCustom` has no default arm, so `reduce` returns undefined for such an action instead of the unchanged
    // list, which a non-custom unhandled action gets (plans/coverage-defects.md)
    let comp: ConstructorToComp<typeof ListTestComp>;
    let result: unknown;

    beforeEach(() => {
      comp = new ListTestComp({ value: [{ v1: "a" }] });
      result = comp.reduce(customAction({ type: "unknown" } as any, false));
    });

    it("leaves the list itself as it was (precondition)", () => {
      expect(values(comp)).toEqual(["a"]);
    });

    it.failing("COV-DEF-509 leaves the list as it is", () => {
      expect(result).toBe(comp);
    });
  });
});

describe("list: exposing", () => {
  const ExposedComp = withExposingConfigs(TestComp, [new NameConfig("v1", "the text")]);
  const ExposedList = list(ExposedComp);

  it("exposes the values of its children as an array, in order", () => {
    let comp = evalAndReduce(new ExposedList({ value: [{ v1: "a" }, { v1: "b" }] }));
    expect((comp.exposingNode() as any).evaluate()).toEqual([{ v1: "a" }, { v1: "b" }]);
    comp = evalAndReduce(comp.reduce(comp.arrayMoveAction(1, 0)));
    expect((comp.exposingNode() as any).evaluate()).toEqual([{ v1: "b" }, { v1: "a" }]);
  });

  it("gives the same node while nothing changed", () => {
    const comp = evalAndReduce(new ExposedList({ value: [{ v1: "a" }] }));
    expect(comp.exposingNode()).toBe(comp.exposingNode());
  });
});

function wrapChildActionFor(childName: string, value: string) {
  // the action a child of each entry would apply: the child `v1` of an entry gets a new value
  const { wrapChildAction, changeValueAction } = jest.requireActual("lowcoder-core");
  return wrapChildAction(childName, changeValueAction(value, true));
}
