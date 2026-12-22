import { MountedAppRoot } from "test/compHarness.test.helpers";
import { registerRestorer } from "test/teardown.test.helpers";
import { applyStyleAction } from "./componentStyling";
import {
  BUTTON_ID,
  BUTTON_NAME,
  executeParams,
  MessageSpies,
  mountEditor,
  spyOnConsole,
  spyOnMessages,
} from "../preLoadFixtures.test.helpers";

const BACKGROUND = "#112233";
const ANIMATION = "slide";

let messages: MessageSpies;
let consoleError: jest.SpyInstance;
let app: MountedAppRoot;

const itemComp = (id: string) => ((app.root().toJsonValue() as any).ui.items[id].comp as Record<string, any>);

beforeEach(async () => {
  messages = spyOnMessages();
  [consoleError] = spyOnConsole("error");
  app = await mountEditor();
});

describe("applyStyleAction", () => {
  const style = (payload: unknown, extra: Record<string, unknown> = {}) => executeParams(app.editorState(), { actionPayload: payload, ...extra });

  it("is the 'apply-style' action and validates JSON input", () => {
    expect(applyStyleAction).toMatchObject({ key: "apply-style", inputType: "json", requiresStyle: true });
    const validate = applyStyleAction.validation!;
    expect(validate(" ")).toBe("Styles are required");
    expect(validate("{ background")).toBe("Invalid JSON format");
    expect(validate('{"style":{}}')).toBeNull();
  });

  it("merges the namespaced styles into the component, keeping the other style keys", async () => {
    const before = itemComp(BUTTON_ID).style;
    const params = style({ component_name: BUTTON_NAME, action_parameters: { style: { background: BACKGROUND } } });
    await applyStyleAction.execute(params);
    expect(itemComp(BUTTON_ID).style).toMatchObject({ ...before, background: BACKGROUND });
    expect(messages.success).toHaveBeenCalledWith(`Styles updated on "${BUTTON_NAME}"`);
    expect(params.onError).not.toHaveBeenCalled();
  });

  it("never applies an animation style, and can stay quiet", async () => {
    const before = itemComp(BUTTON_ID).animationStyle;
    await applyStyleAction.execute(
      style({ component_name: BUTTON_NAME, action_parameters: { animationStyle: { animation: ANIMATION }, style: { background: BACKGROUND } } }, { suppressSuccessNotifications: true })
    );
    expect(itemComp(BUTTON_ID).animationStyle).toEqual(before);
    expect(JSON.stringify(itemComp(BUTTON_ID))).not.toContain(ANIMATION);
    expect(itemComp(BUTTON_ID).style.background).toBe(BACKGROUND);
    expect(messages.success).not.toHaveBeenCalled();
  });

  it("takes the component from the selection when the payload names none", async () => {
    await applyStyleAction.execute(style({ action_parameters: { style: { background: BACKGROUND } } }, { selectedEditorComponent: BUTTON_NAME }));
    expect(itemComp(BUTTON_ID).style.background).toBe(BACKGROUND);
  });

  it("reports a missing component name", async () => {
    const params = style({ action_parameters: { style: { background: BACKGROUND } } });
    await applyStyleAction.execute(params);
    expect(params.onError).toHaveBeenCalledWith("No component name provided for set_style");
  });

  it("reports a missing editor state", async () => {
    const params = executeParams(undefined, { actionPayload: { component_name: BUTTON_NAME, action_parameters: {} } });
    await applyStyleAction.execute(params);
    expect(params.onError).toHaveBeenCalledWith("Editor state is required");
  });

  it("reports an unknown component", async () => {
    const params = style({ component_name: "ghost", action_parameters: { style: {} } });
    await applyStyleAction.execute(params);
    expect(params.onError).toHaveBeenCalledWith('Component "ghost" not found');
  });

  it("reports a generic failure when the change cannot be dispatched", async () => {
    const failureCause = new Error("dispatch failed");
    const comp = app.editorState().getUICompByName(BUTTON_NAME)!.children.comp;
    const spy = jest.spyOn(comp, "dispatchChangeValueAction").mockImplementation(() => {
      throw failureCause;
    });
    registerRestorer(() => spy.mockRestore());
    const params = style({ component_name: BUTTON_NAME, action_parameters: { style: {} } });
    await applyStyleAction.execute(params);
    expect(consoleError).toHaveBeenCalledWith("Error setting styles:", failureCause);
    expect(params.onError).toHaveBeenCalledWith("Failed to set component styles");
  });

  // COV-DEF-183: the style JSON typed into the action form is validated but never applied, and success is reported (plans/coverage-defects.md)
  describe("the form path: a component selected and the style JSON in the input, no payload", () => {
    const FORM_JSON = JSON.stringify({ style: { background: BACKGROUND } });
    let params: ReturnType<typeof executeParams>;
    let backgroundBefore: unknown;
    beforeEach(async () => {
      backgroundBefore = itemComp(BUTTON_ID).style?.background;
      params = executeParams(app.editorState(), { selectedEditorComponent: BUTTON_NAME, actionValue: FORM_JSON, actionPayload: undefined });
      await applyStyleAction.execute(params);
    });

    it("targets an existing component that starts with another background, and the JSON is valid (fix-agnostic precondition of COV-DEF-183)", () => {
      expect(app.editorState().getUICompByName(BUTTON_NAME)).toBeTruthy();
      expect(backgroundBefore).not.toBe(BACKGROUND);
      expect(applyStyleAction.validation!(FORM_JSON)).toBeNull();
    });

    it.failing("COV-DEF-183 applies the style JSON that the user typed", () => {
      expect(itemComp(BUTTON_ID).style?.background).toBe(BACKGROUND);
    });
  });
});
