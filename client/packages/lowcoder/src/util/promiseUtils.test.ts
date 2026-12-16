import { CompAction } from "lowcoder-core";
import {
  getPromiseAfterDispatch,
  getPromiseAfterExecuteDispatch,
  getPromiseParams,
  handlePromiseAfterResult,
  handlePromiseAndDispatch,
  wrapWithPromiseHandling,
} from "util/promiseUtils";

const action = (type: string): CompAction => ({ type, path: [], editDSL: false }) as unknown as CompAction;
const ACTION = action("test-action");
const NEXT_ACTION = action("next-action");
const NOT_HANDLED = "not handled";

/** A dispatch that reduces at once through `wrapWithPromiseHandling`, as the comp container does. */
function reducingDispatch(reduce: (action: CompAction) => void) {
  const wrapped = wrapWithPromiseHandling(reduce);
  return jest.fn((a: CompAction) => wrapped(a));
}

describe("getPromiseParams", () => {
  it("is undefined for an action that carries none", () => {
    expect(getPromiseParams(ACTION)).toBeUndefined();
  });
});

describe("wrapWithPromiseHandling", () => {
  it("runs the reducer directly for a plain action", () => {
    const reduce = jest.fn();
    wrapWithPromiseHandling(reduce)(ACTION);
    expect(reduce).toHaveBeenCalledWith(ACTION);
  });

  it("runs the reducer inside the promise's reduce wrapper for an action made by getPromiseAfterDispatch", async () => {
    let seen: CompAction | undefined;
    const dispatch = reducingDispatch((a) => {
      seen = a;
      handlePromiseAfterResult(a, "done");
    });
    await expect(getPromiseAfterDispatch(dispatch, ACTION)).resolves.toBe("done");
    expect(seen?.type).toBe(ACTION.type);
  });
});

describe("getPromiseAfterDispatch", () => {
  it("dispatches a copy carrying the promise parameters, not the original object", () => {
    const dispatch = jest.fn();
    const pending = getPromiseAfterDispatch(dispatch, ACTION);
    expect(dispatch).toHaveBeenCalledTimes(1);
    const sent = dispatch.mock.calls[0][0];
    expect(sent).not.toBe(ACTION);
    expect(sent).toMatchObject({ type: ACTION.type });
    expect(getPromiseParams(ACTION)).toBeUndefined();
    expect(getPromiseParams(sent)).toEqual(
      expect.objectContaining({
        resolve: expect.any(Function),
        reject: expect.any(Function),
        setHandled: expect.any(Function),
        reduceWrapper: expect.any(Function),
      })
    );
    getPromiseParams(sent)?.resolve("later");
    return expect(pending).resolves.toBe("later");
  });

  it("passes the options to the parameters", () => {
    const dispatch = jest.fn();
    getPromiseAfterDispatch(dispatch, ACTION, { autoHandleAfterReduce: true, notHandledError: "custom" });
    expect(getPromiseParams(dispatch.mock.calls[0][0])).toMatchObject({ autoHandleAfterReduce: true, notHandledError: "custom" });
  });

  it("rejects with 'not handled' when the reducer neither handles the action nor auto-handling is on", async () => {
    const dispatch = reducingDispatch(() => undefined);
    await expect(getPromiseAfterDispatch(dispatch, ACTION)).rejects.toBe(NOT_HANDLED);
  });

  it("rejects with the configured message instead", async () => {
    const dispatch = reducingDispatch(() => undefined);
    await expect(getPromiseAfterDispatch(dispatch, ACTION, { notHandledError: "nobody listens" })).rejects.toBe("nobody listens");
  });

  it("resolves with undefined after the reduction when auto-handling is on", async () => {
    const reduce = jest.fn();
    const dispatch = reducingDispatch(reduce);
    await expect(getPromiseAfterDispatch(dispatch, ACTION, { autoHandleAfterReduce: true })).resolves.toBeUndefined();
    expect(reduce).toHaveBeenCalledTimes(1);
  });

  it("rejects with the error a reducer throws, and does not rethrow it to the dispatcher", async () => {
    const failure = new Error("reducer failed");
    const dispatch = reducingDispatch(() => {
      throw failure;
    });
    await expect(getPromiseAfterDispatch(dispatch, ACTION)).rejects.toBe(failure);
  });

  it("an action that was handled by a result is not rejected afterwards, even without auto-handling", async () => {
    const dispatch = reducingDispatch((a) => handlePromiseAfterResult(a, 5));
    await expect(getPromiseAfterDispatch(dispatch, ACTION)).resolves.toBe(5);
  });

  it("the first outcome wins: auto-handling does not override a result that is still pending", async () => {
    let finish: (value: string) => void = () => undefined;
    const dispatch = reducingDispatch((a) => handlePromiseAfterResult(a, new Promise<string>((resolve) => (finish = resolve))));
    const pending = getPromiseAfterDispatch(dispatch, ACTION, { autoHandleAfterReduce: true });
    let settled = false;
    pending.then(() => (settled = true));
    await Promise.resolve();
    expect(settled).toBe(false); // the handler claimed the action, so no auto-resolve happened
    finish("late result");
    await expect(pending).resolves.toBe("late result");
  });
});

describe("getPromiseAfterExecuteDispatch", () => {
  it("leaves the dispatch to the executor", async () => {
    const dispatch = reducingDispatch((a) => handlePromiseAfterResult(a, "executed"));
    let run: () => void = () => undefined;
    const executor = jest.fn((f: () => void) => {
      run = f;
    });
    const pending = getPromiseAfterExecuteDispatch(executor, dispatch, ACTION);
    expect(executor).toHaveBeenCalledTimes(1);
    expect(dispatch).not.toHaveBeenCalled();
    run();
    expect(dispatch).toHaveBeenCalledTimes(1);
    await expect(pending).resolves.toBe("executed");
  });

  it("forwards the options", async () => {
    const dispatch = reducingDispatch(() => undefined);
    const pending = getPromiseAfterExecuteDispatch((f) => f(), dispatch, ACTION, { notHandledError: "executor says no" });
    await expect(pending).rejects.toBe("executor says no");
  });
});

describe("handlePromiseAndDispatch", () => {
  it("dispatches the new action as it is when the original carries no promise", () => {
    const dispatch = jest.fn();
    handlePromiseAndDispatch(ACTION, dispatch, NEXT_ACTION);
    expect(dispatch).toHaveBeenCalledTimes(1);
    expect(dispatch).toHaveBeenCalledWith(NEXT_ACTION);
    expect(getPromiseParams(dispatch.mock.calls[0][0])).toBeUndefined();
  });

  it("moves the promise to the new action and marks the original handled", async () => {
    const seen: string[] = [];
    const dispatch = reducingDispatch((a) => {
      seen.push(a.type);
      if (a.type === ACTION.type) {
        handlePromiseAndDispatch(a, dispatch, NEXT_ACTION);
      } else {
        handlePromiseAfterResult(a, "from next");
      }
    });
    await expect(getPromiseAfterDispatch(dispatch, ACTION)).resolves.toBe("from next");
    expect(seen).toEqual([ACTION.type, NEXT_ACTION.type]);
  });

  it("marks the original handled, so it is not rejected while the result of the new action is still pending", async () => {
    let finish: (value: string) => void = () => undefined;
    const dispatch = reducingDispatch((a) => {
      if (a.type === ACTION.type) {
        handlePromiseAndDispatch(a, dispatch, NEXT_ACTION);
      } else {
        handlePromiseAfterResult(a, new Promise<string>((resolve) => (finish = resolve)));
      }
    });
    const pending = getPromiseAfterDispatch(dispatch, ACTION);
    let rejected = false;
    pending.catch(() => (rejected = true));
    await Promise.resolve();
    await Promise.resolve();
    expect(rejected).toBe(false);
    finish("done later");
    await expect(pending).resolves.toBe("done later");
  });

  it("carries the options over: the new action is auto-handled like the original", async () => {
    const dispatch = reducingDispatch((a) => {
      if (a.type === ACTION.type) {
        handlePromiseAndDispatch(a, dispatch, NEXT_ACTION);
      }
    });
    await expect(getPromiseAfterDispatch(dispatch, ACTION, { autoHandleAfterReduce: true })).resolves.toBeUndefined();
  });

  it("carries the not-handled message over to the new action", async () => {
    const dispatch = reducingDispatch((a) => {
      if (a.type === ACTION.type) {
        handlePromiseAndDispatch(a, dispatch, NEXT_ACTION);
      }
    });
    await expect(getPromiseAfterDispatch(dispatch, ACTION, { notHandledError: "inner not handled" })).rejects.toBe("inner not handled");
  });
});

describe("handlePromiseAfterResult", () => {
  it("does nothing for an action without a promise", () => {
    expect(() => handlePromiseAfterResult(ACTION, "x")).not.toThrow();
  });

  it("resolves with a plain value", async () => {
    const dispatch = reducingDispatch((a) => handlePromiseAfterResult(a, { v: 1 }));
    await expect(getPromiseAfterDispatch(dispatch, ACTION)).resolves.toEqual({ v: 1 });
  });

  it("follows a promise result, resolving", async () => {
    const dispatch = reducingDispatch((a) => handlePromiseAfterResult(a, Promise.resolve("async")));
    await expect(getPromiseAfterDispatch(dispatch, ACTION)).resolves.toBe("async");
  });

  it("follows a promise result, rejecting", async () => {
    const failure = new Error("async failure");
    const dispatch = reducingDispatch((a) => handlePromiseAfterResult(a, Promise.reject(failure)));
    await expect(getPromiseAfterDispatch(dispatch, ACTION)).rejects.toBe(failure);
  });
});
