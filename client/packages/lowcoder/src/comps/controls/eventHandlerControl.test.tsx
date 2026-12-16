import { render, screen, waitFor, within } from "@testing-library/react";
import { evalAndReduce } from "comps/utils";
import { trans } from "i18n";
import { EditorContext } from "comps/editorState";
import { createEditorStore, EditorStoreProvider } from "comps/editorStore";
import { registerRestorer, restoreProperty } from "test/teardown.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { renderControl } from "test/controls/controls.test.helpers";
import { wrapWithPromiseHandling } from "util/promiseUtils";
import { ActionSelectorControl } from "./actionSelector/actionSelectorControl";
import * as eventModule from "./eventHandlerControl";
import {
  clickEvent,
  doubleClickEvent,
  eventHandlerControl,
  focusEvent,
  rightClickEvent,
  EventConfigType,
} from "./eventHandlerControl";

const CLICK = "click";
const FOCUS = "focus";
const EVENTS: readonly EventConfigType[] = [clickEvent, focusEvent];
const SINGLE_EVENT: readonly EventConfigType[] = [clickEvent];
const NO_ACTION = { compType: "empty", comp: {}, condition: "", slowdown: "debounce", delay: "" };
const SCRIPT_ACTION = { compType: "runScript", comp: { script: "return 7" }, condition: "", slowdown: "debounce", delay: "" };
const MENU_ICON = "icon-three-point.svg";

const Control = eventHandlerControl(EVENTS);
const QueryControl = eventHandlerControl(EVENTS, "query");

// the code editors of a property view read the names in scope from the editor state
const editorState = (extra: Record<string, unknown> = {}) => ({ nameAndExposingInfo: () => ({}), isModule: () => false,
  getQueriesComp: () => ({ getView: () => [firstQuery] }),
  getModuleLayoutComp: () => undefined,
  ...extra,
});
const firstQuery = {
  children: {
    name: { getView: () => "query1" },
    variables: { toJsonValue: () => [{ key: "id" }, { key: "page" }] },
  },
};

function silenceConsoleError() {
  const spy = jest.spyOn(console, "error").mockImplementation(() => undefined);
  registerRestorer(() => spy.mockRestore());
  return spy;
}

/** Control that reduces its own dispatched actions (promise handling included), built from `value`. */
function selfReducing(Ctor: new (p: any) => any, value: unknown) {
  const ref: { comp: any } = { comp: undefined };
  const dispatch = wrapWithPromiseHandling((action: any) => {
    ref.comp = evalAndReduce(ref.comp.reduce(action));
  });
  ref.comp = evalAndReduce(new Ctor({ value, dispatch }));
  return ref;
}

describe("event handler view", () => {
  it("runs the handlers bound to the event and resolves with their results, in order", async () => {
    const ref = selfReducing(Control, [
      { name: CLICK, handler: SCRIPT_ACTION },
      { name: FOCUS, handler: { ...SCRIPT_ACTION, comp: { script: "return 'focus'" } } },
      { name: CLICK, handler: { ...SCRIPT_ACTION, comp: { script: "return 8" } } },
    ]);
    await expect(ref.comp.getView()(CLICK)).resolves.toEqual([7, 8]);
    await expect(ref.comp.getView()(FOCUS)).resolves.toEqual(["focus"]);
  });

  it("resolves with nothing for an event nobody listens to", async () => {
    const ref = selfReducing(Control, [{ name: CLICK, handler: SCRIPT_ACTION }]);
    await expect(ref.comp.getView()("blur")).resolves.toEqual([]);
  });

  it("isBind tells whether any handler listens to the event", () => {
    const comp = evalAndReduce(new Control({ value: [{ name: CLICK, handler: NO_ACTION }] } as any));
    expect(comp.isBind(CLICK)).toBe(true);
    expect(comp.isBind(FOCUS)).toBe(false);
    expect(evalAndReduce(new Control({ value: [] })).isBind(CLICK)).toBe(false);
  });

  it("a handler that throws synchronously is logged and rejects the event's promise", async () => {
    const consoleError = silenceConsoleError();
    const failure = new Error("sync failure");
    const getView = jest.spyOn(ActionSelectorControl.prototype, "getView").mockReturnValue((() => {
      throw failure;
    }) as any);
    registerRestorer(() => getView.mockRestore());
    const comp = evalAndReduce(new Control({ value: [{ name: CLICK, handler: NO_ACTION }] } as any));
    await expect(comp.getView()(CLICK)).rejects.toBe(failure);
    expect(consoleError).toHaveBeenCalledWith("Error in event handler:", expect.anything());
  });

  it("the control remembers the event names it was built for", () => {
    expect(new Control({ value: [] }).getEventNames()).toBe(EVENTS);
  });
});

describe("event handler property view", () => {
  const optionTexts = () => Array.from(document.querySelectorAll(".ant-select-item-option")).map((o) => o.textContent);

  function view(value: unknown, options: Record<string, unknown> = {}, state: unknown = editorState()) {
    return renderControl(Control, value, (comp) => comp.propertyView(options), { editorState: state });
  }

  it("shows the empty-state row for no handlers, with the default title", () => {
    view([]);
    expect(screen.getByText(trans("eventHandler.eventHandlers"))).toBeInTheDocument();
    expect(screen.getByText(trans("eventHandler.emptyEventHandlers"))).toBeInTheDocument();
  });

  it("uses the title it is given", () => {
    view([], { title: "My events" });
    expect(screen.getByText("My events")).toBeInTheDocument();
  });

  it("the empty-state row adds a handler that runs the selected (or first) query with blank variables", async () => {
    const user = setupUser();
    const host = view([], {}, editorState({ selectedOrFirstQueryComp: () => firstQuery }));
    await user.click(screen.getByText(trans("eventHandler.emptyEventHandlers")));
    const added = host.comp().toJsonValue() as any[];
    expect(added).toHaveLength(1);
    expect(added[0].name).toBe(CLICK);
    expect(added[0].handler.compType).toBe("executeQuery");
    expect(added[0].handler.comp.queryName).toBe("query1");
    expect(added[0].handler.comp.queryVariables.map((v: any) => v.key)).toEqual(["id", "page"]);
  });

  it("the add link adds the handler for the first configured event", async () => {
    const user = setupUser();
    const host = view([], {}, editorState({ selectedOrFirstQueryComp: () => undefined }));
    await user.click(screen.getByText(trans("addItem")));
    const added = host.comp().toJsonValue() as any[];
    expect(added.map((a) => a.name)).toEqual([CLICK]);
    expect(added[0].handler.compType).toBe("executeQuery");
    // no query is selected, so none is named
    expect(added[0].handler.comp.queryName ?? "").toBe("");
  });

  it("in a Lowcoder org build a new handler shows a message instead of running a query", async () => {
    restoreProperty(window, "__LOWCODER_ORG__", Object.getOwnPropertyDescriptor(window, "__LOWCODER_ORG__"));
    (window as any).__LOWCODER_ORG__ = true;
    const user = setupUser();
    const host = view([], {}, editorState({ selectedOrFirstQueryComp: () => firstQuery }));
    await user.click(screen.getByText(trans("addItem")));
    expect((host.comp().toJsonValue() as any[])[0].handler.compType).toBe("message");
  });

  it("lists the handlers by event and action, and a freshly added one opens its editing popover", async () => {
    const user = setupUser();
    view([{ name: FOCUS, handler: SCRIPT_ACTION }]);
    expect(screen.getByText(trans("event.focus"))).toBeInTheDocument();
    expect(screen.getByText(trans("eventHandler.runScript"))).toBeInTheDocument();
    // not opened until it is clicked
    expect(screen.queryByText(trans("eventHandler.action"))).not.toBeInTheDocument();
    await user.click(screen.getByText(trans("event.focus")));
    expect(await screen.findByText(trans("eventHandler.action"))).toBeInTheDocument();
    // the event select appears since there is more than one event
    expect(screen.getByText(trans("eventHandler.event"))).toBeInTheDocument();
  });

  it("a newly added handler's popover is open at once", async () => {
    const user = setupUser();
    view([], {}, editorState({ selectedOrFirstQueryComp: () => firstQuery }));
    await user.click(screen.getByText(trans("addItem")));
    expect(await screen.findByText(trans("eventHandler.action"))).toBeInTheDocument();
  });

  it("duplicates and deletes a handler from its menu", async () => {
    const user = setupUser();
    const host = view([
      { name: CLICK, handler: SCRIPT_ACTION },
      { name: FOCUS, handler: NO_ACTION },
    ]);
    const menus = screen.getAllByText(MENU_ICON);
    await user.click(menus[0]);
    await user.click(await screen.findByText("Duplicate"));
    expect((host.comp().toJsonValue() as any[]).map((h) => h.name)).toEqual([CLICK, FOCUS, CLICK]);

    await user.click(screen.getAllByText(MENU_ICON)[1]);
    const deletes = await screen.findAllByText("Delete");
    await user.click(deletes[deletes.length - 1]);
    expect((host.comp().toJsonValue() as any[]).map((h) => h.name)).toEqual([CLICK, CLICK]);
  });

  it("changing the event of a handler stores it", async () => {
    const user = setupUser();
    const host = view([{ name: CLICK, handler: NO_ACTION }]);
    await user.click(screen.getByText(trans("event.click")));
    await screen.findByText(trans("eventHandler.event"));
    const combo = screen.getAllByRole("combobox")[0];
    await user.click(combo);
    expect(optionTexts()).toEqual([trans("event.click"), trans("event.focus")]);
    await user.click(within(document.querySelector(".ant-select-dropdown") as HTMLElement).getByText(trans("event.focus")));
    expect((host.comp().toJsonValue() as any[])[0].name).toBe(FOCUS);
  });

  it("inline with a single event shows a sentence about that event instead of an event select", () => {
    renderControl(
      eventHandlerControl(SINGLE_EVENT),
      [{ name: CLICK, handler: NO_ACTION }],
      (comp) => comp.propertyView({ inline: true }),
      { editorState: editorState() }
    );
    expect(screen.getByText(trans("eventHandler.inlineEventTitle", { eventName: "click" }))).toBeInTheDocument();
    expect(screen.queryByText(trans("eventHandler.event"))).not.toBeInTheDocument();
    // no popover chrome around inline items
    expect(screen.queryByText(MENU_ICON)).not.toBeInTheDocument();
  });

  it("inline with a handler for an event the control does not offer shows the sentence without an event name", () => {
    renderControl(
      eventHandlerControl(SINGLE_EVENT),
      [{ name: "unknownEvent", handler: NO_ACTION }],
      (comp) => comp.propertyView({ inline: true }),
      { editorState: editorState() }
    );
    expect(screen.getByText(trans("eventHandler.inlineEventTitle", { eventName: "" }).trim())).toBeInTheDocument();
  });

  it("inline with several events shows the event select and the action", () => {
    view([{ name: CLICK, handler: NO_ACTION }], { inline: true });
    expect(screen.getByText(trans("eventHandler.event"))).toBeInTheDocument();
    expect(screen.getByText(trans("eventHandler.action"))).toBeInTheDocument();
  });

  it("inline without handlers shows the empty row, which adds one", async () => {
    const user = setupUser();
    const host = view([], { inline: true }, editorState({ selectedOrFirstQueryComp: () => firstQuery }));
    await user.click(screen.getByText(trans("eventHandler.emptyEventHandlers")));
    expect(host.comp().toJsonValue()).toHaveLength(1);
  });

  it("the eventConfigs of the property view override the ones the control was built for", () => {
    renderControl(
      Control,
      [{ name: CLICK, handler: NO_ACTION }],
      (comp) => comp.propertyView({ eventConfigs: SINGLE_EVENT, inline: true }),
      { editorState: editorState() }
    );
    // one configured event: inline sentence, no select
    expect(screen.getByText(trans("eventHandler.inlineEventTitle", { eventName: "click" }))).toBeInTheDocument();
  });

  it("a query-type control adds handlers through its link, named after the first event only", async () => {
    const user = setupUser();
    const host = renderControl(QueryControl, [], (comp) => comp.propertyView(), { editorState: editorState() });
    await user.click(screen.getByText(trans("addItem")));
    expect(host.comp().toJsonValue()).toEqual([expect.objectContaining({ name: CLICK })]);
    // the query variant does not preselect an action
    expect((host.comp().toJsonValue() as any[])[0].handler.compType).toBe("empty");
  });

  // COV-DEF-265: an event handler control with no event configs cannot render its property view
  describe("without event configs", () => {
    const NoEvents = eventHandlerControl();
    const noEventsComp = () => evalAndReduce(new NoEvents({ value: [] }));

    it("the control itself works", () => {
      expect(noEventsComp().isBind(CLICK)).toBe(false);
      expect(noEventsComp().getEventNames()).toBeUndefined();
    });

    it.failing("COV-DEF-265: the property view renders (an empty event list is a valid configuration)", () => {
      silenceConsoleError();
      const tree = (
        <EditorStoreProvider store={createEditorStore()}>
          <EditorContext.Provider value={editorState() as any}>{noEventsComp().propertyView()}</EditorContext.Provider>
        </EditorStoreProvider>
      );
      expect(() => render(tree)).not.toThrow(TypeError);
    });
  });
});

describe("event configs", () => {
  const configs = Object.entries(eventModule).filter(
    (entry): entry is [string, EventConfigType] =>
      typeof entry[1] === "object" && entry[1] !== null && "value" in entry[1] && "label" in entry[1]
  );
  const controls = Object.entries(eventModule).filter(([name]) => /EventHandlerControl$/.test(name));

  it("exports its configs with a label, a value and a description each", () => {
    expect(configs.length).toBeGreaterThan(50);
    configs.forEach(([name, config]) => {
      expect([name, typeof config.label, config.value.length > 0, typeof config.description]).toEqual([name, "string", true, "string"]);
    });
  });

  it.each(controls.filter(([name]) => name !== "ClickEventHandlerControl"))(
    "%s offers events with distinct names",
    (_name, Ctor: any) => {
      const names = new Ctor({ value: [] }).getEventNames().map((event: EventConfigType) => event.value);
      expect(new Set(names).size).toBe(names.length);
    }
  );

  it("the click control offers click, double click and right click", () => {
    const names = new eventModule.ClickEventHandlerControl({ value: [] }).getEventNames()!.map((e: EventConfigType) => e.label);
    expect(names).toEqual([clickEvent.label, doubleClickEvent.label, rightClickEvent.label]);
  });

  // COV-DEF-264: rightClickEvent.value is copied from doubleClickEvent
  it("precondition: the click control offers the three events by name", () => {
    const names = new eventModule.ClickEventHandlerControl({ value: [] }).getEventNames()!.map((e: EventConfigType) => e.value);
    expect(names).toHaveLength(3);
    expect(names.slice(0, 2)).toEqual(["click", "doubleClick"]);
  });

  it("precondition: the double click event is named 'doubleClick'", () => {
    expect(doubleClickEvent.value).toBe("doubleClick");
  });

  it.failing("COV-DEF-264: right click and double click are different events", () => {
    expect(rightClickEvent.value).not.toBe(doubleClickEvent.value);
  });
});
