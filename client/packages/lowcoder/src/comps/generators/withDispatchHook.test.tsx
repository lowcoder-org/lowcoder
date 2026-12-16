import { changeValueAction, CompAction } from "lowcoder-core";
import { valueComp } from "./simpleGenerators";
import { withDispatchHook } from "./withDispatchHook";

const NumberComp = valueComp<number>(0);

describe("withDispatchHook", () => {
  /** A hook that forwards to the dispatch it receives and records what went through it. */
  function recordingHook() {
    const seen: CompAction[] = [];
    const received: Array<unknown> = [];
    const hook = (dispatch?: (action: CompAction) => void) => {
      received.push(dispatch);
      return (action: CompAction) => {
        seen.push(action);
        dispatch?.(action);
      };
    };
    return { seen, received, hook };
  }

  it("hands the original dispatch to the hook and uses the hook's dispatch for the comp", () => {
    const original = jest.fn();
    const { seen, received, hook } = recordingHook();
    const HookedComp = withDispatchHook(NumberComp, hook);

    const comp = new HookedComp({ value: 1, dispatch: original });
    expect(received).toEqual([original]);

    const action = changeValueAction(2, false);
    comp.dispatch(action);

    expect(seen).toEqual([action]);
    expect(original).toHaveBeenCalledWith(action);
  });

  it("lets the hook swallow actions", () => {
    const original = jest.fn();
    const HookedComp = withDispatchHook(NumberComp, () => () => {});
    new HookedComp({ value: 1, dispatch: original }).dispatch(changeValueAction(2, false));
    expect(original).not.toHaveBeenCalled();
  });

  it("passes undefined to the hook for a comp built without a dispatch", () => {
    const { received, hook } = recordingHook();
    const HookedComp = withDispatchHook(NumberComp, hook);
    new HookedComp({ value: 1 });
    expect(received).toEqual([undefined]);
  });

  it("applies the hook to a dispatch that the comp is moved to", () => {
    const first = jest.fn();
    const second = jest.fn();
    const { seen, received, hook } = recordingHook();
    const HookedComp = withDispatchHook(NumberComp, hook);

    const moved = new HookedComp({ value: 1, dispatch: first }).changeDispatch(second);
    const action = changeValueAction(5, false);
    moved.dispatch(action);

    expect(received).toContain(second);
    expect(seen).toEqual([action]);
    expect(second).toHaveBeenCalledWith(action);
    expect(first).not.toHaveBeenCalled();
  });
});
