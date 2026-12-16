import { act, render, screen } from "@testing-library/react";
import { changeValueAction } from "lowcoder-core";
import { valueComp } from ".";
import { registerRestorer } from "test/teardown.test.helpers";
import { buildComp } from "test/compHarness.test.helpers";
import { MultiCompBuilder } from "./multi";
import {
  propertyOnlyComp,
  stateComp,
  stateInstance,
  valueInstance,
  withDefault,
  withPropertyViewFn,
  withViewFn,
} from "./simpleGenerators";
import { migrateOldData } from "./simpleGenerators";
import { withSimpleExposing } from "./withExposing";
import { simpleMultiComp } from "./multi";
import * as reduceContext from "comps/utils/reduceContext";

export const TestComp = (function () {
  const childrenMap = {
    cnt: valueComp<number>(1),
    str: valueComp<string>("df"),
  };

  return new MultiCompBuilder(childrenMap, (props) => {
    return props;
  })
    .setPropertyViewFn(() => null)
    .build();
})();

const NewComp = migrateOldData(TestComp, (data: any) => {
  if (typeof data === "number") {
    return {
      cnt: data + 100,
      str: "",
    };
  }
  return data;
});

test("test migrate old data", () => {
  let comp = new NewComp({ value: { cnt: 11 } });
  expect(comp.getView().cnt).toEqual(11);
  comp = new NewComp({ value: 12 } as any);
  expect(comp.getView().cnt).toEqual(112);
});

describe("propertyOnlyComp", () => {
  it("shows what the property view function renders for the current value and dispatches changes from it", () => {
    const seen: unknown[] = [];
    const PropertyOnly = propertyOnlyComp<number>((value, dispatch) => {
      seen.push(value);
      return <button onClick={() => dispatch(changeValueAction(value as number + 1, false))}>inc {String(value)}</button>;
    }, 5);
    const dispatched: unknown[] = [];
    const comp = new PropertyOnly({ value: 7, dispatch: (action) => dispatched.push(action) });

    render(<>{comp.getPropertyView()}</>);
    act(() => screen.getByText("inc 7").click());

    expect(seen).toContain(7);
    expect(dispatched).toEqual([expect.objectContaining({ value: 8 })]);
  });

  it("uses the default value when no value is given", () => {
    const PropertyOnly = propertyOnlyComp<number>(() => <></>, 5);
    expect(new PropertyOnly({}).getView()).toBe(5);
  });

  it("wraps the property view in the labelled control wrapper with propertyView()", () => {
    const PropertyOnly = propertyOnlyComp<number>((value) => <span>inner {String(value)}</span>, 5);
    render(<>{new PropertyOnly({ value: 3 }).propertyView({ label: "My label" })}</>);
    expect(screen.getByText("My label")).toBeInTheDocument();
    expect(screen.getByText("inner 3")).toBeInTheDocument();
  });
});

describe("valueComp and stateComp", () => {
  it("a value comp is persisted and has an empty property view", () => {
    const ValueComp = valueComp<string>("dflt");
    const comp = buildComp(ValueComp, "stored");
    expect(comp.getView()).toBe("stored");
    expect(comp.toJsonValue()).toBe("stored");
    const { container } = render(<>{comp.getPropertyView()}</>);
    expect(container).toBeEmptyDOMElement();
  });

  it("a state comp is not persisted: its json is always the default", () => {
    const StateComp = stateComp<string>("dflt");
    const comp = buildComp(StateComp, "runtime");
    expect(comp.getView()).toBe("runtime");
    expect(comp.toJsonValue()).toBe("dflt");
  });

  it("the change action of a state comp does not edit the dsl, the one of a value comp does", () => {
    expect(new (stateComp<number>(0))({}).changeValueAction(1).editDSL).toBe(false);
    expect(new (valueComp<number>(0))({}).changeValueAction(1).editDSL).toBe(true);
  });

  it("a state comp ignores updates while state updates are disabled by the reduce context", () => {
    const StateComp = stateComp<number>(0);
    const comp = new StateComp({ value: 1 });
    const spy = jest.spyOn(reduceContext, "getReduceContext").mockReturnValue({ disableUpdateState: true } as any);
    registerRestorer(() => spy.mockRestore());

    expect(comp.reduce(changeValueAction(2, false))).toBe(comp);

    spy.mockReturnValue({ disableUpdateState: false } as any);
    expect(comp.reduce(changeValueAction(2, false)).getView()).toBe(2);
  });

  it("instances hold the default value", () => {
    expect(valueInstance("v").getView()).toBe("v");
    expect(stateInstance(4).getView()).toBe(4);
  });
});

describe("withDefault", () => {
  const Defaulted = withDefault(valueComp<number>(0), 42);

  it("uses the default when no value is given", () => {
    expect(new Defaulted({}).getView()).toBe(42);
  });

  it("lets a given value win, even a falsy one", () => {
    expect(new Defaulted({ value: 7 }).getView()).toBe(7);
    expect(new Defaulted({ value: 0 }).getView()).toBe(0);
  });

  it("does not ignore its default when it is saved", () => {
    expect((new Defaulted({}) as any).IGNORABLE_DEFAULT_VALUE).toBeUndefined();
  });
});

describe("withViewFn and withPropertyViewFn", () => {
  it("replaces the view with a function of the comp, which may use hooks", () => {
    const WithView = withViewFn(valueComp<number>(2), (comp) => <span>value {String(comp.value)}</span>);
    render(<>{new WithView({ value: 9 }).getView()}</>);
    expect(screen.getByText("value 9")).toBeInTheDocument();
  });

  it("replaces the property view with a function of the comp", () => {
    const WithProperty = withPropertyViewFn(valueComp<number>(2), (comp) => <span>property {String(comp.getView())}</span>);
    render(<>{new WithProperty({ value: 9 }).getPropertyView()}</>);
    expect(screen.getByText("property 9")).toBeInTheDocument();
  });
});

describe("migrateOldData keeps the given dispatch", () => {
  it("passes the other parameters on to the comp", () => {
    const dispatched: unknown[] = [];
    const Migrated = migrateOldData(valueComp<number>(0), (data) => (data as number) * 2);
    const comp = new Migrated({ value: 4, dispatch: (action) => dispatched.push(action) });
    expect(comp.getView()).toBe(8);
    comp.dispatch(changeValueAction(1, false));
    expect(dispatched).toHaveLength(1);
  });
});

test("withSimpleExposing of a multi comp exposes the value the function returns", () => {
  const Exposing = withSimpleExposing(simpleMultiComp({ n: valueComp<number>(3) }), (comp) => ({ doubled: comp.children.n.getView() * 2 }));
  expect(buildComp(Exposing, { n: 3 }).exposingValues).toEqual({ doubled: 6 });
});
