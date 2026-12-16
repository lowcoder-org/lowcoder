import { renameAction } from "lowcoder-core";
import { QueryLibraryComp } from "comps/comps/queryLibrary/queryLibraryComp";
import { evalAndReduceWithExposing } from "comps/utils";
import { QueryLibraryState } from "util/context/QueryLibraryContext";

type LibraryComp = InstanceType<typeof QueryLibraryComp>;

const inputs = (...names: string[]) => names.map((name) => ({ name, description: "", value: "1" }));

function libraryComp(dispatch = jest.fn(), ...inputNames: string[]) {
  const comp = evalAndReduceWithExposing(new QueryLibraryComp({ dispatch, value: { inputs: inputs(...inputNames) } as any })) as LibraryComp;
  return { comp, dispatch };
}

function stateOf(comp: LibraryComp) {
  const setState = jest.fn();
  return { state: new QueryLibraryState(comp, setState), setState };
}

describe("QueryLibraryState.checkRename", () => {
  const { comp } = libraryComp(undefined, "input1", "input2");
  const { state } = stateOf(comp);

  it("accepts a new valid name and the unchanged name", () => {
    expect(state.checkRename("input1", "fresh")).toBe("");
    expect(state.checkRename("input1", "input1")).toBe("");
  });

  it("rejects an empty name", () => {
    expect(state.checkRename("input1", "")).toBe("Cannot Be Empty");
  });

  it("rejects a name that is not an identifier", () => {
    expect(state.checkRename("input1", "1abc")).not.toBe("");
    expect(state.checkRename("input1", "a b")).not.toBe("");
    expect(state.checkRename("input1", "a-b")).not.toBe("");
  });

  it("rejects a JavaScript keyword and the name of a global variable", () => {
    expect(state.checkRename("input1", "class")).not.toBe("");
    expect(state.checkRename("input1", "window")).not.toBe("");
    expect(state.checkRename("input1", "document")).not.toBe("");
  });

  it("rejects the name of another input and says which", () => {
    const message = state.checkRename("input1", "input2");
    expect(message).not.toBe("");
    expect(message).toContain("input2");
  });

  it("a name that is invalid is reported before the name clash", () => {
    expect(state.checkRename("input1", "")).not.toContain("input2");
  });
});

describe("QueryLibraryState.rename", () => {
  it("dispatches the rename action to the comp", () => {
    const dispatch = jest.fn();
    const { comp } = libraryComp(dispatch, "input1");
    const { state } = stateOf(comp);
    expect(state.rename("input1", "renamed")).toBe(true);
    expect(dispatch).toHaveBeenCalledTimes(1);
    expect(dispatch).toHaveBeenCalledWith(renameAction("input1", "renamed"));
  });

  it("answers true without dispatching when the name does not change", () => {
    const dispatch = jest.fn();
    const { comp } = libraryComp(dispatch, "input1");
    const { state } = stateOf(comp);
    expect(state.rename("input1", "input1")).toBe(true);
    expect(dispatch).not.toHaveBeenCalled();
  });

  it("answers false without dispatching for an invalid name or a clash", () => {
    const dispatch = jest.fn();
    const { comp } = libraryComp(dispatch, "input1", "input2");
    const { state } = stateOf(comp);
    expect(state.rename("input1", "1x")).toBe(false);
    expect(state.rename("input1", "input2")).toBe(false);
    expect(state.rename("input1", "")).toBe(false);
    expect(dispatch).not.toHaveBeenCalled();
  });
});

describe("QueryLibraryState.nameAndExposingInfo and the name generator", () => {
  it("lists the inputs by name", () => {
    const { comp } = libraryComp(undefined, "a1", "b2");
    const { state } = stateOf(comp);
    expect(Object.keys(state.nameAndExposingInfo())).toEqual(["a1", "b2"]);
  });

  it("is empty for a library without inputs", () => {
    const { comp } = libraryComp();
    expect(Object.keys(stateOf(comp).state.nameAndExposingInfo())).toEqual([]);
  });

  it("generates the next free numbered name of a type", () => {
    const { comp } = libraryComp(undefined, "input1", "input2");
    const generator = stateOf(comp).state.getNameGenerator();
    expect(generator.genItemName("input")).toBe("input3");
  });

  it("starts at 1 for a type nobody uses yet", () => {
    const { comp } = libraryComp(undefined, "input1");
    expect(stateOf(comp).state.getNameGenerator().genItemName("query")).toBe("query1");
  });
});

describe("QueryLibraryState.setComp", () => {
  it("asks for a new state whose comp is what the function made of the old one, keeping the rest", () => {
    const { comp } = libraryComp(undefined, "input1");
    const { comp: replacement } = libraryComp(undefined, "other");
    const { state, setState } = stateOf(comp);
    state.setComp((old) => {
      expect(old).toBe(comp);
      return replacement;
    });
    expect(setState).toHaveBeenCalledTimes(1);
    const updater = setState.mock.calls[0][0] as (old: QueryLibraryState) => QueryLibraryState;
    const next = updater(state);
    expect(next).not.toBe(state);
    expect(next).toBeInstanceOf(QueryLibraryState);
    expect(next.queryLibraryComp).toBe(replacement);
    expect(state.queryLibraryComp).toBe(comp);
    // the new state still renames through its setter
    expect(Object.keys(next.nameAndExposingInfo())).toEqual(["other"]);
  });

  it("applies the function to the state it is given at update time, not to the one it was called on", () => {
    const { comp } = libraryComp(undefined, "first");
    const { comp: newer } = libraryComp(undefined, "newer");
    const { state, setState } = stateOf(comp);
    const seen: LibraryComp[] = [];
    state.setComp((old) => {
      seen.push(old);
      return old;
    });
    const updater = setState.mock.calls[0][0] as (old: QueryLibraryState) => QueryLibraryState;
    updater(new QueryLibraryState(newer, setState));
    expect(seen).toEqual([newer]);
  });
});
