import { act } from "@testing-library/react";
import { CompAction, customAction, updateActionContextAction } from "lowcoder-core";
import { evalAndReduce } from "comps/utils";
import { registerRestorer } from "test/teardown.test.helpers";
import { wrapWithPromiseHandling } from "util/promiseUtils";
import { ActionSelectorControl, isTriggerAction } from "./actionSelectorControl";
import { RunScriptAction } from "./runScript";
import { render } from "@testing-library/react";

const URL_ACTION = { compType: "goToURL", comp: { url: "https://example.test/" }, condition: "", slowdown: "debounce", delay: "" };
const DELAY_MS = 100;

function spyWindowOpen() {
  const open = jest.spyOn(window, "open").mockImplementation(() => null);
  registerRestorer(() => open.mockRestore());
  return open;
}

/** A selector that reduces what it dispatches, with promise handling, the way the comp container does. */
function selfReducing(value: unknown) {
  const ref: { comp: any; actions: CompAction[] } = { comp: undefined, actions: [] };
  const dispatch = wrapWithPromiseHandling((action: CompAction) => {
    ref.actions.push(action);
    ref.comp = evalAndReduce(ref.comp.reduce(action));
  });
  ref.comp = evalAndReduce(new ActionSelectorControl({ value, dispatch } as any));
  return ref;
}

describe("the empty action", () => {
  it("runs without doing anything", async () => {
    const ref = selfReducing({ compType: "empty", comp: {}, condition: "", slowdown: "debounce", delay: "" });
    await expect(ref.comp.getView()()).resolves.toBeUndefined();
  });
});

describe("triggering", () => {
  it("what the view dispatches is a trigger action, and nothing else is", () => {
    const dispatch = jest.fn();
    const comp = evalAndReduce(new ActionSelectorControl({ value: URL_ACTION, dispatch } as any));
    void comp.getView()();
    const [action] = dispatch.mock.calls[0];
    expect(isTriggerAction(action)).toBe(true);
    expect(isTriggerAction({ type: "custom", path: [], editDSL: false, value: { type: "other" } } as any)).toBe(false);
    expect(isTriggerAction(updateActionContextAction({}) as any)).toBe(false);
  });

  it("a context set by a broadcast is carried by the trigger, and the carried function is run instead of the action's own", async () => {
    const open = spyWindowOpen();
    const ref = selfReducing(URL_ACTION);
    ref.comp = ref.comp.reduce(updateActionContextAction({ currentRow: { id: 1 } } as any));
    await ref.comp.getView()();
    const trigger = ref.actions.find(isTriggerAction)!;
    expect((trigger.value as any).context).toEqual({ currentRow: { id: 1 } });
    // the carried function is the view of the dispatching comp's action, so the action ran once
    expect(open).toHaveBeenCalledTimes(1);
  });

  it("an action triggered with a context and its own function runs that function, not the receiver's", () => {
    const open = spyWindowOpen();
    const ref = selfReducing(URL_ACTION);
    const func = jest.fn(() => "from-context");
    ref.comp.reduce(customAction({ type: "actionTriggered", context: { any: true }, func }, false));
    expect(func).toHaveBeenCalledTimes(1);
    expect(open).not.toHaveBeenCalled();
  });

  it("without a context the trigger's function is ignored and the receiver's own action runs", () => {
    const open = spyWindowOpen();
    const ref = selfReducing(URL_ACTION);
    const func = jest.fn();
    ref.comp.reduce(customAction({ type: "actionTriggered", context: undefined, func }, false));
    expect(func).not.toHaveBeenCalled();
    expect(open).toHaveBeenCalledTimes(1);
  });
});

describe("slowing down", () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it("debounce: calls inside the delay run the action once, after the delay", async () => {
    const open = spyWindowOpen();
    const ref = selfReducing({ ...URL_ACTION, slowdown: "debounce", delay: `${DELAY_MS}ms` });
    const view = ref.comp.getView();
    void view();
    void view();
    expect(open).not.toHaveBeenCalled();
    await act(async () => {
      jest.advanceTimersByTime(DELAY_MS - 1);
    });
    expect(open).not.toHaveBeenCalled();
    await act(async () => {
      jest.advanceTimersByTime(1);
    });
    expect(open).toHaveBeenCalledTimes(1);
  });

  it("throttle: the first call runs at once and calls inside the delay are dropped", async () => {
    const open = spyWindowOpen();
    const ref = selfReducing({ ...URL_ACTION, slowdown: "throttle", delay: `${DELAY_MS}ms` });
    const view = ref.comp.getView();
    void view();
    expect(open).toHaveBeenCalledTimes(1);
    void view();
    await act(async () => {
      jest.advanceTimersByTime(DELAY_MS * 2);
    });
    expect(open).toHaveBeenCalledTimes(1);
  });
});

describe("RunScriptAction base class", () => {
  it("draws nothing through the generic property view of its builder", () => {
    const { container } = render(<>{new RunScriptAction({}).getPropertyView()}</>);
    expect(container).toBeEmptyDOMElement();
  });
});
