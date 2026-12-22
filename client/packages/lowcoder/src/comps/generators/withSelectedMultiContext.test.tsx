import { render, screen } from "@testing-library/react";
import { NumberControl, StringControl } from "comps/controls/codeControl";
import { evalAndReduce } from "comps/utils";
import { changeValueAction, customAction, wrapChildAction } from "lowcoder-core";
import { registerRestorer } from "test/teardown.test.helpers";
import { MultiCompBuilder } from "./multi";
import { MAP_KEY, COMP_KEY } from "./withMultiContext";
import { withSelectedMultiContext } from "./withSelectedMultiContext";

const TestComp = new MultiCompBuilder(
  {
    v1: StringControl,
    v2: NumberControl,
  },
  (props) => props
)
  .setPropertyViewFn((children) => <div data-testid="property-view">{children.v1.getView()}</div>)
  .build();

const testData = {
  value: {
    v1: "v1: {{a + 1}}",
    v2: "{{a + 2}}",
  },
};

const SelectedComp = withSelectedMultiContext(TestComp);

/** A comp that applies the actions it dispatches, as a container does. */
function liveComp() {
  let comp = new SelectedComp({
    dispatch: (action) => {
      comp = evalAndReduce(comp.reduce(action));
    },
    ...testData,
  });
  comp = evalAndReduce(comp);
  return { current: () => comp };
}

const select = (t: ReturnType<typeof liveComp>, selection: string, params?: Record<string, unknown>) =>
  t.current().dispatch(SelectedComp.setSelectionAction(selection, params));

const viewOf = (comp: { getView: () => any }) => comp.getView();

describe("withSelectedMultiContext: the selection", () => {
  it("selects the key 0 first and answers with the template comp while no row has been viewed", () => {
    const t = liveComp();
    expect(t.current().getSelection()).toBe("0");
    expect(t.current().getSelectedComp()).toBe(t.current().getOriginalComp());
  });

  it("the selected comp is the comp of the selected row, built from the parameters of the row", () => {
    const t = liveComp();
    t.current().getView()({ a: 1 }, "0");
    t.current().getView()({ a: 10 }, "1");

    const first = viewOf(t.current().getSelectedComp().getComp());
    expect(first.v1).toBe("v1: 2");
    expect(first.v2).toBe(3);

    select(t, "1");

    expect(t.current().getSelection()).toBe("1");
    const second = viewOf(t.current().getSelectedComp().getComp());
    expect(second.v1).toBe("v1: 11");
    expect(second.v2).toBe(12);
  });

  it("selecting a row with its parameters stores them, so the row can be selected before it has been viewed", () => {
    const t = liveComp();

    select(t, "5", { a: 100 });

    expect(t.current().getSelection()).toBe("5");
    expect(t.current().getCachedParams("5")).toEqual({ a: 100 });
    expect(viewOf(t.current().getSelectedComp().getComp()).v2).toBe(102);
    // the template follows the selected row
    expect((t.current().getOriginalComp().getParams() as any).a).toBe(100);
  });

  it("selecting a row with other parameters than the one it has replaces them", () => {
    const t = liveComp();
    select(t, "5", { a: 100 });

    select(t, "5", { a: 200 });

    expect(t.current().getCachedParams("5")).toEqual({ a: 200 });
    expect(viewOf(t.current().getSelectedComp().getComp()).v2).toBe(202);
  });

  it("selecting the same row with equal parameters changes nothing", () => {
    const t = liveComp();
    select(t, "5", { a: 100 });
    const before = t.current();

    select(t, "5", { a: 100 });

    expect(t.current()).toBe(before);
  });

  it("selecting a row without parameters keeps the parameters that are known for it", () => {
    const t = liveComp();
    t.current().getView()({ a: 7 }, "2");

    select(t, "2");

    expect(t.current().getSelection()).toBe("2");
    expect(viewOf(t.current().getSelectedComp().getComp()).v2).toBe(9);
  });

  it("selecting an unknown row without parameters selects it, and the template stays the selected comp", () => {
    const t = liveComp();

    select(t, "9");

    expect(t.current().getSelection()).toBe("9");
    expect(t.current().getSelectedComp()).toBe(t.current().getOriginalComp());
  });

  it("an action of the selected comp reaches the comp of the selected row", () => {
    const t = liveComp();
    t.current().getView()({ a: 1 }, "0");
    t.current().getView()({ a: 10 }, "1");
    select(t, "1");

    const selected = t.current().getSelectedComp().getComp();
    // a change that is not part of the dsl, as typing in a view does
    selected.dispatch(wrapChildAction("v2", changeValueAction("{{a + 5}}", false)));

    expect(viewOf(t.current().getSelectedComp().getComp()).v2).toBe(15);
    // the other row is not touched
    expect(viewOf(t.current().getView()({ a: 1 }, "0")).v2).toBe(3);
  });
});

describe("withSelectedMultiContext: edits that belong to the dsl", () => {
  it("an edit of the selected comp is applied to the template and to every row", () => {
    const t = liveComp();
    t.current().getView()({ a: 1 }, "0");
    t.current().getView()({ a: 10 }, "1");
    select(t, "1");
    // a row has its own state first, so that the edit has something to overwrite
    t.current().getSelectedComp().getComp().dispatch(wrapChildAction("v2", changeValueAction("{{a + 5}}", false)));

    t.current().getSelectedComp().getComp().dispatch(wrapChildAction("v2", changeValueAction("{{a + 7}}", true)));

    expect(((t.current().getOriginalComp().getComp() as any).children.v2.toJsonValue())).toBe("{{a + 7}}");
    expect(viewOf(t.current().getSelectedComp().getComp()).v2).toBe(17);
  });

  it("an edit that is not addressed to the selected comp does not use the selection shortcut", () => {
    const t = liveComp();

    t.current().dispatch(wrapChildAction(COMP_KEY, wrapChildAction("comp", wrapChildAction("v1", changeValueAction("edited", true)))));

    expect(((t.current().getOriginalComp().getComp() as any).children.v1.toJsonValue())).toBe("edited");
  });
});

describe("withSelectedMultiContext: ready actions of lazily loaded comps", () => {
  /** What the comp broadcasts to every row and the template: the static `forEachAction` of the multi context it extends. */
  function spyOnBroadcast() {
    const multiContext = Object.getPrototypeOf(SelectedComp) as { forEachAction: (action: any) => unknown };
    const spy = jest.spyOn(multiContext, "forEachAction");
    registerRestorer(() => spy.mockRestore());
    return spy;
  }

  const readyAction = (type: string, path: string[]) =>
    ({ ...customAction({ type } as any, false), path }) as any;

  it.each(["LazyCompReady", "RemoteCompReady", "moduleReady"])(
    "a %s action for the selected row is broadcast, with the path of the selection removed",
    (type) => {
      const t = liveComp();
      t.current().getView()({ a: 1 }, "0");
      const broadcast = spyOnBroadcast();

      t.current().dispatch(readyAction(type, [MAP_KEY, "SELECTED", "x"]));

      expect(broadcast).toHaveBeenCalledTimes(1);
      const [sent] = broadcast.mock.calls[0];
      expect(sent.value.type).toBe(type);
      expect(sent.path).toEqual(["x"]);
    }
  );

  it("a moduleReady action addressed to the number of the selected row is broadcast too (modules inside a list view)", () => {
    const t = liveComp();
    t.current().getView()({ a: 1 }, "0");
    const broadcast = spyOnBroadcast();

    t.current().dispatch(readyAction("moduleReady", [MAP_KEY, "0"]));

    expect(broadcast).toHaveBeenCalledTimes(1);
  });

  it.each([
    { label: "a moduleReady action for a row that is not selected", type: "moduleReady", path: [MAP_KEY, "1"] },
    { label: "a LazyCompReady action for a row number", type: "LazyCompReady", path: [MAP_KEY, "0"] },
    { label: "a RemoteCompReady action for a row that is not selected", type: "RemoteCompReady", path: [MAP_KEY, "1"] },
  ])("$label is left to the multi context, not broadcast", ({ type, path }) => {
    const t = liveComp();
    t.current().getView()({ a: 1 }, "0");
    t.current().getView()({ a: 2 }, "1");
    const broadcast = spyOnBroadcast();

    t.current().dispatch(readyAction(type, path));

    expect(broadcast).not.toHaveBeenCalled();
    expect(t.current().getSelection()).toBe("0");
  });

  it("an edit of the dsl for the selected row is broadcast too", () => {
    const t = liveComp();
    t.current().getView()({ a: 1 }, "0");
    const broadcast = spyOnBroadcast();

    t.current().dispatch({ ...changeValueAction("x", true), path: [MAP_KEY, "SELECTED"] } as any);

    expect(broadcast).toHaveBeenCalledTimes(1);
  });
});

describe("withSelectedMultiContext: property view", () => {
  it("shows the property view of the selected comp", () => {
    const t = liveComp();
    select(t, "3", { a: 40 });

    render(<>{t.current().getPropertyView()}</>);

    expect(screen.getByTestId("property-view")).toHaveTextContent("v1: 41");
  });
});
