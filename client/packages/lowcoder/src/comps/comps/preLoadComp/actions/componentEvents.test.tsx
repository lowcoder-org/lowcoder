import { MountedAppRoot } from "test/compHarness.test.helpers";
import { registerRestorer } from "test/teardown.test.helpers";
import { addEventHandlerAction } from "./componentEvents";
import {
  APP_DSL,
  BUTTON_NAME,
  executeParams,
  MessageSpies,
  mountEditor,
  spyOnConsole,
  spyOnMessages,
} from "../preLoadFixtures.test.helpers";

const QUERY_NAME = "loadUsers";
const QUERY_VARIABLE = "userId";
const VALID_ACTION_TYPES = [
  "executeQuery",
  "message",
  "setTempState",
  "runScript",
  "executeComp",
  "goToURL",
  "copyToClipboard",
  "download",
  "triggerModuleEvent",
  "openAppPage",
];

let messages: MessageSpies;
let consoleError: jest.SpyInstance;
let app: MountedAppRoot;

const query = {
  id: "q1",
  name: QUERY_NAME,
  datasourceId: "#JS_CODE",
  compType: "js",
  triggerType: "manual",
  comp: { script: "return 1" },
  onEvent: [],
  variables: [{ key: QUERY_VARIABLE, value: "42" }],
};

/** The event handlers stored on the button, as the DSL holds them. */
function buttonHandlers(): Array<{ name: string; handler: { compType: string; comp: Record<string, unknown> } }> {
  const dsl = app.root().toJsonValue() as any;
  return dsl.ui.items.b1.comp.onEvent ?? [];
}

beforeEach(async () => {
  messages = spyOnMessages();
  [consoleError] = spyOnConsole("error");
  app = await mountEditor({ ...APP_DSL, queries: [query] });
});

const addHandler = (value: string, selected: string | null = BUTTON_NAME, extra: Record<string, unknown> = {}) =>
  executeParams(app.editorState(), { selectedEditorComponent: selected, actionValue: value, ...extra });

describe("addEventHandlerAction validation", () => {
  const validate = addEventHandlerAction.validation!;

  it("is the registered 'add-event-handler' action", () => {
    expect(addEventHandlerAction).toMatchObject({ key: "add-event-handler", requiresInput: true, requiresEditorComponentSelection: true });
  });

  it.each(VALID_ACTION_TYPES)("accepts the action type %s", (actionType) => {
    expect(validate(`click: ${actionType}`)).toBeNull();
  });

  it.each([
    ["empty input", ""],
    ["no colon", "click"],
    ["no action type", "click:"],
    ["no event name", ": message"],
  ])("asks for both parts on %s", (_label, value) => {
    expect(validate(value)).toBe('Please provide both event name and action type separated by colon (e.g., "click: message")');
  });

  it("lists the valid action types for an unknown one", () => {
    expect(validate("click: explode")).toBe(`Invalid action type. Valid types: ${VALID_ACTION_TYPES.join(", ")}`);
  });
});

describe("addEventHandlerAction.execute", () => {
  it("adds a handler with the default configuration of the action type to the component", async () => {
    const params = addHandler("click: message");
    await addEventHandlerAction.execute(params);
    expect(buttonHandlers()).toEqual([
      expect.objectContaining({ name: "click", handler: expect.objectContaining({ compType: "message", comp: expect.objectContaining({ text: "Event triggered!", level: "info" }) }) }),
    ]);
    expect(messages.success).toHaveBeenCalledWith('Event handler for "click" with action "message" added successfully!');
    expect(params.onError).not.toHaveBeenCalled();
  });

  it("tolerates spaces around the event and the action type, and can stay quiet", async () => {
    await addEventHandlerAction.execute(addHandler("  click  :  runScript  ", BUTTON_NAME, { suppressSuccessNotifications: true }));
    expect(buttonHandlers()[0]).toMatchObject({ name: "click", handler: { compType: "runScript", comp: { script: "console.log('Event triggered:', eventData);" } } });
    expect(messages.success).not.toHaveBeenCalled();
  });

  it("keeps earlier handlers when another is added", async () => {
    await addEventHandlerAction.execute(addHandler("click: message"));
    await addEventHandlerAction.execute(addHandler("click: goToURL"));
    expect(buttonHandlers().map((handler) => handler.handler.compType)).toEqual(["message", "goToURL"]);
  });

  it("points an executeQuery handler at the first query and blanks the query variables", async () => {
    await addEventHandlerAction.execute(addHandler("click: executeQuery"));
    const config = buttonHandlers()[0].handler.comp as any;
    expect(config.queryName).toBe(QUERY_NAME);
    expect(config.queryVariables).toEqual([expect.objectContaining({ key: QUERY_VARIABLE })]);
    expect(config.queryVariables[0].value || "").toBe("");
  });

  it("points an executeQuery handler at the selected query when one is selected", async () => {
    const second = { ...query, id: "q2", name: "loadOrders", variables: [] };
    app = await mountEditor({ ...APP_DSL, queries: [query, second] });
    app.editorState().setSelectedBottomRes("loadOrders", "query" as any);
    await addEventHandlerAction.execute(addHandler("click: executeQuery"));
    expect(buttonHandlers()[0].handler.comp).toMatchObject({ queryName: "loadOrders" });
  });

  it("leaves the query name empty when the app has no query", async () => {
    app = await mountEditor();
    await addEventHandlerAction.execute(addHandler("click: executeQuery"));
    expect(buttonHandlers()[0].handler.comp).toMatchObject({ queryName: "", queryVariables: [] });
  });

  it.each([
    ["copyToClipboard", { value: "{{eventData}}" }],
    ["triggerModuleEvent", { name: "moduleEvent" }],
    ["goToURL", { url: "https://example.com" }],
    ["download", { data: "{{eventData}}" }],
  ])("keeps the default values of a %s handler that its comp has fields for", async (actionType, expected) => {
    await addEventHandlerAction.execute(addHandler(`click: ${actionType}`));
    expect(buttonHandlers()[0]).toMatchObject({ handler: { compType: actionType, comp: expected } });
  });

  it.each(["executeComp", "openAppPage"])("adds a %s handler with its blank default configuration", async (actionType) => {
    await addEventHandlerAction.execute(addHandler(`click: ${actionType}`));
    expect(buttonHandlers()[0].handler.compType).toBe(actionType);
  });

  // COV-DEF-182: the default configuration of setTempState and download handlers uses field names their comps do not have, so the defaults are dropped (plans/coverage-defects.md)
  describe.each([
    ["setTempState", "{{eventData}}"],
    ["download", "download.txt"],
  ])("the default configuration of a %s handler", (actionType, writtenDefault) => {
    beforeEach(async () => {
      await addEventHandlerAction.execute(addHandler(`click: ${actionType}`));
    });

    it("is stored as the only handler of the button, without an error (fix-agnostic precondition of COV-DEF-182)", () => {
      expect(buttonHandlers().map((handler) => handler.handler.compType)).toEqual([actionType]);
      expect(buttonHandlers()[0].handler.comp).toEqual(expect.any(Object));
      expect(consoleError).not.toHaveBeenCalled();
    });

    it.failing(`COV-DEF-182 keeps the ${writtenDefault} default that the action writes into a ${actionType} handler`, () => {
      expect(JSON.stringify(buttonHandlers()[0].handler.comp)).toContain(writtenDefault);
    });
  });

  // COV-DEF-177 (same root cause as the move and resize payloads): execute does not apply the validation of its own action
  describe("an action type that the validation of the same action rejects", () => {
    let params: ReturnType<typeof executeParams>;
    beforeEach(async () => {
      params = addHandler("click: explode");
      await addEventHandlerAction.execute(params);
    });

    it("is rejected by the validation (fix-agnostic precondition of COV-DEF-177)", () => {
      expect(addEventHandlerAction.validation!("click: explode")).toContain("Invalid action type");
    });

    it.failing("COV-DEF-177 refuses to store a handler of an unknown action type, instead of storing it and announcing success", () => {
      expect(buttonHandlers()).toEqual([]);
      expect(messages.success).not.toHaveBeenCalled();
      expect(params.onError).toHaveBeenCalled();
    });
  });

  it("reports a component that cannot be looked up in an unusable editor state", async () => {
    const params = executeParams({}, { selectedEditorComponent: BUTTON_NAME, actionValue: "click: message" });
    await addEventHandlerAction.execute(params);
    expect(params.onError).toHaveBeenCalledWith(`Component "${BUTTON_NAME}" not found`);
  });

  it.each([
    ["a component that is not on the page", "ghost"],
    ["a component without events (a container)", "container1"],
  ])("reports %s as not supporting event handlers", async (_label, name) => {
    const params = addHandler("click: message", name);
    await addEventHandlerAction.execute(params);
    expect(params.onError).toHaveBeenCalledWith(`Component "${name}" does not support event handlers`);
    expect(buttonHandlers()).toEqual([]);
  });

  it("reports a value without an action type", async () => {
    const params = addHandler("click");
    await addEventHandlerAction.execute(params);
    expect(params.onError).toHaveBeenCalledWith('Please provide event name and action type in format: "eventName: actionType"');
  });

  it("names the events a component does offer when the event is unknown", async () => {
    const params = addHandler("teleport: message");
    await addEventHandlerAction.execute(params);
    expect(params.onError).toHaveBeenCalledWith(expect.stringMatching(/^Event "teleport" is not available for this component\. Available events: .*click/));
    expect(buttonHandlers()).toEqual([]);
  });

  it("reports a generic failure when the handler cannot be stored", async () => {
    const failureCause = new Error("event store failed");
    const onEvent = app.editorState().getUICompByName(BUTTON_NAME)!.children.comp.children.onEvent;
    const spy = jest.spyOn(onEvent, "dispatch").mockImplementation(() => {
      throw failureCause;
    });
    registerRestorer(() => spy.mockRestore());
    const params = addHandler("click: message");
    await addEventHandlerAction.execute(params);
    expect(consoleError).toHaveBeenCalledWith("Error adding event handler:", failureCause);
    expect(params.onError).toHaveBeenCalledWith("Failed to add event handler. Please try again.");
  });
});
