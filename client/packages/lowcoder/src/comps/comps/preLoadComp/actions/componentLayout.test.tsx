import { MountedAppRoot } from "test/compHarness.test.helpers";
import { registerRestorer } from "test/teardown.test.helpers";
import { alignComponentAction, updateDynamicLayoutAction } from "./componentLayout";
import {
  BUTTON_ID,
  CONTAINER_ID,
  executeParams,
  INNER_NAME,
  MessageSpies,
  mountEditor,
  ROOT_TEXT_ID,
  ROOT_TEXT_LAYOUT,
  ROOT_TEXT_NAME,
  SECOND_TEXT_ID,
  SECOND_TEXT_LAYOUT,
  SECOND_TEXT_NAME,
  spyOnConsole,
  spyOnMessages,
} from "../preLoadFixtures.test.helpers";

const REQUIRED_ERROR = "Component and editor state are required";
/** The fixture page: text1 (x0 w6), text2 (x6 w6) and button1 (x12 w4) share row y0..5; container1 sits below at y5. */
const ROW_BELOW_Y = 5;

let messages: MessageSpies;
let consoleError: jest.SpyInstance;
let app: MountedAppRoot;

const layoutOf = (id: string) => ((app.root().toJsonValue() as any).ui.layout as Record<string, any>)[id];

beforeEach(async () => {
  messages = spyOnMessages();
  [consoleError] = spyOnConsole("error");
  app = await mountEditor();
});

describe("alignComponentAction", () => {
  const align = (value: string, selected: string | null = ROOT_TEXT_NAME, extra: Record<string, unknown> = {}) =>
    executeParams(app.editorState(), { actionValue: value, selectedEditorComponent: selected, ...extra });

  it("is the registered 'align-component' action and validates left, center and right in any case", () => {
    expect(alignComponentAction.key).toBe("align-component");
    const validate = alignComponentAction.validation!;
    expect(validate("left")).toBeNull();
    expect(validate(" Center ")).toBeNull();
    expect(validate("RIGHT")).toBeNull();
    expect(validate("middle")).toBe("Alignment must be one of: left, center, right");
    expect(validate("")).toBe("Alignment must be one of: left, center, right");
  });

  it.each([
    ["no component selected", null, true],
    ["no editor state", ROOT_TEXT_NAME, false],
  ])("reports %s", async (_label, selected, withEditor) => {
    const params = executeParams(withEditor ? app.editorState() : undefined, { actionValue: "left", selectedEditorComponent: selected });
    await alignComponentAction.execute(params);
    expect(params.onError).toHaveBeenCalledWith(REQUIRED_ERROR);
  });

  it("rejects an alignment that is not left, center or right and changes nothing", async () => {
    const params = align("diagonal");
    await alignComponentAction.execute(params);
    expect(params.onError).toHaveBeenCalledWith("Invalid alignment. Must be: left, center, or right");
    expect(layoutOf(ROOT_TEXT_ID)).toMatchObject(ROOT_TEXT_LAYOUT);
  });

  it("aligns to the right edge of the 24-column grid and keeps row and size", async () => {
    await alignComponentAction.execute(align("right"));
    expect(layoutOf(ROOT_TEXT_ID)).toMatchObject({ x: 18, y: 0, w: 6, h: 5 });
    expect(messages.success).toHaveBeenCalledWith(`Component "${ROOT_TEXT_NAME}" aligned to right`);
    expect([...app.editorState().selectedCompNames]).toEqual([ROOT_TEXT_NAME]);
  });

  it("aligns to the left edge", async () => {
    await alignComponentAction.execute(align("left", SECOND_TEXT_NAME, { suppressSuccessNotifications: true }));
    expect(layoutOf(SECOND_TEXT_ID)).toMatchObject({ x: 0, y: 0, w: 6, h: 5 });
    expect(messages.success).not.toHaveBeenCalled();
  });

  it("centres the component, accepting the alignment in any case and with spaces", async () => {
    await alignComponentAction.execute(align("  CeNtEr "));
    expect(layoutOf(ROOT_TEXT_ID)).toMatchObject({ x: 9, w: 6 });
  });

  it("pushes the components it now overlaps down below its row, and leaves the others where they are", async () => {
    await alignComponentAction.execute(align("center"));
    // text1 now covers x 9..15 on rows 0..5: text2 (6..12) and button1 (12..16) overlap it
    expect(layoutOf(SECOND_TEXT_ID).y).toBe(ROW_BELOW_Y);
    expect(layoutOf(BUTTON_ID).y).toBe(ROW_BELOW_Y);
    expect(layoutOf(SECOND_TEXT_ID).x).toBe(SECOND_TEXT_LAYOUT.x);
    // the container starts exactly where the row ends: no overlap
    expect(layoutOf(CONTAINER_ID).y).toBe(ROW_BELOW_Y);
  });

  it("does not move anything it does not overlap", async () => {
    await alignComponentAction.execute(align("right"));
    expect(layoutOf(SECOND_TEXT_ID)).toMatchObject(SECOND_TEXT_LAYOUT);
    expect(layoutOf(BUTTON_ID).y).toBe(0);
  });

  it("follows the grid column count of the app settings", async () => {
    app.editorState().getAppSettingsComp().children.gridColumns.dispatchChangeValueAction("12");
    await alignComponentAction.execute(align("right"));
    expect(layoutOf(ROOT_TEXT_ID).x).toBe(6);
  });

  it("never places a component at a negative column when it is wider than the grid", async () => {
    app.editorState().getAppSettingsComp().children.gridColumns.dispatchChangeValueAction("4");
    await alignComponentAction.execute(align("right"));
    expect(layoutOf(ROOT_TEXT_ID).x).toBe(0);
  });

  it.each([
    ["an unknown component", "ghost"],
    ["a component of a nested container, whose grid is not the page grid", INNER_NAME],
  ])("reports %s as not found", async (_label, name) => {
    const params = align("left", name);
    await alignComponentAction.execute(params);
    expect(params.onError).toHaveBeenCalledWith(`Component "${name}" not found`);
  });

  it("reports a component that cannot be looked up in an unusable editor state", async () => {
    const params = executeParams({}, { actionValue: "left", selectedEditorComponent: ROOT_TEXT_NAME });
    await alignComponentAction.execute(params);
    expect(params.onError).toHaveBeenCalledWith(`Component "${ROOT_TEXT_NAME}" not found`);
  });

  it("reports missing app settings", async () => {
    const spy = jest.spyOn(app.editorState(), "getAppSettingsComp").mockReturnValue(undefined as any);
    registerRestorer(() => spy.mockRestore());
    const params = align("left");
    await alignComponentAction.execute(params);
    expect(params.onError).toHaveBeenCalledWith("App settings component not found");
  });

  it("reports a generic failure when the selection cannot be updated", async () => {
    const failureCause = new Error("selection failed");
    const spy = jest.spyOn(app.editorState(), "setSelectedCompNames").mockImplementation(() => {
      throw failureCause;
    });
    registerRestorer(() => spy.mockRestore());
    const params = align("left");
    await alignComponentAction.execute(params);
    expect(consoleError).toHaveBeenCalledWith("Error aligning component:", failureCause);
    expect(params.onError).toHaveBeenCalledWith("Failed to align component. Please try again.");
  });
});

describe("updateDynamicLayoutAction", () => {
  const reorder = (selected: string | null, index: string | null, extra: Record<string, unknown> = {}) =>
    executeParams(app.editorState(), { selectedEditorComponent: selected, selectedDynamicLayoutIndex: index, ...extra });
  const positions = () => ({
    text1: layoutOf(ROOT_TEXT_ID).pos,
    text2: layoutOf(SECOND_TEXT_ID).pos,
    container1: layoutOf(CONTAINER_ID).pos,
    button1: layoutOf(BUTTON_ID).pos,
  });

  it("is the registered 'update-dynamic-layout' action", () => {
    expect(updateDynamicLayoutAction).toMatchObject({ key: "update-dynamic-layout", dynamicLayout: true, requiresInput: false });
  });

  it.each([
    ["no component", null, "1", true],
    ["no layout index", ROOT_TEXT_NAME, null, true],
    ["no editor state", ROOT_TEXT_NAME, "1", false],
  ])("reports %s", async (_label, selected, index, withEditor) => {
    const params = executeParams(withEditor ? app.editorState() : undefined, { selectedEditorComponent: selected, selectedDynamicLayoutIndex: index });
    await updateDynamicLayoutAction.execute(params);
    expect(params.onError).toHaveBeenCalledWith("Component, editor state, and layout index are required");
  });

  it("starts at positions 0..3 in the fixture (precondition of the shifts below)", () => {
    expect(positions()).toEqual({ text1: 0, text2: 1, container1: 2, button1: 3 });
  });

  it("moving a component later shifts the components in between one place earlier", async () => {
    await updateDynamicLayoutAction.execute(reorder(ROOT_TEXT_NAME, "2"));
    expect(positions()).toEqual({ text1: 2, text2: 0, container1: 1, button1: 3 });
    expect(messages.success).toHaveBeenCalledWith(`Component "${ROOT_TEXT_NAME}" moved to position 2`);
    expect([...app.editorState().selectedCompNames]).toEqual([ROOT_TEXT_NAME]);
  });

  it("moving a component earlier shifts the components in between one place later", async () => {
    await updateDynamicLayoutAction.execute(reorder("button1", "1", { suppressSuccessNotifications: true }));
    expect(positions()).toEqual({ text1: 0, text2: 2, container1: 3, button1: 1 });
    expect(messages.success).not.toHaveBeenCalled();
  });

  it("moving a component to its own position keeps every position", async () => {
    await updateDynamicLayoutAction.execute(reorder(SECOND_TEXT_NAME, "1"));
    expect(positions()).toEqual({ text1: 0, text2: 1, container1: 2, button1: 3 });
  });

  it("keeps x, y, w and h of every component", async () => {
    await updateDynamicLayoutAction.execute(reorder(ROOT_TEXT_NAME, "3"));
    expect(layoutOf(ROOT_TEXT_ID)).toMatchObject({ x: 0, y: 0, w: 6, h: 5 });
    expect(layoutOf(CONTAINER_ID)).toMatchObject({ x: 0, y: 5, w: 12, h: 20 });
  });

  it("reports an index that is not a number and changes nothing", async () => {
    const params = reorder(ROOT_TEXT_NAME, "first");
    await updateDynamicLayoutAction.execute(params);
    expect(params.onError).toHaveBeenCalledWith("Invalid layout index provided");
    expect(positions()).toEqual({ text1: 0, text2: 1, container1: 2, button1: 3 });
  });

  it.each([
    ["an unknown component", "ghost"],
    ["a component of a nested container", INNER_NAME],
  ])("reports %s as not found in the layout", async (_label, name) => {
    const params = reorder(name, "1");
    await updateDynamicLayoutAction.execute(params);
    expect(params.onError).toHaveBeenCalledWith(`Component "${name}" not found in layout`);
  });

  it("reports a component that cannot be looked up in an unusable editor state", async () => {
    const params = executeParams({}, { selectedEditorComponent: ROOT_TEXT_NAME, selectedDynamicLayoutIndex: "1" });
    await updateDynamicLayoutAction.execute(params);
    expect(params.onError).toHaveBeenCalledWith(`Component "${ROOT_TEXT_NAME}" not found`);
  });

  it("reports a generic failure when the selection cannot be updated", async () => {
    const failureCause = new Error("selection failed");
    const spy = jest.spyOn(app.editorState(), "setSelectedCompNames").mockImplementation(() => {
      throw failureCause;
    });
    registerRestorer(() => spy.mockRestore());
    const params = reorder(ROOT_TEXT_NAME, "1");
    await updateDynamicLayoutAction.execute(params);
    expect(consoleError).toHaveBeenCalledWith("Error updating dynamic layout:", failureCause);
    expect(params.onError).toHaveBeenCalledWith("Failed to update dynamic layout. Please try again.");
  });
});
