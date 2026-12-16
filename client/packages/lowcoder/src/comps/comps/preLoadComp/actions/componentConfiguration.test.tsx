import { MountedAppRoot } from "test/compHarness.test.helpers";
import { registerRestorer } from "test/teardown.test.helpers";
import { configureComponentAction } from "./componentConfiguration";
import {
  BUTTON_ID,
  BUTTON_NAME,
  executeParams,
  MessageSpies,
  mountEditor,
  ROOT_TEXT_ID,
  ROOT_TEXT_NAME,
  spyOnConsole,
  spyOnMessages,
} from "../preLoadFixtures.test.helpers";

const NEW_BUTTON_TEXT = "Save";

let messages: MessageSpies;
let consoleError: jest.SpyInstance;
let app: MountedAppRoot;

const itemComp = (id: string) => ((app.root().toJsonValue() as any).ui.items[id].comp as Record<string, any>);

beforeEach(async () => {
  messages = spyOnMessages();
  [consoleError] = spyOnConsole("error");
  app = await mountEditor();
});

describe("configureComponentAction", () => {
  const configure = (payload: unknown, extra: Record<string, unknown> = {}) => executeParams(app.editorState(), { actionPayload: payload, ...extra });

  it("is the 'configure-components' action and validates JSON input", () => {
    expect(configureComponentAction).toMatchObject({ key: "configure-components", inputType: "json", requiresInput: true });
    const validate = configureComponentAction.validation!;
    expect(validate("   ")).toBe("Configuration is required");
    expect(validate("{ nope")).toBe("Invalid JSON format");
    expect(validate('{"text":"x"}')).toBeNull();
  });

  it("merges the given properties into the component and keeps the others", async () => {
    const before = itemComp(BUTTON_ID);
    const params = configure({ component_name: BUTTON_NAME, action_parameters: { text: NEW_BUTTON_TEXT, disabled: "true" } });
    await configureComponentAction.execute(params);
    expect(itemComp(BUTTON_ID)).toMatchObject({ text: NEW_BUTTON_TEXT, disabled: "true", type: before.type });
    expect(messages.success).toHaveBeenCalledWith(`Properties updated on "${BUTTON_NAME}"`);
    expect(params.onError).not.toHaveBeenCalled();
  });

  it("merges nested objects instead of replacing them", async () => {
    await configureComponentAction.execute(configure({ component_name: ROOT_TEXT_NAME, action_parameters: { margin: { left: "4px" } } }, { suppressSuccessNotifications: true }));
    expect(itemComp(ROOT_TEXT_ID).margin).toEqual({ left: "4px", right: "", top: "", bottom: "" });
    expect(itemComp(ROOT_TEXT_ID).text).toBe("hello");
    expect(messages.success).not.toHaveBeenCalled();
  });

  it("takes the component from the 'component' alias, then from the selected editor component", async () => {
    await configureComponentAction.execute(configure({ component: BUTTON_NAME, action_parameters: { text: "alias" } }));
    expect(itemComp(BUTTON_ID).text).toBe("alias");
    await configureComponentAction.execute(
      configure({ action_parameters: { text: "selected" } }, { selectedEditorComponent: BUTTON_NAME })
    );
    expect(itemComp(BUTTON_ID).text).toBe("selected");
  });

  it("reports a missing component name", async () => {
    const params = configure({ action_parameters: { text: "x" } });
    await configureComponentAction.execute(params);
    expect(params.onError).toHaveBeenCalledWith("No component name provided for set_properties");
  });

  it.each([
    ["no properties", undefined],
    ["properties that are not an object", "text=x"],
  ])("reports %s", async (_label, properties) => {
    const params = configure({ component_name: BUTTON_NAME, action_parameters: properties });
    await configureComponentAction.execute(params);
    expect(params.onError).toHaveBeenCalledWith("No properties provided for set_properties");
    expect(itemComp(BUTTON_ID).text).toBe("Go");
  });

  it("reports an unknown component", async () => {
    const params = configure({ component_name: "ghost", action_parameters: { text: "x" } });
    await configureComponentAction.execute(params);
    expect(params.onError).toHaveBeenCalledWith('Component "ghost" not found');
  });

  it("reports a generic failure when the editor cannot be read", async () => {
    const params = executeParams(undefined, { actionPayload: { component_name: BUTTON_NAME, action_parameters: { text: "x" } } });
    await configureComponentAction.execute(params);
    expect(consoleError).toHaveBeenCalledWith("Error setting properties:", expect.any(TypeError));
    expect(params.onError).toHaveBeenCalledWith("Failed to set component properties");
  });

  it("reports a generic failure when the change cannot be dispatched", async () => {
    const failureCause = new Error("dispatch failed");
    const comp = app.editorState().getUICompByName(BUTTON_NAME)!.children.comp;
    const spy = jest.spyOn(comp, "dispatchChangeValueAction").mockImplementation(() => {
      throw failureCause;
    });
    registerRestorer(() => spy.mockRestore());
    const params = configure({ component_name: BUTTON_NAME, action_parameters: { text: "x" } });
    await configureComponentAction.execute(params);
    expect(consoleError).toHaveBeenCalledWith("Error setting properties:", failureCause);
    expect(params.onError).toHaveBeenCalledWith("Failed to set component properties");
  });
});
