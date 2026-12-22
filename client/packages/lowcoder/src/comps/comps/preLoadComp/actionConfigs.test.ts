import { actionCategories, actionRegistry, getAllActionItems } from "./actionConfigs";

const EXPECTED_ACTION_KEYS = [
  "add-components",
  "move-components",
  "delete-components",
  "resize-components",
  "rename-components",
  "nest-components",
  "configure-app-meta",
  "publish-app",
  "share-app",
  "test-all-datasources",
  "apply-global-js",
  "apply-css",
  "apply-theme",
  "set-canvas-settings",
  "set-custom-shortcuts",
  "update-dynamic-layout",
  "align-component",
  "add-event-handler",
  "apply-style",
];

const allActions = actionCategories.flatMap((category) => category.actions.map((action) => [category.key, action] as const));

describe("actionCategories", () => {
  it("groups the actions into five categories in the order of the menu", () => {
    expect(actionCategories.map((category) => [category.key, category.label])).toEqual([
      ["component-management", "Component Management"],
      ["app-configuration", "App Configuration"],
      ["layout", "Layout"],
      ["events", "Events"],
      ["styling", "Styling"],
    ]);
  });

  it("holds every action the form offers, once", () => {
    const keys = allActions.map(([, action]) => action.key);
    expect(keys.sort()).toEqual([...EXPECTED_ACTION_KEYS].sort());
    expect(new Set(keys).size).toBe(keys.length);
  });

  it.each(allActions.map(([category, action]) => [action.key, category, action] as const))("%s names its own category (%s) and can be run", (_key, category, action) => {
    expect(action.category).toBe(category);
    expect(action.label.length).toBeGreaterThan(0);
    expect(typeof action.execute).toBe("function");
  });

  it.each(allActions.filter(([, action]) => action.requiresInput).map(([, action]) => [action.key, action] as const))(
    "%s asks for input, so it has a placeholder and a validation",
    (_key, action) => {
      expect(action.inputPlaceholder).toBeTruthy();
      expect(typeof action.validation).toBe("function");
    }
  );
});

describe("actionRegistry", () => {
  it("answers every action by its key with the very action of the category", () => {
    expect(actionRegistry.size).toBe(EXPECTED_ACTION_KEYS.length);
    for (const [, action] of allActions) {
      expect(actionRegistry.get(action.key)).toBe(action);
    }
  });

  it("does not know the actions that only the Automator runs", () => {
    expect(actionRegistry.has("delete-query")).toBe(false);
    expect(actionRegistry.has("configure-components")).toBe(false);
    expect(actionRegistry.get("no-such-action")).toBeUndefined();
  });
});

describe("getAllActionItems", () => {
  const items = getAllActionItems() as any[];

  it("offers a submenu for a category with several actions, keyed by the category", () => {
    const management = items.find((item) => item.key === "category-component-management");
    expect(management.label).toBe("Component Management");
    expect(management.children.map((child: any) => child.key)).toEqual(actionCategories[0].actions.map((action) => action.key));
    expect(management.children.map((child: any) => child.label)).toEqual(actionCategories[0].actions.map((action) => action.label));
  });

  it("offers the single action of a one-action category directly, under the label of the action", () => {
    expect(items.find((item) => item.key === "add-event-handler")).toEqual({ label: "Add event handler", key: "add-event-handler" });
    expect(items.find((item) => item.key === "apply-style")).toEqual({ label: "Apply style to component", key: "apply-style" });
    expect(items.find((item) => item.key === "category-events")).toBeUndefined();
  });

  it("has one entry per category, in menu order", () => {
    expect(items.map((item) => item.key)).toEqual([
      "category-component-management",
      "category-app-configuration",
      "category-layout",
      "add-event-handler",
      "apply-style",
    ]);
  });
});
