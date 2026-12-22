import { createImmerReducer, createReducer } from "util/reducerUtils";

type CounterState = { count: number; log: string[] };
const INITIAL: CounterState = { count: 0, log: [] };
const INCREMENT = "INCREMENT";
const UNKNOWN = "UNKNOWN";

describe("createReducer", () => {
  const reducer = createReducer(INITIAL, {
    [INCREMENT]: (state: CounterState, action: { payload: number }) => ({ ...state, count: state.count + action.payload }),
  });

  it("starts from the initial state", () => {
    expect(reducer(undefined, { type: UNKNOWN } as any)).toBe(INITIAL);
  });

  it("applies the handler of the action type with the state and the action", () => {
    expect(reducer({ count: 1, log: [] }, { type: INCREMENT, payload: 4 })).toEqual({ count: 5, log: [] });
  });

  it("returns the very same state for an unhandled type", () => {
    const state = { count: 3, log: ["x"] };
    expect(reducer(state, { type: UNKNOWN } as any)).toBe(state);
  });

  it("does not take inherited object keys for handlers", () => {
    const state = { count: 3, log: [] };
    for (const type of ["toString", "constructor", "hasOwnProperty"]) {
      expect(reducer(state, { type } as any)).toBe(state);
    }
  });
});

describe("createImmerReducer", () => {
  const reducer = createImmerReducer(INITIAL, {
    [INCREMENT]: (draft: CounterState, action: { payload: number }) => {
      draft.count += action.payload;
      draft.log.push(`+${action.payload}`);
    },
  });

  it("starts from the initial state", () => {
    expect(reducer(undefined, { type: UNKNOWN } as any)).toBe(INITIAL);
  });

  it("lets the handler mutate a draft and returns a new state, leaving the previous one untouched", () => {
    const previous: CounterState = { count: 1, log: ["a"] };
    const next = reducer(previous, { type: INCREMENT, payload: 2 });
    expect(next).toEqual({ count: 3, log: ["a", "+2"] });
    expect(next).not.toBe(previous);
    expect(previous).toEqual({ count: 1, log: ["a"] });
  });

  it("returns the very same state for an unhandled type", () => {
    const state = { count: 3, log: [] };
    expect(reducer(state, { type: UNKNOWN } as any)).toBe(state);
  });

  it("returns the same state when the handler changes nothing", () => {
    const noop = createImmerReducer(INITIAL, { [INCREMENT]: () => undefined });
    const state = { count: 3, log: [] };
    expect(noop(state, { type: INCREMENT } as any)).toBe(state);
  });

  it("freezes the produced state (immer auto-freeze), so a later mutation is rejected", () => {
    const next = reducer(INITIAL, { type: INCREMENT, payload: 1 });
    expect(Object.isFrozen(next)).toBe(true);
  });
});
