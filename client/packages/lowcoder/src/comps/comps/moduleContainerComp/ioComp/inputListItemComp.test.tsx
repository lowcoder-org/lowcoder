import { buildComp, mountComp } from "test/compHarness.test.helpers";
import { waitFor } from "@testing-library/react";
import { Section } from "lowcoder-design";
import { renderEditorPanel } from "test/modulesNav/modulesNav.test.helpers";
import { CompActionTypes, customAction, executeQueryAction, FunctionNode, routeByNameAction } from "lowcoder-core";
import InputListItemComp, { getInputOptionLabel, InputTypeEnum } from "comps/comps/moduleContainerComp/ioComp/inputListItemComp";
import { reduceInContext } from "comps/utils/reduceContext";
import { trans } from "i18n";

const QUERY_NAME = "testQuery1";
const itemOf = (type: string, extra: object = {}) => ({
  name: "in1",
  description: "the input",
  type,
  defaultValue: { compType: type, comp: type === "string" ? "fallback" : undefined },
  test: { compType: type, comp: type === "string" ? "typed" : undefined },
  ...extra,
});




/** The item with a recording dispatch, reduced inside the given reduce context (the module is read-only when it is an instance). */
function withSpyDispatch(value: object, readOnly = false) {
  const dispatch = jest.fn();
  const comp = new InputListItemComp({ dispatch, value: value as any });
  const reduce = (action: any) => reduceInContext({ readOnly }, () => comp.reduce(action)) as InstanceType<typeof InputListItemComp>;
  return { comp, dispatch, reduce };
}

describe("getInputOptionLabel", () => {
  it("gives the label of each input type and the type itself for an unknown one", () => {
    expect(getInputOptionLabel(InputTypeEnum.String)).toBe(trans("module.string"));
    expect(getInputOptionLabel(InputTypeEnum.Query)).toBe(trans("module.query"));
    expect(getInputOptionLabel("mystery" as InputTypeEnum)).toBe("mystery");
  });
});

describe("InputListItemComp method config", () => {
  it("offers a run method for a query input only", () => {
    const query = buildComp(InputListItemComp, itemOf("query"));
    const string = buildComp(InputListItemComp, itemOf("string"));

    expect(query.getMethodConfig()).toEqual([{ name: "run", description: "", params: [] }]);
    expect(string.getMethodConfig()).toEqual([]);
  });
});

describe("InputListItemComp query name", () => {
  it("is empty for an input that is not a query", () => {
    expect(buildComp(InputListItemComp, itemOf("string")).getQueryName()).toBe("");
  });

  it("is the query chosen in the test value while editing, and the input name once the module is an instance", () => {
    const value = itemOf("query", { test: { compType: "query", comp: { value: QUERY_NAME } } });
    const editing = withSpyDispatch(value, false).reduce(customAction({ type: "noop" }, false));
    const instance = withSpyDispatch(value, true).reduce(customAction({ type: "noop" }, false));

    expect(editing.readOnly).toBe(false);
    expect(editing.getQueryName()).toBe(QUERY_NAME);
    expect(instance.readOnly).toBe(true);
    expect(instance.getQueryName()).toBe("in1");
  });
});

describe("InputListItemComp running the query", () => {
  const queryItem = itemOf("query", { test: { compType: "query", comp: { value: QUERY_NAME } } });

  it("routes an execute-query action to the chosen query", () => {
    const { reduce, dispatch } = withSpyDispatch(queryItem);

    reduce(executeQueryAction({ args: { id: 1 } }));

    expect(dispatch).toHaveBeenCalledTimes(1);
    expect(dispatch.mock.calls[0][0]).toEqual(routeByNameAction(QUERY_NAME, executeQueryAction({ args: undefined })));
  });

  it("runs the query with the first parameter of the run method", () => {
    const { reduce, dispatch } = withSpyDispatch(queryItem);

    reduce(customAction({ type: "execute", methodName: "run", params: [{ id: 7 }] }, false));

    expect(dispatch).toHaveBeenCalledTimes(1);
    const routed = dispatch.mock.calls[0][0];
    expect(routed.type).toBe(CompActionTypes.ROUTE_BY_NAME);
    expect(routed.name).toBe(QUERY_NAME);
    expect(routed.action.args).toEqual({ id: 7 });
  });

  it("ignores a method other than run, and a run on an input that is not a query", () => {
    const query = withSpyDispatch(queryItem);
    const string = withSpyDispatch(itemOf("string"));

    query.reduce(customAction({ type: "execute", methodName: "other", params: [] }, false));
    string.reduce(customAction({ type: "execute", methodName: "run", params: [] }, false));

    expect(query.dispatch).not.toHaveBeenCalled();
    expect(string.dispatch).not.toHaveBeenCalled();
  });

  it("does nothing when no query is chosen", () => {
    const { reduce, dispatch } = withSpyDispatch(itemOf("query"));

    reduce(executeQueryAction({}));

    expect(dispatch).not.toHaveBeenCalled();
  });
});

describe("InputListItemComp exposed value", () => {
  // The value is read from the exposing node: the comp is reduced inside the reduce context a real module has, because the
  // container evaluates it again outside of that context (which resets `readOnly`).
  const noop = customAction({ type: "noop" }, false);
  const reduced = (value: object, readOnly: boolean) => withSpyDispatch(value, readOnly).reduce(noop);
  const valueOf = (value: object, readOnly: boolean) => {
    const comp = reduced(value, readOnly);
    return { comp, value: (comp.exposingNode() as any).evaluate().value };
  };

  it("is the test value while editing when one is typed", () => {
    expect(valueOf(itemOf("string"), false).value).toBe("typed");
  });

  it("is the default value while editing when no test value is typed", () => {
    expect(valueOf(itemOf("string", { test: { compType: "string", comp: "" } }), false).value).toBe("fallback");
  });

  it("is the default value once the module is an instance, whatever the test value is", () => {
    const { comp, value } = valueOf(itemOf("string"), true);

    expect(comp.readOnly).toBe(true);
    expect(value).toBe("fallback");
  });

  it("is the chosen query while editing, and the plain default without one or in an instance", () => {
    const chosen = { test: { compType: "query", comp: { value: QUERY_NAME } } };

    expect(reduced(itemOf("query", chosen), false).exposingNode()).toBeInstanceOf(FunctionNode);
    expect(reduced(itemOf("query"), false).exposingNode()).not.toBeInstanceOf(FunctionNode);
    expect(reduced(itemOf("query", chosen), true).exposingNode()).not.toBeInstanceOf(FunctionNode);
  });
});

describe("InputListItemComp test view", () => {
  it("makes the test and the default value follow the input type", async () => {
    const { mounted } = await renderEditorPanel(InputListItemComp, { name: "in1", type: "number" }, (comp) => (
      <Section name="Test">{comp.getTestView()}</Section>
    ));

    await waitFor(() => expect(mounted.comp().children.test.children.compType.getView()).toBe("number"));
    expect(mounted.comp().children.defaultValue.children.compType.getView()).toBe("number");
  });

  it("leaves the test value alone when it already has the type of the input", async () => {
    const { mounted } = await renderEditorPanel(InputListItemComp, itemOf("string"), (comp) => (
      <Section name="Test">{comp.getTestView()}</Section>
    ));

    expect(mounted.comp().children.test.children.compType.getView()).toBe("string");
    expect((mounted.comp().children.test.children.comp as any).unevaledValue).toBe("typed");
  });
});
