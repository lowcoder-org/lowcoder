import { act, renderHook } from "@testing-library/react";
import { Provider } from "react-redux";
import { ReactNode } from "react";
import {
  changeChildAction,
  changeValueAction,
  wrapChildAction,
  CompAction,
  CompActionTypes,
  customAction,
  multiChangeAction,
  renameAction,
  wrapActionExtraInfo,
} from "lowcoder-core";
import { MultiCompBuilder } from "comps/generators/multi";
import { evalAndReduceWithExposing } from "comps/utils";
import { StringControl } from "comps/controls/codeControl";
import SimpleStringControl from "comps/controls/simpleStringControl";
import { ReduxActionTypes } from "constants/reduxActionConstants";
import { mountComp } from "test/compHarness.test.helpers";
import { createTestStore } from "test/pageHarness.test.helpers";
import { EditorHistory, useAppHistory } from "util/editoryHistory";

const APP_ID = "app-1";
const UNDO_DEBOUNCE_MS = 300;
const SNAPSHOT_DEBOUNCE_MS = 5000;

// a page-like comp: `item` is a named, typed component with a text, `label` a plain value
const ItemComp = new MultiCompBuilder({ name: StringControl, compType: StringControl, text: StringControl }, () => null).build();
const PageComp = new MultiCompBuilder({ item: ItemComp, label: StringControl }, () => null).build();

const pageValue = (label: string, text = "hello") => ({
  item: { name: "button1", compType: "button", text },
  label,
});
// evaluated like the container does it: a control answers `getView()` with its value only after evaluation
const pageComp = (label: string, text?: string) =>
  evalAndReduceWithExposing(new PageComp({ dispatch: () => undefined, value: pageValue(label, text) })) as InstanceType<typeof PageComp>;
const textOf = (comp: InstanceType<typeof PageComp>) => (comp.toJsonValue() as any).item.text;

const advance = (ms: number) => jest.advanceTimersByTime(ms);

describe("EditorHistory.dslChanged", () => {
  it("the first comp only primes the history and reports no change", () => {
    const history = new EditorHistory(jest.fn());
    expect(history.dslChanged(pageComp("a"))).toBe(false);
  });

  it("reports no change for an equal DSL, even in a different comp instance", () => {
    const history = new EditorHistory(jest.fn());
    history.dslChanged(pageComp("a"));
    expect(history.dslChanged(pageComp("a"))).toBe(false);
  });

  it("returns the new JSON value when the DSL differs, and then compares against it", () => {
    const history = new EditorHistory(jest.fn());
    history.dslChanged(pageComp("a"));
    expect(history.dslChanged(pageComp("b"))).toEqual(pageValue("b"));
    expect(history.dslChanged(pageComp("b"))).toBe(false);
    expect(history.dslChanged(pageComp("a"))).toEqual(pageValue("a"));
  });

  it("detects a change deep inside a child", () => {
    const history = new EditorHistory(jest.fn());
    history.dslChanged(pageComp("a", "one"));
    expect(history.dslChanged(pageComp("a", "two"))).toEqual(pageValue("a", "two"));
  });

  it("the comp before the first change becomes the first undo step", () => {
    const setComp = jest.fn();
    const history = new EditorHistory(setComp);
    const primed = pageComp("a");
    history.dslChanged(primed);
    const changed = pageComp("b");
    expect(history.dslChanged(changed)).not.toBe(false);
    history.add(changed);
    history.undo();
    expect(setComp).toHaveBeenCalledWith(primed);
  });
});

describe("EditorHistory undo and redo", () => {
  const first = pageComp("first");
  const second = pageComp("second");
  const third = pageComp("third");

  function filled() {
    const setComp = jest.fn();
    const history = new EditorHistory(setComp);
    history.add(first);
    history.add(second);
    history.add(third);
    return { history, setComp };
  }

  it("do nothing on an empty history", () => {
    const setComp = jest.fn();
    const history = new EditorHistory(setComp);
    history.undo();
    history.redo();
    expect(setComp).not.toHaveBeenCalled();
  });

  it("undo steps back through the comps and stops at the oldest", () => {
    const { history, setComp } = filled();
    history.undo();
    history.undo();
    history.undo();
    history.undo();
    expect(setComp.mock.calls.map((call) => call[0])).toEqual([second, first]);
  });

  it("redo steps forward again and stops at the newest", () => {
    const { history, setComp } = filled();
    history.undo();
    history.undo();
    setComp.mockClear();
    history.redo();
    history.redo();
    history.redo();
    expect(setComp.mock.calls.map((call) => call[0])).toEqual([second, third]);
  });

  it("a new entry after an undo drops what could have been redone", () => {
    const { history, setComp } = filled();
    history.undo();
    const replacement = pageComp("replacement");
    history.add(replacement);
    setComp.mockClear();
    history.redo();
    expect(setComp).not.toHaveBeenCalled();
    history.undo();
    expect(setComp).toHaveBeenCalledWith(second);
  });

  it("keeps the 100 newest comps", () => {
    const setComp = jest.fn();
    const history = new EditorHistory(setComp);
    const comps = Array.from({ length: 105 }, (_, i) => pageComp(`c${i}`));
    comps.forEach((comp) => history.add(comp));
    for (let i = 0; i < 200; i++) history.undo();
    expect(setComp).toHaveBeenCalledTimes(99);
    expect(setComp).toHaveBeenLastCalledWith(comps[5]);
  });
});

describe("EditorHistory timers", () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it("debounceAdd records only the last comp of a burst, 300 ms after it", () => {
    const setComp = jest.fn();
    const history = new EditorHistory(setComp);
    const base = pageComp("base");
    history.add(base);
    const a = pageComp("a");
    const b = pageComp("b");
    history.debounceAdd(a);
    advance(UNDO_DEBOUNCE_MS - 1);
    history.debounceAdd(b);
    advance(UNDO_DEBOUNCE_MS - 1);
    history.undo();
    expect(setComp).not.toHaveBeenCalled(); // nothing but the base is recorded yet
    advance(1);
    history.undo();
    expect(setComp).toHaveBeenCalledTimes(1);
    expect(setComp).toHaveBeenCalledWith(base);
    history.redo();
    expect(setComp).toHaveBeenLastCalledWith(b);
  });

  describe("snapshots", () => {
    const dispatchOf = () => jest.fn();

    it("waits 5 s after the last save and sends one snapshot with the latest DSL", () => {
      const history = new EditorHistory(jest.fn());
      const dispatch = dispatchOf();
      const comp = pageComp("a");
      history.saveSnapshot(comp, pageValue("one"), [renameAction("a", "b")], dispatch, APP_ID);
      advance(SNAPSHOT_DEBOUNCE_MS - 1);
      history.saveSnapshot(comp, pageValue("two"), [renameAction("c", "d")], dispatch, APP_ID);
      advance(SNAPSHOT_DEBOUNCE_MS - 1);
      expect(dispatch).not.toHaveBeenCalled();
      advance(1);
      expect(dispatch).toHaveBeenCalledTimes(1);
      expect(dispatch.mock.calls[0][0]).toMatchObject({
        type: ReduxActionTypes.CREATE_APP_SNAPSHOT,
        payload: { applicationId: APP_ID, dsl: pageValue("two") },
      });
    });

    it("sends nothing when the actions describe no operation", () => {
      const history = new EditorHistory(jest.fn());
      const dispatch = dispatchOf();
      history.saveSnapshot(pageComp("a"), pageValue("a"), [multiChangeAction({}), changeValueAction("x", true)], dispatch, APP_ID);
      advance(SNAPSHOT_DEBOUNCE_MS);
      expect(dispatch).not.toHaveBeenCalled();
    });

    it("lists the components of an action that carries component infos (add, layout, delete)", () => {
      const history = new EditorHistory(jest.fn());
      const dispatch = dispatchOf();
      const action = wrapActionExtraInfo(changeValueAction({}, true), {
        compInfos: [
          { compName: "table1", compType: "table", type: "add" },
          { compName: "text1", compType: "text", type: "delete" },
        ],
      });
      history.saveSnapshot(pageComp("a"), pageValue("a"), [action], dispatch, APP_ID);
      advance(SNAPSHOT_DEBOUNCE_MS);
      expect(dispatch.mock.calls[0][0].payload.context.operations).toEqual([
        { compName: "table1", compType: "table", operation: "add" },
        { compName: "text1", compType: "text", operation: "delete" },
      ]);
    });

    it("prefers the component infos over what the path would say", () => {
      const history = new EditorHistory(jest.fn());
      const dispatch = dispatchOf();
      const action = wrapActionExtraInfo(wrapChildAction("item", wrapChildAction("text", changeValueAction("x", true))), {
        compInfos: [{ compName: "other", compType: "text", type: "layout" }],
      });
      history.saveSnapshot(pageComp("a"), pageValue("a"), [action], dispatch, APP_ID);
      advance(SNAPSHOT_DEBOUNCE_MS);
      expect(dispatch.mock.calls[0][0].payload.context.operations).toEqual([{ compName: "other", compType: "text", operation: "layout" }]);
    });

    it("describes a rename with the old and the new name", () => {
      const history = new EditorHistory(jest.fn());
      const dispatch = dispatchOf();
      history.saveSnapshot(pageComp("a"), pageValue("a"), [renameAction("button1", "submitButton")], dispatch, APP_ID);
      advance(SNAPSHOT_DEBOUNCE_MS);
      expect(dispatch.mock.calls[0][0].payload.context.operations).toEqual([
        { oldName: "button1", compName: "submitButton", operation: "rename" },
      ]);
    });

    it("finds the named component on the path of a value change and calls it a modification", () => {
      const history = new EditorHistory(jest.fn());
      const dispatch = dispatchOf();
      const action = wrapChildAction("item", wrapChildAction("text", changeValueAction("new text", true)));
      history.saveSnapshot(pageComp("a"), pageValue("a"), [action], dispatch, APP_ID);
      advance(SNAPSHOT_DEBOUNCE_MS);
      expect(dispatch.mock.calls[0][0].payload.context.operations).toEqual([
        { compType: "button", compName: "button1", operation: "modify" },
      ]);
    });

    it("stops walking the path at a component that has no children and keeps what it found before", () => {
      const ItemWithLeaf = new MultiCompBuilder({ name: StringControl, compType: StringControl, note: SimpleStringControl }, () => null).build();
      const LeafPage = new MultiCompBuilder({ item: ItemWithLeaf }, () => null).build();
      const comp = evalAndReduceWithExposing(
        new LeafPage({ dispatch: () => undefined, value: { item: { name: "card1", compType: "card", note: "n" } } })
      );
      const history = new EditorHistory(jest.fn());
      const dispatch = dispatchOf();
      const action = wrapChildAction("item", wrapChildAction("note", wrapChildAction("deeper", changeValueAction("x", true))));
      history.saveSnapshot(comp, { item: { name: "card1" } }, [action], dispatch, APP_ID);
      advance(SNAPSHOT_DEBOUNCE_MS);
      expect(dispatch.mock.calls[0][0].payload.context.operations).toEqual([{ compType: "card", compName: "card1", operation: "modify" }]);
    });

    it("treats a custom action on a path like a value change", () => {
      const history = new EditorHistory(jest.fn());
      const dispatch = dispatchOf();
      const action = wrapChildAction("item", wrapChildAction("text", customAction({ some: "value" }, true)));
      history.saveSnapshot(pageComp("a"), pageValue("a"), [action], dispatch, APP_ID);
      advance(SNAPSHOT_DEBOUNCE_MS);
      expect(dispatch.mock.calls[0][0].payload.context.operations).toEqual([
        { compType: "button", compName: "button1", operation: "modify" },
      ]);
    });

    it("names no component for a change of a plain value that sits outside any named component", () => {
      const history = new EditorHistory(jest.fn());
      const dispatch = dispatchOf();
      history.saveSnapshot(pageComp("a"), pageValue("a"), [changeChildAction("label", "b", true)], dispatch, APP_ID);
      advance(SNAPSHOT_DEBOUNCE_MS);
      expect(dispatch).not.toHaveBeenCalled();
    });

    it("does not look past the end of a path that leaves the comp tree", () => {
      const history = new EditorHistory(jest.fn());
      const dispatch = dispatchOf();
      const action = wrapChildAction("missing", wrapChildAction("deeper", changeValueAction("x", true)));
      history.saveSnapshot(pageComp("a"), pageValue("a"), [action], dispatch, APP_ID);
      advance(SNAPSHOT_DEBOUNCE_MS);
      expect(dispatch).not.toHaveBeenCalled();
    });

    it("merges operations of the same kind on the same component across the saves of one window", () => {
      const history = new EditorHistory(jest.fn());
      const dispatch = dispatchOf();
      const modifyText = wrapChildAction("item", wrapChildAction("text", changeValueAction("x", true)));
      history.saveSnapshot(pageComp("a"), pageValue("a"), [modifyText, modifyText], dispatch, APP_ID);
      history.saveSnapshot(pageComp("a"), pageValue("b"), [modifyText, renameAction("button1", "b2")], dispatch, APP_ID);
      advance(SNAPSHOT_DEBOUNCE_MS);
      expect(dispatch.mock.calls[0][0].payload.context.operations).toEqual([
        { compType: "button", compName: "button1", operation: "modify" },
        { oldName: "button1", compName: "b2", operation: "rename" },
      ]);
    });

    it("keeps operations of different kinds on the same component apart", () => {
      const history = new EditorHistory(jest.fn());
      const dispatch = dispatchOf();
      const add = wrapActionExtraInfo(changeValueAction({}, true), { compInfos: [{ compName: "t", compType: "text", type: "add" }] });
      const layout = wrapActionExtraInfo(changeValueAction({}, true), { compInfos: [{ compName: "t", compType: "text", type: "layout" }] });
      history.saveSnapshot(pageComp("a"), pageValue("a"), [add, layout], dispatch, APP_ID);
      advance(SNAPSHOT_DEBOUNCE_MS);
      expect(dispatch.mock.calls[0][0].payload.context.operations.map((o: any) => o.operation)).toEqual(["add", "layout"]);
    });

    it("empties the queue after sending, so the next snapshot only holds new operations", () => {
      const history = new EditorHistory(jest.fn());
      const dispatch = dispatchOf();
      history.saveSnapshot(pageComp("a"), pageValue("a"), [renameAction("a", "b")], dispatch, APP_ID);
      advance(SNAPSHOT_DEBOUNCE_MS);
      history.saveSnapshot(pageComp("a"), pageValue("a"), [renameAction("c", "d")], dispatch, APP_ID);
      advance(SNAPSHOT_DEBOUNCE_MS);
      expect(dispatch).toHaveBeenCalledTimes(2);
      expect(dispatch.mock.calls[1][0].payload.context.operations).toEqual([{ oldName: "c", compName: "d", operation: "rename" }]);
    });

    it("only an action type the history understands produces operations", () => {
      const history = new EditorHistory(jest.fn());
      const dispatch = dispatchOf();
      const other = { type: CompActionTypes.UPDATE_NODES_V2, path: ["item"], editDSL: true } as unknown as CompAction;
      history.saveSnapshot(pageComp("a"), pageValue("a"), [other], dispatch, APP_ID);
      advance(SNAPSHOT_DEBOUNCE_MS);
      expect(dispatch).not.toHaveBeenCalled();
    });
  });
});

describe("useAppHistory", () => {
  beforeEach(() => jest.spyOn(console, "log").mockImplementation(() => undefined));

  async function setup(options: { readOnly?: boolean; blockEditing?: boolean } = {}) {
    const mounted = await mountComp(PageComp, pageValue("start", "start"));
    const { store } = createTestStore();
    const snapshots = jest.spyOn(store, "dispatch");
    const added = jest.spyOn(mounted.container, "addChangeListener");
    const removed = jest.spyOn(mounted.container, "removeChangeListener");
    // listeners registered on the container and not removed again
    const liveListeners = () => {
      const live = new Set(added.mock.calls.map((call) => call[0] as unknown));
      removed.mock.calls.forEach((call) => live.delete(call[0] as unknown));
      return live.size;
    };
    const wrapper = ({ children }: { children: ReactNode }) => <Provider store={store}>{children}</Provider>;
    const hook = renderHook(
      ({ readOnly, blockEditing }) => useAppHistory(mounted.container, readOnly, APP_ID, blockEditing),
      { wrapper, initialProps: { readOnly: options.readOnly ?? false, blockEditing: options.blockEditing } }
    );
    jest.useFakeTimers();
    const edit = (text: string) => act(() => mounted.dispatch(wrapChildAction("item", changeChildAction("text", text, true))));
    const labelNow = () => textOf(mounted.container.comp as InstanceType<typeof PageComp>);
    const snapshotActions = () => snapshots.mock.calls.map((call) => call[0] as any).filter((a) => a.type === ReduxActionTypes.CREATE_APP_SNAPSHOT);
    return { ...mounted, ...hook, edit, labelNow, snapshotActions, liveListeners };
  }

  afterEach(() => jest.useRealTimers());

  it("returns no history without a container", () => {
    const { store } = createTestStore();
    const wrapper = ({ children }: { children: ReactNode }) => <Provider store={store}>{children}</Provider>;
    const { result } = renderHook(() => useAppHistory(undefined as any, false, APP_ID), { wrapper });
    expect(result.current).toBeUndefined();
  });

  it("records edits so that undo and redo move the container between them", async () => {
    const { edit, labelNow, result } = await setup();
    edit("one"); // primes the history with this state
    expect(labelNow()).toBe("one");
    edit("two");
    act(() => {
      advance(UNDO_DEBOUNCE_MS);
    });
    edit("three");
    act(() => {
      advance(UNDO_DEBOUNCE_MS);
    });
    expect(labelNow()).toBe("three");
    act(() => result.current?.undo());
    expect(labelNow()).toBe("two");
    act(() => result.current?.undo());
    expect(labelNow()).toBe("one");
    act(() => result.current?.undo());
    expect(labelNow()).toBe("one"); // the oldest recorded state
    act(() => result.current?.redo());
    act(() => result.current?.redo());
    expect(labelNow()).toBe("three");
  });

  it("saves a snapshot of the edited DSL for the application after the quiet period", async () => {
    const { edit, snapshotActions } = await setup();
    edit("one");
    edit("two");
    act(() => {
      advance(SNAPSHOT_DEBOUNCE_MS);
    });
    const actions = snapshotActions();
    expect(actions).toHaveLength(1);
    expect(actions[0].payload.applicationId).toBe(APP_ID);
    expect(actions[0].payload.dsl).toEqual(pageValue("start", "two"));
  });

  it("does not record while read-only", async () => {
    const { edit, labelNow, result, snapshotActions } = await setup({ readOnly: true });
    edit("one");
    edit("two");
    act(() => {
      advance(SNAPSHOT_DEBOUNCE_MS);
    });
    act(() => result.current?.undo());
    expect(labelNow()).toBe("two"); // nothing was recorded, so there is nothing to go back to
    expect(snapshotActions()).toHaveLength(0);
  });

  it("does not record while editing is blocked", async () => {
    const { edit, snapshotActions } = await setup({ blockEditing: true });
    edit("one");
    edit("two");
    act(() => {
      advance(SNAPSHOT_DEBOUNCE_MS);
    });
    expect(snapshotActions()).toHaveLength(0);
  });

  it("starts recording when read-only is switched off, and keeps the same history object", async () => {
    const { edit, result, rerender, snapshotActions } = await setup({ readOnly: true });
    const history = result.current;
    edit("ignored");
    rerender({ readOnly: false, blockEditing: undefined });
    expect(result.current).toBe(history); // flipping the mode does not reset the undo stack
    edit("one");
    edit("two");
    act(() => {
      advance(SNAPSHOT_DEBOUNCE_MS);
    });
    expect(snapshotActions()).toHaveLength(1);
  });

  it("stops listening when unmounted, and does not stack listeners over re-renders", async () => {
    const { edit, unmount, rerender, snapshotActions, liveListeners } = await setup();
    expect(liveListeners()).toBe(1);
    rerender({ readOnly: false, blockEditing: false });
    expect(liveListeners()).toBe(1);
    rerender({ readOnly: false, blockEditing: undefined });
    expect(liveListeners()).toBe(1);
    edit("one");
    edit("two");
    act(() => {
      advance(SNAPSHOT_DEBOUNCE_MS);
    });
    expect(snapshotActions()).toHaveLength(1);
    unmount();
    expect(liveListeners()).toBe(0);
    edit("three");
    edit("four");
    act(() => {
      advance(SNAPSHOT_DEBOUNCE_MS);
    });
    expect(snapshotActions()).toHaveLength(1);
  });
});
