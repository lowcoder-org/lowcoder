import { CompAction, changeValueAction, CompActionTypes, markNodeInvalidatedByReduce } from "lowcoder-core";
import * as compUtils from "comps/utils";
import _ from "lodash";
import log from "loglevel";
import { registerRestorer } from "test/teardown.test.helpers";
import { CALM_DOWN_TIMEOUT, CLEAR_ACTION_QUEUE_TIMEOUT } from "constants/perf";
import { actionHandlerGenerator, evalUntilNodesSettle, getCompContainer, MAX_EXTRA_EVALUATIONS, nestDispatchHandlerGenerator, useCompContainer, useCompInstance } from "./useCompInstance";
import { act, renderHook } from "@testing-library/react";
import { valueComp } from "comps/generators";
import { ROOT_VIEW_UPDATE_DEBOUNCE, ROOT_VIEW_UPDATE_MAX_WAIT } from "constants/perf";

it("test action handler", (done) => {
  const [actionHandler] = actionHandlerGenerator();
  let cnt = 0;
  const dumAction = changeValueAction(0, true);
  const addOne = {
    action: dumAction,
    reduceFn: () => {
      cnt += 1;
    },
  };

  const addOneDefer = {
    ...addOne,
    action: {
      ...dumAction,
      priority: "defer",
    } as const,
  };

  const clear = {
    ...addOne,
    action: undefined,
  };

  // execute the normal action immediately
  _.range(3).forEach(() => {
    actionHandler(addOne);
  });
  expect(cnt).toBe(3);

  // defer action not executed
  _.range(3).forEach(() => {
    actionHandler(addOneDefer);
  });

  expect(cnt).toBe(3);

  // Clear low priority queue after high priority action
  actionHandler(addOne);

  expect(cnt).toBe(7);

  // last defer action is not executed
  let size = 0;
  _.range(3).forEach(() => {
    size = actionHandler(addOneDefer);
  });

  expect(size).toBe(3);
  expect(cnt).toBe(7);

  setTimeout(() => {
    size = actionHandler(clear);
    expect(cnt).toBe(11);
    expect(size).toBe(0);
    done();
  });

  actionHandler(addOneDefer);
});

test("nestDispatchHandler", () => {
  const handler = nestDispatchHandlerGenerator();
  const result: string[] = [];
  const dispatch = (action: CompAction) => {
    handler(action, (a) => {
      if (a.type !== CompActionTypes.CHANGE_VALUE) {
        return;
      }
      result.push("start" + a.value);
      if (a.value === 1) {
        dispatch(changeValueAction(2, true));
        dispatch(changeValueAction(4, true));
      }
      if (a.value === 2) {
        dispatch(changeValueAction(3, true));
      }
      if (a.value === 4) {
        dispatch(changeValueAction(5, true));
      }
      if (a.value === 6) {
        dispatch(changeValueAction(7, true));
      }
      result.push("end" + a.value);
    });
  };
  dispatch(changeValueAction(1, true));
  dispatch(changeValueAction(6, true));
  expect(result).toStrictEqual([
    "start1",
    "end1",
    "start2",
    "end2",
    "start3",
    "end3",
    "start4",
    "end4",
    "start5",
    "end5",
    "start6",
    "end6",
    "start7",
    "end7",
  ]);
});

describe("useCompInstance view updates", () => {
  /** How often the timer component dispatches its elapsed time: more often than the debounce, so it never settles. */
  const TIMER_INTERVAL = 18;
  /** A container is only created for a truthy initial value. */
  const INITIAL_VALUE = -1;
  const PARAMS = { Comp: valueComp<number>(0), initialValue: INITIAL_VALUE };

  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  async function mount() {
    const hook = renderHook(() => useCompInstance(PARAMS));
    await act(async () => {});
    const container = hook.result.current[1]!;
    const shown = () => hook.result.current[0]!.getView();
    const dispatch = (value: number) => act(() => container.dispatch(container.comp.changeValueAction(value)));
    return { shown, dispatch };
  }

  it("shows a single change once the debounce has passed", async () => {
    const { shown, dispatch } = await mount();

    dispatch(1);
    expect(shown()).toBe(INITIAL_VALUE);
    act(() => jest.advanceTimersByTime(ROOT_VIEW_UPDATE_DEBOUNCE));

    expect(shown()).toBe(1);
  });

  it("keeps showing changes while they arrive faster than the debounce", async () => {
    const { shown, dispatch } = await mount();
    const maxTicksBehind = Math.ceil(ROOT_VIEW_UPDATE_MAX_WAIT / TIMER_INTERVAL);

    for (let tick = 1; tick <= 100; tick++) {
      dispatch(tick);
      act(() => jest.advanceTimersByTime(TIMER_INTERVAL));
      expect({ tick, upToDate: tick - shown() <= maxTicksBehind }).toEqual({ tick, upToDate: true });
    }
  });
});

describe("getCompContainer", () => {
  const NumberComp = valueComp<number>(0);
  const INITIAL = 5;

  async function container(extra: Partial<Parameters<typeof getCompContainer>[0]> = {}) {
    const made = getCompContainer({ Comp: NumberComp, initialValue: INITIAL, ...extra } as any)!;
    await made.init();
    registerRestorer(() => {
      cancelPending(made);
    });
    return made;
  }

  /** The container's own timers: the idle callback of the deferred queue and the calm-down timer. */
  function cancelPending(made: NonNullable<ReturnType<typeof getCompContainer>>) {
    window.clearTimeout(made.clearQueueTimerHandle);
    window.clearTimeout(made.appCalmDownTimerHandle);
  }

  it.each([
    { label: "without an initial value", params: { initialValue: undefined } },
    { label: "with a falsy initial value", params: { initialValue: 0 } },
    { label: "while the comp is not ready", params: { isReady: false } },
  ])("makes no container $label", ({ params }) => {
    expect(getCompContainer({ Comp: NumberComp, initialValue: INITIAL, ...params } as any)).toBeNull();
  });

  it("refuses to dispatch or to set a comp before it was initialized", () => {
    const made = getCompContainer({ Comp: NumberComp, initialValue: INITIAL })!;
    expect(made.initialized).toBe(false);
    expect(() => made.dispatch(changeValueAction(1, false))).toThrow("comp container is not initialized");
    expect(() => made.setComp(made.comp)).toThrow("comp container is not initialized, setComp of container can't be called");
  });

  it("initialises once and answers the same comp to a second or concurrent call", async () => {
    const made = getCompContainer({ Comp: NumberComp, initialValue: INITIAL })!;
    const [first, concurrent] = await Promise.all([made.init(), made.init()]);
    expect(made.initialized).toBe(true);
    expect(made.initializing).toBe(false);
    expect(first.getView()).toBe(INITIAL);
    expect(concurrent).toBeDefined();
    expect(await made.init()).toBe(made.comp);
  });

  it("lets an init handler prepare the comp before it is evaluated and kept", async () => {
    const initHandler = jest.fn(async (comp: InstanceType<typeof NumberComp>) => comp.reduce(changeValueAction(42, false)));
    const made = await container({ initHandler: initHandler as any });
    expect(initHandler).toHaveBeenCalledTimes(1);
    expect(made.comp.getView()).toBe(42);
  });

  it("changes the comp and tells the listeners which actions did it", async () => {
    const made = await container();
    const heard: Array<unknown[] | undefined> = [];
    made.addChangeListener((actions) => heard.push(actions));
    const action = changeValueAction(9, false);

    made.dispatch(action);

    expect(made.comp.getView()).toBe(9);
    expect(heard).toHaveLength(1);
    expect(heard[0]).toEqual([action]);
  });

  it("does not tell the listeners when nothing changed", async () => {
    const made = await container();
    const listener = jest.fn();
    made.addChangeListener(listener);

    made.dispatch(changeValueAction(INITIAL, false));
    made.dispatch();

    expect(listener).not.toHaveBeenCalled();
  });

  it("stops telling a listener that was removed, and keeps the others", async () => {
    const made = await container();
    const removed = jest.fn();
    const kept = jest.fn();
    made.addChangeListener(removed);
    made.addChangeListener(kept);
    made.removeChangeListener(removed);

    made.dispatch(changeValueAction(1, false));

    expect(removed).not.toHaveBeenCalled();
    expect(kept).toHaveBeenCalledTimes(1);
  });

  it("drops an action that the interceptor refuses, and says so", async () => {
    const info = jest.spyOn(log, "info").mockImplementation(() => {});
    registerRestorer(() => info.mockRestore());
    const interceptor = jest.fn((action: CompAction) => (action as any).value !== 7);
    const made = await container({ actionPreInterceptor: interceptor });
    const listener = jest.fn();
    made.addChangeListener(listener);

    made.dispatch(changeValueAction(7, false));
    expect(made.comp.getView()).toBe(INITIAL);
    expect(listener).not.toHaveBeenCalled();
    expect(info).toHaveBeenCalledWith("action dropped because of preInterceptor return false", expect.anything());

    made.dispatch(changeValueAction(8, false));
    expect(made.comp.getView()).toBe(8);
  });

  it("does not consult the interceptor for a dispatch without an action", async () => {
    const interceptor = jest.fn(() => true);
    const made = await container({ actionPreInterceptor: interceptor });
    made.dispatch();
    expect(interceptor).not.toHaveBeenCalled();
  });

  describe("view only apps", () => {
    const editAction = () => changeValueAction(3, true);

    it("reduces an action that edits the dsl as one that does not, and says so", async () => {
      const info = jest.spyOn(log, "info").mockImplementation(() => {});
      registerRestorer(() => info.mockRestore());
      const made = await container({ reduceContext: { readOnly: true } as any });
      const heard: any[] = [];
      made.addChangeListener((actions) => heard.push(...(actions ?? [])));

      made.dispatch(editAction());

      expect(made.comp.getView()).toBe(3);
      expect(heard.map((action) => action.editDSL)).toEqual([false]);
      expect(info).toHaveBeenCalledWith("editDSL should be false in view mode, action: ", expect.anything());
    });

    it("leaves the flag of the action alone in the editor", async () => {
      const made = await container({ reduceContext: { readOnly: false } as any });
      const heard: any[] = [];
      made.addChangeListener((actions) => heard.push(...(actions ?? [])));

      made.dispatch(editAction());

      expect(heard.map((action) => action.editDSL)).toEqual([true]);
    });
  });

  describe("deferred actions", () => {
    beforeEach(() => {
      jest.useFakeTimers();
      registerRestorer(() => jest.useRealTimers());
    });

    const deferred = (value: number) => ({ ...changeValueAction(value, false), priority: "defer" as const });

    it("waits for a later action, or for the idle callback, before it is reduced", async () => {
      const made = await container();

      made.dispatch(deferred(11));
      expect(made.comp.getView()).toBe(INITIAL);

      jest.advanceTimersByTime(CLEAR_ACTION_QUEUE_TIMEOUT);

      expect(made.comp.getView()).toBe(11);
    });

    it("is reduced before an action of normal priority that follows, in order", async () => {
      const made = await container();

      made.dispatch(deferred(11));
      made.dispatch(changeValueAction(12, false));

      expect(made.comp.getView()).toBe(12);
      // the queue is empty: the idle callback has nothing left to apply
      jest.advanceTimersByTime(CLEAR_ACTION_QUEUE_TIMEOUT);
      expect(made.comp.getView()).toBe(12);
    });

    it("the second deferred action replaces the pending idle callback instead of adding one", async () => {
      const made = await container();
      const listener = jest.fn();
      made.addChangeListener(listener);

      made.dispatch(deferred(11));
      made.dispatch(deferred(12));
      jest.advanceTimersByTime(CLEAR_ACTION_QUEUE_TIMEOUT);

      expect(made.comp.getView()).toBe(12);
      expect(listener).toHaveBeenCalledTimes(1);
    });
  });

  describe("the calm down of the app", () => {
    beforeEach(() => {
      jest.useFakeTimers();
      registerRestorer(() => jest.useRealTimers());
    });

    it("is reached when no action arrived for the calm down time, and not before", async () => {
      const info = jest.spyOn(log, "info").mockImplementation(() => {});
      registerRestorer(() => info.mockRestore());
      const made = await container();

      made.dispatch(changeValueAction(1, false));
      expect(made.appCalmDowned).toBe(false);
      jest.advanceTimersByTime(CALM_DOWN_TIMEOUT - 1);
      expect(made.appCalmDowned).toBe(false);
      jest.advanceTimersByTime(1);

      expect(made.appCalmDowned).toBe(true);
      expect(info).toHaveBeenCalledWith("~~~ CALM DOWN ~~~");
    });

    it("starts again with each action", async () => {
      const made = await container();

      made.dispatch(changeValueAction(1, false));
      jest.advanceTimersByTime(CALM_DOWN_TIMEOUT - 1);
      made.dispatch(changeValueAction(2, false));
      jest.advanceTimersByTime(CALM_DOWN_TIMEOUT - 1);
      expect(made.appCalmDowned).toBe(false);
      jest.advanceTimersByTime(1);

      expect(made.appCalmDowned).toBe(true);
    });
  });

  describe("setComp", () => {
    it("ignores the comp the container already holds", async () => {
      const made = await container();
      const listener = jest.fn();
      made.addChangeListener(listener);

      made.setComp(made.comp);

      expect(listener).not.toHaveBeenCalled();
    });

    it("takes a new comp, evaluates it and tells the listeners", async () => {
      const made = await container();
      const heard: unknown[] = [];
      made.addChangeListener((actions) => heard.push(actions));
      const next = made.comp.reduce(changeValueAction(77, false));

      made.setComp(next, [changeValueAction(77, false)]);

      expect(made.comp.getView()).toBe(77);
      expect(heard).toEqual([[expect.objectContaining({ value: 77 })]]);
    });
  });
});

describe("useCompContainer and useCompInstance", () => {
  const NumberComp = valueComp<number>(0);

  it("gives no container and no comp while the comp is not ready", async () => {
    const params = { Comp: NumberComp, initialValue: 4, isReady: false };
    const hook = renderHook(() => useCompInstance(params));
    await act(async () => {});
    expect(hook.result.current).toEqual([null, null]);
  });

  it("keeps the container while the parameters are the same object", async () => {
    const params = { Comp: NumberComp, initialValue: 4 };
    const hook = renderHook(() => useCompContainer(params));
    const first = hook.result.current;
    hook.rerender();
    expect(hook.result.current).toBe(first);
  });

  it("makes a new container for other parameters", async () => {
    const hook = renderHook(({ params }) => useCompContainer(params), {
      initialProps: { params: { Comp: NumberComp, initialValue: 4 } },
    });
    const first = hook.result.current;
    hook.rerender({ params: { Comp: NumberComp, initialValue: 4 } });
    expect(hook.result.current).not.toBe(first);
  });

  it("tells the extra handlers about changes, until the hook goes away", async () => {
    const params = { Comp: NumberComp, initialValue: 4 };
    const handler = jest.fn();
    const handlers = [handler];
    const hook = renderHook(() => useCompInstance(params, handlers));
    await act(async () => {});
    const container = hook.result.current[1]!;

    act(() => container.dispatch(changeValueAction(5, false)));
    expect(handler).toHaveBeenCalledTimes(1);

    hook.unmount();
    container.dispatch(changeValueAction(6, false));
    expect(handler).toHaveBeenCalledTimes(1);
  });
});

describe("evalUntilNodesSettle", () => {
  // the evaluation itself is replaced: only how often it is repeated is under test
  let evaluate: jest.SpyInstance;
  beforeEach(() => {
    evaluate = jest.spyOn(compUtils, "evalAndReduceWithExposing");
  });
  afterEach(() => evaluate.mockRestore());

  const plain = () => ({}) as any;
  const marked = () => markNodeInvalidatedByReduce({}) as any;

  it("evaluates once when the result is not marked", () => {
    evaluate.mockImplementation(() => plain());
    evalUntilNodesSettle(plain());
    expect(evaluate).toHaveBeenCalledTimes(1);
  });

  it("evaluates the marked result again, from that result, until it is no longer marked", () => {
    const first = marked();
    const second = plain();
    evaluate.mockReturnValueOnce(first).mockReturnValueOnce(second);
    expect(evalUntilNodesSettle(plain())).toBe(second);
    expect(evaluate).toHaveBeenCalledTimes(2);
    expect(evaluate.mock.calls[1][0]).toBe(first);
  });

  it("stops when an evaluation gives back the same marked object, there is nothing left to apply", () => {
    const stuck = marked();
    evaluate.mockReturnValue(stuck);
    expect(evalUntilNodesSettle(plain())).toBe(stuck);
    expect(evaluate).toHaveBeenCalledTimes(2);
  });

  it("stops after the extra evaluations are used up when every result stays marked", () => {
    evaluate.mockImplementation(() => marked());
    evalUntilNodesSettle(plain());
    expect(evaluate).toHaveBeenCalledTimes(1 + MAX_EXTRA_EVALUATIONS);
  });
});
