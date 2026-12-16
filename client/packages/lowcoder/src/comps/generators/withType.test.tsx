import log from "loglevel";
import { render, screen } from "@testing-library/react";
import { trans } from "i18n";
import { registerRestorer } from "test/teardown.test.helpers";
import { evalAndReduce } from "comps/utils";
import { MultiCompBuilder } from "./multi";
import { StringControl } from "comps/controls/codeControl";
import { withType, withTypeAndChildren, withTypeAndChildrenAbstract } from "./withType";
import { valueComp } from "./simpleGenerators";

const compMap = {
  v1: valueComp<number>(0),
  v2: valueComp<string>("abc"),
};
test("with type", () => {
  const NewComp = withType(compMap, "v2");
  const comp = new NewComp({});
  comp.getView();
  const result = comp.getTypeSafeView();
  expect(result).toBe("abc");
  const pass: string | number = result;
  // find a way to verify that the type inference is correct, it is expected that the following code will not compile
  // const reject: string = result;
});

test("withTypeAndChildrenAbstract", () => {
  const AbstractComp = withTypeAndChildrenAbstract(compMap, "v2", {});
  const NewComp = class extends AbstractComp {
    getView() {
      return this.children.compType.getView();
    }
  };
  const comp = new NewComp({});
  comp.getView();
  const result = comp.getTypeSafeView();
  expect(result).toBe("abc");
});

test("withTypeAndChildrenAbstract with custom", () => {
  const AbstractComp = withTypeAndChildrenAbstract(compMap, "v2", {}, "myType", "myComp");
  const NewComp = class extends AbstractComp {
    getView() {
      return this.children.myComp.getView();
    }
  };
  const comp = new NewComp({});
  comp.getView();
  const result = comp.getTypeSafeView();
  expect(result).toBe("abc");
});

test("withTypeAndChildrenAbstract preserve previous value", () => {
  const AbstractComp = withTypeAndChildrenAbstract(compMap, "v2", {}, "myType", "myComp");
  const NewComp = class extends AbstractComp {
    getView() {
      return this.children.myComp.getView();
    }
  };
  let comp = new NewComp({
    dispatch: (action) => {
      if (comp) {
        comp = comp.reduce(action);
      }
    },
  });
  expect(comp.getTypeSafeView()).toBe("abc");

  // change success, previous value should be saved
  comp.dispatchChangeAndPreserveAction({ myType: "v1", myComp: 1 });
  expect(comp.getTypeSafeView()).toBe(1);

  // use previous
  comp.dispatchChangeAndPreserveAction({ myType: "v2" });
  expect(comp.getTypeSafeView()).toBe("abc");

  // use previous
  comp.dispatchChangeAndPreserveAction({ myType: "v1" });
  expect(comp.getTypeSafeView()).toBe(1);

  // use new value, previous value should be overwritten
  comp.dispatchChangeAndPreserveAction({ myType: "v2", myComp: "cde" });
  expect(comp.getTypeSafeView()).toBe("cde");

  // v1's previous value should not be saved persistence
  expect(comp.toJsonValue()).toMatchObject({ myType: "v2", myComp: "cde" });
});

describe("withType: choosing the comp", () => {
  const NewComp = withType(compMap, "v2");

  it("takes the comp type and the value from the data", () => {
    const comp = new NewComp({ value: { compType: "v1", comp: 7 } });
    expect(comp.children.compType.getView()).toBe("v1");
    expect(comp.getView()).toBe(7);
    expect(comp.toJsonValue()).toEqual({ compType: "v1", comp: 7 });
  });

  it("uses the default type when the data names none, and the default value of that comp when it has none", () => {
    expect(new NewComp({ value: { comp: "x" } as any }).children.compType.getView()).toBe("v2");
    expect(new NewComp({ value: { compType: "v1" } }).getView()).toBe(0);
  });

  it("passes a falsy value on, it is not mistaken for no value", () => {
    expect(new NewComp({ value: { compType: "v1", comp: 0 } }).getView()).toBe(0);
    expect(new NewComp({ value: { compType: "v2", comp: "" } }).getView()).toBe("");
  });

  it("falls back to a plain value comp for a type it does not know, and says so", () => {
    const warn = jest.spyOn(log, "warn").mockImplementation(() => {});
    registerRestorer(() => warn.mockRestore());

    const comp = new NewComp({ value: { compType: "gone", comp: "kept" } as any });

    expect(warn).toHaveBeenCalledWith("related Comp not found with compType: gone");
    expect(comp.children.compType.getView()).toBe("gone");
    expect(comp.getView()).toBe("kept");
  });

  it("asks a function for the comp of the type, with the type and the whole value", () => {
    const getter = jest.fn((compType: string) => (compType === "v1" ? compMap.v1 : compMap.v2));
    const GetterComp = withTypeAndChildrenAbstract(getter as any, "v2", {});

    const Final = class extends GetterComp {
      getView() {
        return (this.children.comp as any).getView();
      }
    };
    const comp = new Final({ value: { compType: "v1", comp: 3 } as any });

    expect(getter).toHaveBeenCalledWith("v1", { compType: "v1", comp: 3 });
    expect(comp.getTypeSafeView()).toBe(3);
  });

  it("says that creating the comp failed when the comp throws, naming the type", () => {
    const error = jest.spyOn(log, "error").mockImplementation(() => {});
    registerRestorer(() => error.mockRestore());
    const Broken = class {
      constructor() {
        throw new Error("construction failed");
      }
    };
    const BrokenComp = withType({ broken: Broken } as any, "broken");

    expect(() => new BrokenComp({})).toThrow(trans("globalErrorMessage.createCompFail", { comp: "broken" }));
    expect(error).toHaveBeenCalledTimes(1);
  });

  it("lets the innermost message through when a typed comp inside fails", () => {
    const error = jest.spyOn(log, "error").mockImplementation(() => {});
    registerRestorer(() => error.mockRestore());
    const Broken = class {
      constructor() {
        throw new Error("construction failed");
      }
    };
    const Inner = withType({ broken: Broken } as any, "broken");
    const Outer = withType({ inner: Inner } as any, "inner");

    expect(() => new Outer({})).toThrow(trans("globalErrorMessage.createCompFail", { comp: "broken" }));
    // the failure was logged where it happened, not again by the outer comp
    expect(error).toHaveBeenCalledTimes(1);
  });
});

describe("withType: views and preserved values", () => {
  const TextComp = new MultiCompBuilder({ text: StringControl }, (props) => props.text)
    .setPropertyViewFn((children) => <span data-testid="inner-property-view">{children.text.getView()}</span>)
    .build();
  const WithTypeComp = withType({ text: TextComp, number: valueComp<number>(0) }, "text");

  it("shows the property view of the comp of the current type", () => {
    const comp = evalAndReduce(new WithTypeComp({ value: { compType: "text", comp: { text: "hello" } } }));
    render(<>{comp.getPropertyView()}</>);
    expect(screen.getByTestId("inner-property-view")).toHaveTextContent("hello");
  });

  it("returns type and view together for subclasses", () => {
    const Sub = class extends withTypeAndChildrenAbstract(compMap, "v2", {}) {
      getView() {
        return this.children.comp.getView();
      }
      typeAndView() {
        return this.getTypeAndCompView();
      }
    };
    expect(new Sub({ value: { compType: "v1", comp: 5 } as any }).typeAndView()).toEqual({ compType: "v1", comp: 5 });
  });

  it("keeps the extra children besides the type and the comp", () => {
    const Abstract = withTypeAndChildren(compMap, "v2", { label: valueComp<string>("none") });
    const comp = new Abstract({ value: { compType: "v1", comp: 2, label: "mine" } as any });
    expect(comp.children.label.getView()).toBe("mine");
    expect(comp.getView()).toBe(2);
  });

  it("merges an object value over the preserved object value of the type it changes back to", () => {
    const ObjectComp = new MultiCompBuilder({ a: valueComp<string>("a0"), b: valueComp<string>("b0") }, (props) => props)
      .setPropertyViewFn(() => <></>)
      .build();
    const Abstract = withTypeAndChildrenAbstract({ obj: ObjectComp, other: valueComp<number>(0) }, "obj", {});
    const Final = class extends Abstract {
      getView() {
        return this.children.comp.getView();
      }
    };
    let comp = new Final({
      value: { compType: "obj", comp: { a: "a1", b: "b1" } },
      dispatch: (action) => {
        comp = comp.reduce(action);
      },
    });

    comp.dispatchChangeAndPreserveAction({ compType: "other", comp: 5 } as any);
    comp.dispatchChangeAndPreserveAction({ compType: "obj", comp: { b: "b2" } } as any);

    // the preserved value of the type provides what the new value does not name
    expect(comp.getTypeSafeView()).toEqual({ a: "a1", b: "b2" });
  });
});
