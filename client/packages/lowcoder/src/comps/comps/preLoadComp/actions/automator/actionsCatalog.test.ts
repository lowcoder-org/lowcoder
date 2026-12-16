import { ACTIONS_CATALOG, SUPPORTED_ACTIONS } from "./actionsCatalog";

describe("ACTIONS_CATALOG", () => {
  it("lists every action once", () => {
    const names = ACTIONS_CATALOG.map((entry) => entry.action);
    expect(new Set(names).size).toBe(names.length);
    expect(names).toHaveLength(17);
  });

  it("makes SUPPORTED_ACTIONS exactly the set of catalog actions", () => {
    expect([...SUPPORTED_ACTIONS].sort()).toEqual(ACTIONS_CATALOG.map((entry) => entry.action).sort());
    expect(SUPPORTED_ACTIONS.has("delete_query")).toBe(true);
    expect(SUPPORTED_ACTIONS.has("format_disk" as never)).toBe(false);
  });

  it.each(ACTIONS_CATALOG.map((entry) => [entry.action, entry] as const))("%s has a purpose and an example of its own action that carries every required field", (_name, entry) => {
    expect(entry.purpose.length).toBeGreaterThan(10);
    expect(entry.example.action).toBe(entry.action);
    for (const field of entry.required) {
      expect(entry.example).toHaveProperty(field);
    }
  });

  it("asks for the component name wherever the action targets one component", () => {
    const targeting = ["place_component", "nest_component", "move_component", "resize_component", "delete_component", "rename_component", "align_component", "set_properties", "set_style", "add_event_handler"];
    for (const action of targeting) {
      expect(ACTIONS_CATALOG.find((entry) => entry.action === action)!.required).toContain("component_name");
    }
  });

  it("needs a query name, and nothing else, to delete a query", () => {
    expect(ACTIONS_CATALOG.find((entry) => entry.action === "delete_query")!.required).toEqual(["query_name"]);
  });

  it("needs nothing to publish", () => {
    expect(ACTIONS_CATALOG.find((entry) => entry.action === "publish_app")!.required).toEqual([]);
  });
});
