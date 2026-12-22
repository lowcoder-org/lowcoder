import { ACTIONS_CATALOG } from "./actionsCatalog";
import { buildToolDefinitions, TOOL_NAME } from "./toolDefinitions";

const COMPONENT_TYPES = ["text", "button"];

/** The schema of one action item inside the single tool's `actions` array. */
function itemSchema(componentTypes?: string[]) {
  const [tool] = buildToolDefinitions(componentTypes);
  const parameters = tool.function.parameters as any;
  return parameters.properties.actions.items as { properties: Record<string, any>; required: string[] };
}

describe("buildToolDefinitions", () => {
  it("offers exactly one function tool, named like TOOL_NAME", () => {
    const tools = buildToolDefinitions();
    expect(tools).toHaveLength(1);
    expect(tools[0].type).toBe("function");
    expect(tools[0].function.name).toBe("execute_automator_actions");
    expect(TOOL_NAME).toBe(tools[0].function.name);
  });

  it("requires an explanation and a list of actions, and each action needs its name", () => {
    const parameters = buildToolDefinitions()[0].function.parameters as any;
    expect(parameters.type).toBe("object");
    expect(parameters.required).toEqual(["explanation", "actions"]);
    expect(parameters.properties.actions.type).toBe("array");
    expect(itemSchema().required).toEqual(["action"]);
  });

  it("restricts the action name to the actions of the catalog, in catalog order", () => {
    expect(itemSchema().properties.action.enum).toEqual(ACTIONS_CATALOG.map((entry) => entry.action));
  });

  it("describes every catalog action with its purpose in the tool description", () => {
    const { description } = buildToolDefinitions()[0].function;
    for (const entry of ACTIONS_CATALOG) {
      expect(description).toContain(`  - ${entry.action}: ${entry.purpose}`);
    }
    expect(description).toContain("Do NOT call this tool when you need clarification");
  });

  it("restricts the component type to the given types", () => {
    expect(itemSchema(COMPONENT_TYPES).properties.component.enum).toEqual(COMPONENT_TYPES);
  });

  it.each([
    ["no types", undefined],
    ["an empty list of types", []],
  ])("leaves the component type open for %s", (_label, types) => {
    expect(itemSchema(types as string[] | undefined).properties.component).not.toHaveProperty("enum");
    expect(itemSchema(types as string[] | undefined).properties.component.type).toBe("string");
  });

  it("declares the payload fields the executors read", () => {
    expect(Object.keys(itemSchema().properties).sort()).toEqual(
      ["action", "action_parameters", "component", "component_name", "layout", "parent_component_name", "query_name"].sort()
    );
    expect(Object.keys(itemSchema().properties.layout.properties)).toEqual(["x", "y", "w", "h"]);
  });
});
