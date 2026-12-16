import { mountComp } from "test/compHarness.test.helpers";
import { executeQueryAction, routeByNameAction, triggerModuleEventAction } from "lowcoder-core";
import ModuleInputsComp from "comps/comps/moduleComp/moduleInputComp";
import ModuleEventsComp from "comps/comps/moduleComp/moduleEventComp";
import { InputTypeEnum } from "comps/comps/moduleContainerComp/ioComp/inputListItemComp";

// `moduleEventComp.tsx` is a copy of `moduleInputComp.tsx` that no file imports (COV-DEAD-020): the same behaviour is
// checked for both, so a divergence of the copy shows.
const SAVED = { amount: "{{1 + 1}}", note: "", picked: { value: "hostQuery" }, idle: { value: "" } };
const INPUTS = [
  { name: "amount", type: InputTypeEnum.Number, description: "how much" },
  { name: "note", type: InputTypeEnum.String, description: "" },
  { name: "picked", type: InputTypeEnum.Query, description: "the query" },
  { name: "idle", type: InputTypeEnum.Query, description: "" },
  { name: "mystery", type: "mystery" as InputTypeEnum, description: "" },
];

describe.each([
  ["ModuleInputsComp", ModuleInputsComp],
  ["ModuleEventsComp (unreferenced copy)", ModuleEventsComp],
])("%s", (_name, Comp) => {
  async function withInputs(inputs = INPUTS) {
    const { comp } = await mountComp(Comp as typeof ModuleInputsComp, SAVED);
    return comp().setInputs(inputs) as InstanceType<typeof ModuleInputsComp>;
  }

  it("has a child for each input whose type is known, and none before the inputs are set", async () => {
    const { comp } = await mountComp(Comp as typeof ModuleInputsComp, SAVED);
    const withChildren = await withInputs();

    expect(Object.keys(comp().getView())).toEqual([]);
    expect(Object.keys(withChildren.getView()).sort()).toEqual(["amount", "idle", "note", "picked"]);
  });

  it("keeps the values that were saved for the inputs it builds", async () => {
    const comp = await withInputs();

    expect((comp.children.amount as any).unevaledValue).toBe("{{1 + 1}}");
    expect((comp.children.picked as any).children.value.getView()).toBe("hostQuery");
  });

  it("gives an input with a value its node, a query input the name of its query, and nothing for the empty ones", async () => {
    const comp = await withInputs();

    const nodes = comp.getInputNodes();

    expect(Object.keys(nodes).sort()).toEqual(["amount", "picked"]);
    expect(nodes.picked).toBe("hostQuery");
    expect(typeof nodes.amount).toBe("object");
  });

  it("has no input nodes before the inputs are set", async () => {
    const { comp } = await mountComp(Comp as typeof ModuleInputsComp, SAVED);

    expect(comp().getInputNodes()).toEqual({});
  });

  it("routes a query run of a query input to the query of the host that it is set to", async () => {
    const comp = await withInputs();
    const run = executeQueryAction({ args: { page: 2 } });

    const routed = comp.getInputQueryExecAction(routeByNameAction("picked", run));

    expect(routed).toMatchObject({
      type: "ROUTE_BY_NAME",
      name: "hostQuery",
      action: { type: "EXECUTE_QUERY", args: { page: 2 } },
    });
  });

  it("does not route a query run of an input that is not a query, or that does not exist", async () => {
    const comp = await withInputs();
    const run = executeQueryAction({});

    expect(comp.getInputQueryExecAction(routeByNameAction("amount", run))).toBeNull();
    expect(comp.getInputQueryExecAction(routeByNameAction("unknown", run))).toBeNull();
  });

  it("does not route an action that is not a query run by name", async () => {
    const comp = await withInputs();

    expect(comp.getInputQueryExecAction(executeQueryAction({}))).toBeNull();
    expect(comp.getInputQueryExecAction(routeByNameAction("picked", triggerModuleEventAction("ev")))).toBeNull();
  });

  it("shows no property view without inputs", async () => {
    const { comp } = await mountComp(Comp as typeof ModuleInputsComp, SAVED);

    expect(comp().getPropertyView()).toBeFalsy();
  });

  it("builds a property view entry for each input that has a child, labelled with its name", async () => {
    const comp = await withInputs();

    const view = comp.getPropertyView() as unknown as unknown[];

    expect(Array.isArray(view)).toBe(true);
    expect(view.filter(Boolean)).toHaveLength(4);
  });
});
