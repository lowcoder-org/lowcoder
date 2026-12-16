import { act } from "@testing-library/react";
import { uiCompRegistry } from "comps/uiCompRegistry";
import { MountedAppRoot } from "test/compHarness.test.helpers";
import { registerRestorer } from "test/teardown.test.helpers";
import type { ActionExecuteParams } from "../types";
import {
  addComponentAction,
  deleteComponentAction,
  moveComponentAction,
  nestComponentAction,
  renameComponentAction,
  resizeComponentAction,
} from "./componentManagement";
import {
  APP_DSL,
  BUTTON_ID,
  BUTTON_LAYOUT,
  BUTTON_NAME,
  CONTAINER_ID,
  CONTAINER_NAME,
  EMPTY_PAGE_DSL,
  executeParams,
  INNER_ID,
  INNER_LAYOUT,
  INNER_NAME,
  MessageSpies,
  mountEditor,
  pageItems,
  pageLayout,
  ROOT_TEXT_ID,
  ROOT_TEXT_LAYOUT,
  ROOT_TEXT_NAME,
  SECOND_TEXT_ID,
  SECOND_TEXT_LAYOUT,
  SECOND_TEXT_NAME,
  spyOnConsole,
  spyOnMessages,
  uiCompNames,
} from "../preLoadFixtures.test.helpers";

const TEXT_TYPE = "text";
const MODAL_TYPE = "modal";
const NEW_NAME = "heading";
const NEW_TEXT = "Added by the action";
const REQUIRED_PAIR_ERROR = "Component and editor state are required";
const NEST_REQUIRED_ERROR = "Parent component, child component, and editor state are required";
const BODY_PATH = `${CONTAINER_NAME}.container.body.0.view`;
const UNKNOWN_COMP_TYPE = "notARegisteredComp";

let messages: MessageSpies;
let consoleError: jest.SpyInstance;
let app: MountedAppRoot;

/** The `{ layout, items }` of the container body that holds `inner1`, read from the DSL of the whole app. */
function innerView() {
  const dsl = app.root().toJsonValue() as any;
  // an emptied grid serialises without its `items` key
  const view = dsl.ui.items[CONTAINER_ID].comp.container.body["0"].view;
  return { layout: view.layout ?? {}, items: view.items ?? {} } as { layout: Record<string, any>; items: Record<string, any> };
}

function pageDsl() {
  return (app.root().toJsonValue() as any).ui as { layout: Record<string, any>; items: Record<string, any> };
}

function keyOfPageItem(name: string) {
  return Object.entries(pageDsl().items).find(([, item]: any) => item.name === name)?.[0];
}

beforeEach(async () => {
  messages = spyOnMessages();
  [consoleError] = spyOnConsole("error");
  app = await mountEditor();
});

describe("addComponentAction", () => {
  it("is the registered 'add-components' action that asks for a component and no input", () => {
    expect(addComponentAction).toMatchObject({
      key: "add-components",
      requiresComponentSelection: true,
      requiresInput: false,
    });
  });

  it.each([
    ["no component selected", { selectedComponent: null }, true],
    ["no editor state", { selectedComponent: TEXT_TYPE }, false],
  ])("reports %s and changes nothing", async (_label, overrides, withEditor) => {
    const params = executeParams(withEditor ? app.editorState() : undefined, { actionPayload: {}, ...overrides });
    const before = JSON.stringify(app.root().toJsonValue());
    await addComponentAction.execute(params);
    expect(params.onError).toHaveBeenCalledWith(REQUIRED_PAIR_ERROR);
    expect(messages.error).toHaveBeenCalledWith(REQUIRED_PAIR_ERROR);
    expect(JSON.stringify(app.root().toJsonValue())).toBe(before);
  });

  it("places a widget on the grid with the manifest size, the given name and properties, and selects it", async () => {
    const params = executeParams(app.editorState(), {
      selectedComponent: TEXT_TYPE,
      actionPayload: { component_name: NEW_NAME, action_parameters: { text: NEW_TEXT } },
    });
    await addComponentAction.execute(params);

    const key = keyOfPageItem(NEW_NAME)!;
    expect(key).toBeDefined();
    const dsl = pageDsl();
    expect(dsl.items[key]).toMatchObject({ compType: TEXT_TYPE, name: NEW_NAME, comp: { text: NEW_TEXT } });
    expect(dsl.layout[key]).toMatchObject({ i: key, x: 0, y: 0, w: uiCompRegistry.text.layoutInfo!.w, h: uiCompRegistry.text.layoutInfo!.h });
    expect([...app.editorState().selectedCompNames]).toEqual([NEW_NAME]);
    expect(messages.success).toHaveBeenCalledWith(`Component "${uiCompRegistry.text.name}" added successfully!`);
    expect(params.onError).not.toHaveBeenCalled();
  });

  it("puts the new widget before the existing ones: its pos is one below the smallest pos (0 in the fixture)", async () => {
    expect(Math.min(...Object.values(APP_DSL.ui.layout).map((item) => item.pos))).toBe(0);
    await addComponentAction.execute(executeParams(app.editorState(), { selectedComponent: TEXT_TYPE, actionPayload: { component_name: NEW_NAME } }));
    expect(pageDsl().layout[keyOfPageItem(NEW_NAME)!].pos).toBe(-1);
  });

  it("starts at pos 0 on an empty page and generates the next free name when none is given", async () => {
    app = await mountEditor(EMPTY_PAGE_DSL);
    await addComponentAction.execute(executeParams(app.editorState(), { selectedComponent: TEXT_TYPE, actionPayload: {} }));
    const key = Object.keys(pageDsl().items)[0];
    expect(pageDsl().items[key].name).toBe("text1");
    expect(pageDsl().layout[key].pos).toBe(0);
    await addComponentAction.execute(executeParams(app.editorState(), { selectedComponent: TEXT_TYPE, actionPayload: {} }));
    expect(uiCompNames(app)).toEqual(expect.arrayContaining(["text1", "text2"]));
  });

  it("lets the payload layout override the manifest position and size", async () => {
    await addComponentAction.execute(
      executeParams(app.editorState(), {
        selectedComponent: TEXT_TYPE,
        actionPayload: { component_name: NEW_NAME, layout: { x: 3, y: 7, w: 2, h: 3 } },
      })
    );
    expect(pageDsl().layout[keyOfPageItem(NEW_NAME)!]).toMatchObject({ x: 3, y: 7, w: 2, h: 3 });
  });

  it("fills the default data of the manifest, under the payload properties", async () => {
    await addComponentAction.execute(
      executeParams(app.editorState(), { selectedComponent: "container", actionPayload: { component_name: "box" } })
    );
    const box = pageDsl().items[keyOfPageItem("box")!];
    expect(box.compType).toBe("container");
    // the default data of a container holds a title text in its header
    expect(uiCompNames(app).some((name) => name.startsWith("containerTitle"))).toBe(true);
    expect(JSON.stringify(box.comp.container.header)).toContain("containerTitle");
  });

  it("stays quiet on success when the batch runner asks for it, but still selects the widget", async () => {
    await addComponentAction.execute(
      executeParams(app.editorState(), { selectedComponent: TEXT_TYPE, actionPayload: { component_name: NEW_NAME }, suppressSuccessNotifications: true })
    );
    expect(messages.success).not.toHaveBeenCalled();
    expect([...app.editorState().selectedCompNames]).toEqual([NEW_NAME]);
  });

  it("adds a hook of category ui (modal) to the hooks list, not to the grid", async () => {
    const gridBefore = JSON.stringify(pageDsl());
    await addComponentAction.execute(executeParams(app.editorState(), { selectedComponent: MODAL_TYPE, actionPayload: {} }));
    expect(app.editorState().hooksCompInfoList().map((info) => info.name)).toContain("modal1");
    expect(JSON.stringify(pageDsl())).toBe(gridBefore);
    await addComponentAction.execute(executeParams(app.editorState(), { selectedComponent: MODAL_TYPE, actionPayload: { component_name: "myModal" } }));
    expect(app.editorState().hooksCompInfoList().map((info) => info.name)).toContain("myModal");
  });

  it.each([
    ["no container", { getComp: () => undefined }, "No container available to add component"],
    ["no grid container", { getComp: () => ({ realSimpleContainer: () => undefined }) }, "No grid container available"],
  ])("reports %s of the page", async (_label, uiComp, expected) => {
    const editorState = { getUIComp: () => uiComp, getNameGenerator: () => ({ genItemName: () => "x" }) };
    const params = executeParams(editorState, { selectedComponent: TEXT_TYPE, actionPayload: {} });
    await addComponentAction.execute(params);
    expect(params.onError).toHaveBeenCalledWith(expected);
    expect(messages.error).toHaveBeenCalledWith(expected);
  });

  it("reports a generic failure when the grid rejects the dispatch", async () => {
    const container = app.root().children.ui.getComp()!.realSimpleContainer()!;
    const failure = new Error("dispatch rejected");
    const editorState = {
      ...app.editorState(),
      getUIComp: () => ({ getComp: () => ({ realSimpleContainer: () => ({ children: container.children, dispatch: () => { throw failure; } }) }) }),
      getNameGenerator: () => app.editorState().getNameGenerator(),
    };
    const params = executeParams(editorState, { selectedComponent: TEXT_TYPE, actionPayload: { component_name: NEW_NAME } });
    await addComponentAction.execute(params);
    expect(consoleError).toHaveBeenCalledWith("Error adding component:", failure);
    expect(params.onError).toHaveBeenCalledWith("Failed to add component. Please try again.");
  });

  // COV-DEF-176: adding a component type that is not registered reports success and selects a component that does not exist (plans/coverage-defects.md)
  describe("an unregistered component type", () => {
    let params: ReturnType<typeof executeParams>;
    let registeredWhenSubmitted: boolean;
    beforeEach(async () => {
      registeredWhenSubmitted = Object.prototype.hasOwnProperty.call(uiCompRegistry, UNKNOWN_COMP_TYPE);
      params = executeParams(app.editorState(), { selectedComponent: UNKNOWN_COMP_TYPE, actionPayload: { component_name: NEW_NAME } });
      await addComponentAction.execute(params);
    });

    it("was unknown to the registry when submitted and leaves the page unchanged (fix-agnostic precondition of COV-DEF-176)", () => {
      expect(registeredWhenSubmitted).toBe(false);
      expect(uiCompNames(app)).not.toContain(NEW_NAME);
      expect(Object.keys(pageDsl().items).sort()).toEqual(Object.keys(APP_DSL.ui.items).sort());
    });

    it.failing("COV-DEF-176 reports an error instead of a success, and selects nothing, for a component that was not added", () => {
      expect(messages.success).not.toHaveBeenCalled();
      expect(params.onError).toHaveBeenCalled();
      expect([...app.editorState().selectedCompNames]).not.toContain(NEW_NAME);
    });
  });
});

describe("nestComponentAction", () => {
  const nest = (overrides: Record<string, unknown> = {}, payload: Record<string, unknown> = {}) =>
    executeParams(app.editorState(), {
      selectedComponent: TEXT_TYPE,
      actionPayload: { parent_component_name: BODY_PATH, component_name: NEW_NAME, ...payload },
      ...overrides,
    });
  const nestOverrides = (overrides: Record<string, unknown>) => () => nest(overrides);

  it("is the registered 'nest-components' action", () => {
    expect(nestComponentAction).toMatchObject({ key: "nest-components", isNested: true, requiresEditorComponentSelection: true });
  });

  it.each([
    ["no parent", nestOverrides({ actionPayload: { component_name: NEW_NAME } })],
    ["no child type", nestOverrides({ selectedComponent: null })],
    ["no editor state", nestOverrides({ editorState: undefined })],
  ])("reports %s", async (_label, build) => {
    const params = build();
    await nestComponentAction.execute(params);
    expect(params.onError).toHaveBeenCalledWith(NEST_REQUIRED_ERROR);
    expect(Object.keys(innerView().items)).toEqual([INNER_ID]);
  });

  it("puts a new widget into the body of the container, after the existing items, and selects it", async () => {
    const params = nest();
    await nestComponentAction.execute(params);

    const view = innerView();
    const key = Object.keys(view.items).find((k) => view.items[k].name === NEW_NAME)!;
    expect(key).toBeDefined();
    expect(view.items[key].compType).toBe(TEXT_TYPE);
    expect(view.layout[key]).toMatchObject({ x: 0, y: 0, w: uiCompRegistry.text.layoutInfo!.w, h: uiCompRegistry.text.layoutInfo!.h, pos: INNER_LAYOUT.pos + 1 });
    expect(view.layout[INNER_ID]).toEqual(expect.objectContaining(INNER_LAYOUT));
    expect(keyOfPageItem(NEW_NAME)).toBeUndefined();
    expect([...app.editorState().selectedCompNames]).toEqual([NEW_NAME]);
    expect(messages.success).toHaveBeenCalledWith(`Component "${uiCompRegistry.text.name}" nested in "${BODY_PATH}" successfully!`);
    expect(params.onError).not.toHaveBeenCalled();
  });

  it("applies the payload layout and properties, generates a name when none is given, and can stay quiet", async () => {
    await nestComponentAction.execute(
      nest({ suppressSuccessNotifications: true }, { component_name: undefined, layout: { x: 2, w: 3 }, action_parameters: { text: NEW_TEXT } })
    );
    const view = innerView();
    const created = Object.entries(view.items).find(([key]) => key !== INNER_ID)!;
    expect(created[1].name).toBe("text3");
    expect(created[1].comp.text).toBe(NEW_TEXT);
    expect(view.layout[created[0]]).toMatchObject({ x: 2, w: 3 });
    expect(messages.success).not.toHaveBeenCalled();
  });

  it("uses the default data of the manifest when the manifest is lazily loaded", async () => {
    uiCompRegistry.container = {
      ...uiCompRegistry.container,
      lazyLoad: true,
      defaultDataFnName: "defaultContainerData",
      defaultDataFnPath: "comps/containerComp/containerComp",
    } as any;
    await nestComponentAction.execute(nest({ selectedComponent: "container" }, { component_name: "innerBox" }));
    const view = innerView();
    const box = Object.values(view.items).find((item: any) => item.name === "innerBox") as any;
    expect(box.compType).toBe("container");
    expect(JSON.stringify(box.comp)).toContain("containerTitle");
  });

  it("reports an unknown parent", async () => {
    const params = nest({}, { parent_component_name: "ghost.container" });
    await nestComponentAction.execute(params);
    expect(params.onError).toHaveBeenCalledWith('Parent component "ghost.container" not found in items');
  });

  it("reports a parent that is not a container", async () => {
    const params = nest({}, { parent_component_name: ROOT_TEXT_NAME });
    await nestComponentAction.execute(params);
    expect(params.onError).toHaveBeenCalledWith(`Component "${ROOT_TEXT_NAME}" is not a container and cannot nest components`);
    expect(Object.keys(innerView().items)).toEqual([INNER_ID]);
  });

  it("reports a path that does not lead to a container", async () => {
    const params = nest({}, { parent_component_name: `${CONTAINER_NAME}.missing` });
    await nestComponentAction.execute(params);
    expect(params.onError).toHaveBeenCalledWith(`Container "${CONTAINER_NAME}.missing" cannot accept nested components`);
  });

  it("reports a path that runs through a missing node as a generic failure", async () => {
    const params = nest({}, { parent_component_name: `${CONTAINER_NAME}.missing.deeper` });
    await nestComponentAction.execute(params);
    expect(consoleError).toHaveBeenCalledWith("Error nesting component:", expect.any(TypeError));
    expect(params.onError).toHaveBeenCalledWith("Failed to nest component. Please try again.");
  });

  it("reports a container node that holds no grid", async () => {
    const params = nest({}, { parent_component_name: `${CONTAINER_NAME}.container.header.layout` });
    await nestComponentAction.execute(params);
    expect(params.onError).toHaveBeenCalled();
    expect(Object.keys(innerView().items)).toEqual([INNER_ID]);
  });

  it("resolves the body list of a container through its first view", async () => {
    const params = nest({}, { parent_component_name: `${CONTAINER_NAME}.container.body` });
    await nestComponentAction.execute(params);
    expect(Object.values(innerView().items).map((item: any) => item.name)).toContain(NEW_NAME);
  });
});

describe("deleteComponentAction", () => {
  const remove = (name: string | undefined, extra: Record<string, unknown> = {}) =>
    executeParams(app.editorState(), { actionPayload: { component_name: name }, ...extra });

  it("is the registered 'delete-components' action", () => {
    expect(deleteComponentAction.key).toBe("delete-components");
  });

  it.each([
    ["no name", undefined, true],
    ["no editor state", ROOT_TEXT_NAME, false],
  ])("reports %s", async (_label, name, withEditor) => {
    const params = executeParams(withEditor ? app.editorState() : undefined, { actionPayload: { component_name: name } });
    await deleteComponentAction.execute(params);
    expect(params.onError).toHaveBeenCalledWith(REQUIRED_PAIR_ERROR);
  });

  it("removes a widget of the page from the items and the layout and clears the selection", async () => {
    app.editorState().setSelectedCompNames(new Set([ROOT_TEXT_NAME]));
    const params = remove(ROOT_TEXT_NAME);
    await deleteComponentAction.execute(params);
    expect(pageDsl().items[ROOT_TEXT_ID]).toBeUndefined();
    expect(pageDsl().layout[ROOT_TEXT_ID]).toBeUndefined();
    expect(Object.keys(pageDsl().items)).toEqual(expect.arrayContaining(["t2", "b1", CONTAINER_ID]));
    expect([...app.editorState().selectedCompNames]).toEqual([]);
    expect(messages.success).toHaveBeenCalledWith(`Component "${ROOT_TEXT_NAME}" deleted successfully`);
  });

  it("removes a widget that lives in a nested container, leaving the page grid alone", async () => {
    await deleteComponentAction.execute(remove(INNER_NAME, { suppressSuccessNotifications: true }));
    expect(innerView().items).toEqual({});
    expect(innerView().layout).toEqual({});
    expect(Object.keys(pageDsl().items)).toHaveLength(Object.keys(APP_DSL.ui.items).length);
    expect(messages.success).not.toHaveBeenCalled();
  });

  it("reports a name that no container holds", async () => {
    const params = remove("ghost");
    await deleteComponentAction.execute(params);
    expect(params.onError).toHaveBeenCalledWith('Component "ghost" not found in any container');
    expect(Object.keys(pageDsl().items)).toHaveLength(Object.keys(APP_DSL.ui.items).length);
  });

  it("reports a component that cannot be looked up when the editor state is unusable", async () => {
    const params = executeParams({}, { actionPayload: { component_name: ROOT_TEXT_NAME } });
    await deleteComponentAction.execute(params);
    expect(params.onError).toHaveBeenCalledWith(`Component "${ROOT_TEXT_NAME}" not found`);
  });

  it("reports a generic failure when removing throws", async () => {
    const editorState = app.editorState();
    const failure = new Error("selection store failed");
    const spy = jest.spyOn(editorState, "setSelectedCompNames").mockImplementation(() => {
      throw failure;
    });
    registerRestorer(() => spy.mockRestore());
    const params = executeParams(editorState, { actionPayload: { component_name: ROOT_TEXT_NAME } });
    await deleteComponentAction.execute(params);
    expect(consoleError).toHaveBeenCalledWith("Error deleting component:", failure);
    expect(params.onError).toHaveBeenCalledWith("Failed to delete component. Please try again.");
  });
});

describe("moveComponentAction", () => {
  const move = (name: string | undefined, layout: unknown, extra: Record<string, unknown> = {}) =>
    executeParams(app.editorState(), { actionPayload: { component_name: name, layout }, ...extra });

  it("is registered and validates the 'x:value, y:value' form", () => {
    expect(moveComponentAction.key).toBe("move-components");
    const validate = moveComponentAction.validation!;
    expect(validate("   ")).toBe("Move parameters are required");
    expect(validate("x:1, y:2")).toBeNull();
    expect(validate("X: 10")).toBeNull();
    expect(validate("x 1")).toBe('Invalid format. Use "x:value, y:value"');
    expect(validate("z:1")).toBe("Only x and y parameters are supported");
    expect(validate("x:abc")).toBe("x must be a positive number");
    expect(validate("y:-1")).toBe("y must be a positive number");
    expect(validate("x:0")).toBeNull();
  });

  it.each([
    ["no name", undefined, true],
    ["no editor state", ROOT_TEXT_NAME, false],
  ])("reports %s", async (_label, name, withEditor) => {
    const params = executeParams(withEditor ? app.editorState() : undefined, { actionPayload: { component_name: name, layout: { x: 1 } } });
    await moveComponentAction.execute(params);
    expect(params.onError).toHaveBeenCalledWith(REQUIRED_PAIR_ERROR);
  });

  it("reports a missing layout", async () => {
    const params = move(ROOT_TEXT_NAME, undefined);
    await moveComponentAction.execute(params);
    expect(params.onError).toHaveBeenCalledWith("No valid layout paramters provided");
  });

  it("moves a page widget to x and y and keeps its size, then selects it", async () => {
    const params = move(ROOT_TEXT_NAME, { x: 9, y: 4 });
    await moveComponentAction.execute(params);
    expect(pageDsl().layout[ROOT_TEXT_ID]).toMatchObject({ ...ROOT_TEXT_LAYOUT, x: 9, y: 4 });
    expect([...app.editorState().selectedCompNames]).toEqual([ROOT_TEXT_NAME]);
    expect(messages.success).toHaveBeenCalledWith(`Component "${ROOT_TEXT_NAME}" moved to x: 9, y: 4`);
  });

  it("changes only the given axis, and accepts 0 as a target (a widget that does not start there)", async () => {
    expect(SECOND_TEXT_LAYOUT.x).not.toBe(0);
    await moveComponentAction.execute(move(SECOND_TEXT_NAME, { x: 0 }, { suppressSuccessNotifications: true }));
    expect(pageDsl().layout[SECOND_TEXT_ID]).toMatchObject({ ...SECOND_TEXT_LAYOUT, x: 0 });
    await moveComponentAction.execute(move(BUTTON_NAME, { y: 8 }));
    expect(pageDsl().layout[BUTTON_ID]).toMatchObject({ ...BUTTON_LAYOUT, y: 8 });
    expect(messages.success).toHaveBeenCalledTimes(1);
    expect(messages.success).toHaveBeenCalledWith(`Component "${BUTTON_NAME}" moved to y: 8`);
  });

  it("moves a widget inside a nested container", async () => {
    await moveComponentAction.execute(move(INNER_NAME, { x: 5, y: 2 }));
    expect(innerView().layout[INNER_ID]).toMatchObject({ x: 5, y: 2, w: INNER_LAYOUT.w, h: INNER_LAYOUT.h });
  });

  it("reports a name that no container holds", async () => {
    const params = move("ghost", { x: 1 });
    await moveComponentAction.execute(params);
    expect(params.onError).toHaveBeenCalledWith('Component "ghost" not found in any container');
  });

  it("reports a generic failure when the container dispatch throws", async () => {
    const failure = new Error("layout store failed");
    const spy = jest.spyOn(app.editorState(), "setSelectedCompNames").mockImplementation(() => {
      throw failure;
    });
    registerRestorer(() => spy.mockRestore());
    const params = executeParams(app.editorState(), { actionPayload: { component_name: ROOT_TEXT_NAME, layout: { x: 1 } } });
    await moveComponentAction.execute(params);
    expect(consoleError).toHaveBeenCalledWith("Error moving component:", failure);
    expect(params.onError).toHaveBeenCalledWith("Failed to move component. Please try again.");
  });

  // COV-DEF-177: the move payload bypasses the action's own validation: negative coordinates and an empty move are accepted (plans/coverage-defects.md)
  describe.each([
    ["a negative x", { x: -3 }, "x:-3", "x must be a positive number"],
    ["an empty layout", {}, "", "Move parameters are required"],
  ])("a move payload with %s, which the validation rules of the same action reject", (_label, layout, validated, rejection) => {
    let params: ReturnType<typeof executeParams>;
    let before: Record<string, unknown>;
    beforeEach(async () => {
      before = { ...pageDsl().layout[ROOT_TEXT_ID] };
      params = move(ROOT_TEXT_NAME, layout);
      await moveComponentAction.execute(params);
    });

    it("targets a widget that starts at its known position, and its own validation rejects the input (fix-agnostic precondition of COV-DEF-177)", () => {
      expect(before).toMatchObject(ROOT_TEXT_LAYOUT);
      expect(moveComponentAction.validation!(validated)).toBe(rejection);
    });

    it.failing("COV-DEF-177 refuses it: the widget keeps its position and the action reports the error instead of success", () => {
      expect(pageDsl().layout[ROOT_TEXT_ID]).toEqual(before);
      expect(messages.success).not.toHaveBeenCalled();
      expect(params.onError).toHaveBeenCalled();
    });
  });
});

describe("renameComponentAction", () => {
  const rename = (selected: string | null, value: string, extra: Record<string, unknown> = {}) =>
    executeParams(app.editorState(), { selectedEditorComponent: selected, actionValue: value, ...extra });

  it("is the registered 'rename-components' action and validates the new name", () => {
    expect(renameComponentAction.key).toBe("rename-components");
    // the form calls it with the value only; the second argument is the one `execute` callers may pass
    const validate = renameComponentAction.validation as (value: string, params?: ActionExecuteParams) => string | null;
    expect(validate("  ")).toBe("Name is required");
    expect(validate("fresh")).toBeNull();
    const params = executeParams(app.editorState(), { selectedEditorComponent: ROOT_TEXT_NAME });
    expect(validate("fresh", params)).toBeNull();
    expect(validate(SECOND_TEXT_NAME, params)).toContain(SECOND_TEXT_NAME);
    expect(validate("1bad name", params)).not.toBeNull();
  });

  it.each([
    ["no selected component", null, "fresh"],
    ["no new name", ROOT_TEXT_NAME, ""],
  ])("reports %s", async (_label, selected, value) => {
    const params = rename(selected, value);
    await renameComponentAction.execute(params);
    expect(params.onError).toHaveBeenCalledWith("Component and name is required");
  });

  it("renames the component in the DSL and selects the new name", async () => {
    const params = rename(ROOT_TEXT_NAME, "fresh");
    await renameComponentAction.execute(params);
    expect(uiCompNames(app)).toContain("fresh");
    expect(uiCompNames(app)).not.toContain(ROOT_TEXT_NAME);
    expect(pageDsl().items[ROOT_TEXT_ID].name).toBe("fresh");
    expect([...app.editorState().selectedCompNames]).toEqual(["fresh"]);
    expect(messages.success).toHaveBeenCalledWith(`Component "${ROOT_TEXT_NAME}" renamed to "fresh" successfully`);
  });

  it("stays quiet on success when asked to", async () => {
    await renameComponentAction.execute(rename(ROOT_TEXT_NAME, "fresh", { suppressSuccessNotifications: true }));
    expect(messages.success).not.toHaveBeenCalled();
    expect(uiCompNames(app)).toContain("fresh");
  });

  it("refuses a name that is already taken and leaves the component alone", async () => {
    const params = rename(ROOT_TEXT_NAME, SECOND_TEXT_NAME);
    await renameComponentAction.execute(params);
    expect(params.onError).toHaveBeenCalledWith("Failed to rename component. The name might already exist or be invalid.");
    expect(pageDsl().items[ROOT_TEXT_ID].name).toBe(ROOT_TEXT_NAME);
  });

  it("reports a component that is not on the page", async () => {
    const params = rename("ghost", "fresh");
    await renameComponentAction.execute(params);
    expect(params.onError).toHaveBeenCalledWith('Component "ghost" not found in layout');
  });

  it("reports a component that cannot be looked up without an editor state", async () => {
    const params = executeParams(undefined, { selectedEditorComponent: ROOT_TEXT_NAME, actionValue: "fresh" });
    await renameComponentAction.execute(params);
    expect(params.onError).toHaveBeenCalledWith(`Component "${ROOT_TEXT_NAME}" not found`);
  });

  it("reports a generic failure when the rename throws", async () => {
    const failure = new Error("rename failed");
    const spy = jest.spyOn(app.editorState(), "rename").mockImplementation(() => {
      throw failure;
    });
    registerRestorer(() => spy.mockRestore());
    const params = rename(ROOT_TEXT_NAME, "fresh");
    await renameComponentAction.execute(params);
    expect(consoleError).toHaveBeenCalledWith("Error renaming component:", failure);
    expect(params.onError).toHaveBeenCalledWith("Failed to rename component. Please try again.");
  });
});

describe("resizeComponentAction", () => {
  const resize = (name: string | undefined, layout: unknown, extra: Record<string, unknown> = {}) =>
    executeParams(app.editorState(), { actionPayload: { component_name: name, layout }, ...extra });

  it("is registered and validates the 'w:value, h:value' form", () => {
    expect(resizeComponentAction.key).toBe("resize-components");
    const validate = resizeComponentAction.validation!;
    expect(validate("")).toBe("Resize parameters are required");
    expect(validate("w:8, h:6")).toBeNull();
    expect(validate("w 8")).toBe('Invalid format. Use "w:value, h:value"');
    expect(validate("x:8")).toBe("Only w (width) and h (height) parameters are supported");
    expect(validate("w:0")).toBe("w must be a positive number greater than 0");
    expect(validate("h:abc")).toBe("h must be a positive number greater than 0");
  });

  it.each([
    ["no name", undefined, true],
    ["no editor state", ROOT_TEXT_NAME, false],
  ])("reports %s", async (_label, name, withEditor) => {
    const params = executeParams(withEditor ? app.editorState() : undefined, { actionPayload: { component_name: name, layout: { w: 3 } } });
    await resizeComponentAction.execute(params);
    expect(params.onError).toHaveBeenCalledWith(REQUIRED_PAIR_ERROR);
  });

  it.each([["no layout", undefined], ["an empty layout", {}], ["zero sizes only", { w: 0, h: 0 }]])("reports %s", async (_label, layout) => {
    const params = resize(ROOT_TEXT_NAME, layout);
    await resizeComponentAction.execute(params);
    expect(params.onError).toHaveBeenCalledWith("No valid resize parameters provided");
    expect(pageDsl().layout[ROOT_TEXT_ID]).toMatchObject(ROOT_TEXT_LAYOUT);
  });

  it("resizes a page widget, keeping its position, and selects it", async () => {
    await resizeComponentAction.execute(resize(ROOT_TEXT_NAME, { w: 10, h: 7 }));
    expect(pageDsl().layout[ROOT_TEXT_ID]).toMatchObject({ ...ROOT_TEXT_LAYOUT, w: 10, h: 7 });
    expect([...app.editorState().selectedCompNames]).toEqual([ROOT_TEXT_NAME]);
    expect(messages.success).toHaveBeenCalledWith(`Component "${ROOT_TEXT_NAME}" resized to width: 10, height: 7`);
  });

  it("changes only the given dimension and can stay quiet", async () => {
    await resizeComponentAction.execute(resize(ROOT_TEXT_NAME, { h: 9 }, { suppressSuccessNotifications: true }));
    expect(pageDsl().layout[ROOT_TEXT_ID]).toMatchObject({ w: ROOT_TEXT_LAYOUT.w, h: 9 });
    expect(messages.success).not.toHaveBeenCalled();
    await resizeComponentAction.execute(resize(SECOND_TEXT_NAME, { w: 3 }));
    expect(messages.success).toHaveBeenCalledWith(`Component "${SECOND_TEXT_NAME}" resized to width: 3`);
  });

  it("resizes a widget inside a nested container", async () => {
    await resizeComponentAction.execute(resize(INNER_NAME, { w: 2, h: 2 }));
    expect(innerView().layout[INNER_ID]).toMatchObject({ w: 2, h: 2, x: INNER_LAYOUT.x });
  });

  it("reports a name that no container holds", async () => {
    const params = resize("ghost", { w: 2 });
    await resizeComponentAction.execute(params);
    expect(params.onError).toHaveBeenCalledWith('Component "ghost" not found in any container');
  });

  it("reports a generic failure when the selection store throws", async () => {
    const failure = new Error("resize failed");
    const spy = jest.spyOn(app.editorState(), "setSelectedCompNames").mockImplementation(() => {
      throw failure;
    });
    registerRestorer(() => spy.mockRestore());
    const params = executeParams(app.editorState(), { actionPayload: { component_name: ROOT_TEXT_NAME, layout: { w: 4 } } });
    await resizeComponentAction.execute(params);
    expect(consoleError).toHaveBeenCalledWith("Error resizing component:", failure);
    expect(params.onError).toHaveBeenCalledWith("Failed to resize component. Please try again.");
  });

  // COV-DEF-177 (same root cause): the resize payload bypasses the validation rules of the action as well
  describe("a resize payload with a zero width next to a valid height, which the validation of the same action rejects", () => {
    let params: ReturnType<typeof executeParams>;
    let before: Record<string, unknown>;
    beforeEach(async () => {
      before = { ...pageDsl().layout[ROOT_TEXT_ID] };
      params = resize(ROOT_TEXT_NAME, { w: 0, h: 4 });
      await resizeComponentAction.execute(params);
    });

    it("targets a widget of known size, and its own validation rejects the input (fix-agnostic precondition of COV-DEF-177)", () => {
      expect(before).toMatchObject(ROOT_TEXT_LAYOUT);
      expect(before.h).not.toBe(4);
      expect(resizeComponentAction.validation!("w:0, h:4")).toBe("w must be a positive number greater than 0");
    });

    it.failing("COV-DEF-177 refuses it: neither dimension changes and the action reports the error", () => {
      expect(pageDsl().layout[ROOT_TEXT_ID]).toEqual(before);
      expect(params.onError).toHaveBeenCalled();
    });
  });
});
