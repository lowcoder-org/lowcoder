import _ from "lodash";
import log from "loglevel";
import {
  changeValueAction,
  CompAction,
  CompActionTypes,
  customAction,
  deleteCompAction,
  multiChangeAction,
  onlyEvalAction,
  renameAction,
  replaceCompAction,
  updateNodesV2Action,
  wrapChildAction,
} from "actions";
import { fromValue, Node } from "eval";
import { CACHE_PREFIX } from "util/cacheUtils";
import { CompParams } from "./comp";
import { ExtraNodeType, mergeExtra, MultiBaseComp, wrapDispatch } from "./multiBaseComp";
import { isNodeInvalidatedByReduce, markNodeInvalidatedByReduce } from "./nodeInvalidation";
import { SimpleComp } from "./simpleComp";

const DEFAULT_TEXT = "default";
const CHILD_A = "a";
const CHILD_B = "b";
const UPDATE_NODE_CACHE_KEY = CACHE_PREFIX + "REDUCE_UPDATE_NODE";

class TextComp extends SimpleComp<string> {
  protected getDefaultValue() {
    return DEFAULT_TEXT;
  }
  getPropertyView() {
    return null;
  }
}

// the same data as TextComp, but shouted: used as the replacement in REPLACE_COMP
class ShoutComp extends SimpleComp<string> {
  protected getDefaultValue() {
    return "SHOUT-DEFAULT";
  }
  getPropertyView() {
    return null;
  }
  protected override oldValueToNew(value?: string) {
    return value?.toUpperCase();
  }
}

// the view differs from the serialized value, so a rebuild from the view would be visible
class LabelledComp extends SimpleComp<string> {
  protected getDefaultValue() {
    return "";
  }
  getPropertyView() {
    return null;
  }
  override getView() {
    return "view-of-" + this.value;
  }
}

// reacts to a broadcast RENAME, and to UPDATE_NODES_V2, by recording what it was told
class ReactiveComp extends SimpleComp<string> {
  protected getDefaultValue() {
    return "";
  }
  getPropertyView() {
    return null;
  }
  override reduce(action: CompAction): this {
    if (action.type === CompActionTypes.BROADCAST && (action.action as CompAction).type === CompActionTypes.RENAME) {
      return super.reduce(changeValueAction("renamed-to-" + (action.action as unknown as { name: string }).name, false));
    }
    if (action.type === CompActionTypes.UPDATE_NODES_V2) {
      return super.reduce(changeValueAction("node-" + action.value, false));
    }
    return super.reduce(action);
  }
}

// marks every new instance it returns for a changed value, like a comp that replaces its state during an evaluation
class MarkingComp extends SimpleComp<string> {
  protected getDefaultValue() {
    return "";
  }
  getPropertyView() {
    return null;
  }
  override reduce(action: CompAction): this {
    const next =
      action.type === CompActionTypes.UPDATE_NODES_V2
        ? super.reduce(changeValueAction("node-" + action.value, false))
        : super.reduce(action);
    return next === this ? next : markNodeInvalidatedByReduce(next);
  }
}

class MarkingPairComp extends MultiBaseComp<{ a: MarkingComp; b: TextComp }, PairValue> {
  parseChildrenFromValue(params: CompParams<PairValue>) {
    return {
      a: new MarkingComp({ value: params.value?.a, dispatch: wrapDispatch(params.dispatch, CHILD_A) }),
      b: new TextComp({ value: params.value?.b, dispatch: wrapDispatch(params.dispatch, CHILD_B) }),
    };
  }
  getView() {
    return _.mapValues(this.children, (c) => c.getView());
  }
  getPropertyView() {
    return null;
  }
}

// lets a test call setChildren with the cache keys a caller may ask to keep
class RebuildablePairComp extends MarkingPairComp {
  rebuild(children: Record<string, any>, keepCacheKeys?: string[]) {
    return this.setChildren(children, { keepCacheKeys });
  }
}

// a child whose node is undefined (like a comp that exposes nothing)
class SilentComp extends SimpleComp<string> {
  protected getDefaultValue() {
    return "silent";
  }
  getPropertyView() {
    return null;
  }
  override nodeWithoutCache(): any {
    return undefined;
  }
}

type PairValue = { a?: string; b?: string };

class PairComp extends MultiBaseComp<{ a: TextComp; b: TextComp }, PairValue> {
  parseChildrenFromValue(params: CompParams<PairValue>) {
    return {
      a: new TextComp({ value: params.value?.a, dispatch: wrapDispatch(params.dispatch, CHILD_A) }),
      b: new TextComp({ value: params.value?.b, dispatch: wrapDispatch(params.dispatch, CHILD_B) }),
    };
  }
  getView() {
    return _.mapValues(this.children, (c) => c.getView());
  }
  getPropertyView() {
    return null;
  }
}

class LabelledPairComp extends MultiBaseComp<{ a: LabelledComp; b: TextComp }, PairValue> {
  parseChildrenFromValue(params: CompParams<PairValue>) {
    return {
      a: new LabelledComp({ value: params.value?.a, dispatch: wrapDispatch(params.dispatch, CHILD_A) }),
      b: new TextComp({ value: params.value?.b, dispatch: wrapDispatch(params.dispatch, CHILD_B) }),
    };
  }
  getView() {
    return _.mapValues(this.children, (c) => c.getView());
  }
  getPropertyView() {
    return null;
  }
}

class ReactivePairComp extends MultiBaseComp<
  { a: ReactiveComp; b: ReactiveComp },
  { a?: string; b?: string }
> {
  parseChildrenFromValue(params: CompParams<{ a?: string; b?: string }>) {
    return {
      a: new ReactiveComp({ value: params.value?.a, dispatch: wrapDispatch(params.dispatch, CHILD_A) }),
      b: new ReactiveComp({ value: params.value?.b, dispatch: wrapDispatch(params.dispatch, CHILD_B) }),
    };
  }
  getView() {
    return _.mapValues(this.children, (c) => c.getView());
  }
  getPropertyView() {
    return null;
  }
}

// adds an extra node and the fields derived from an UPDATE_NODES_V2 value
class ExtraPairComp extends PairComp {
  extraValue?: string;
  protected override extraNode(): ExtraNodeType {
    return {
      node: { extra: fromValue(this.extraValue ?? "no-extra") },
      updateNodeFields: (value: any) => ({ extraValue: value.extra }),
    };
  }
}

// persistence flags: skips defaults, and has a child that is never persisted
class PersistComp extends MultiBaseComp<Record<string, any>, Record<string, any>> {
  parseChildrenFromValue(params: CompParams<Record<string, any>>) {
    const transient = new TextComp({ value: params.value?.transient });
    Object.defineProperty(transient, "NO_PERSISTENCE", { value: true });
    return {
      kept: new TextComp({ value: params.value?.kept }),
      transient,
      nested: new EmptyNestedComp({ value: params.value?.nested }),
    };
  }
  protected override ignoreChildDefaultValue() {
    return true;
  }
  getView() {
    return null;
  }
  getPropertyView() {
    return null;
  }
}

class EmptyNestedComp extends MultiBaseComp<Record<string, never>, Record<string, never>> {
  parseChildrenFromValue(_params: CompParams<Record<string, never>>) {
    return {};
  }
  getView() {
    return null;
  }
  getPropertyView() {
    return null;
  }
}

class KeepAllComp extends PersistComp {
  protected override ignoreChildDefaultValue() {
    return false;
  }
}

class OuterComp extends MultiBaseComp<{ pair: PairComp; other: TextComp }, any> {
  parseChildrenFromValue(params: CompParams<any>) {
    return {
      pair: new PairComp({
        value: params.value?.pair,
        dispatch: wrapDispatch(params.dispatch, "pair"),
      }),
      other: new TextComp({
        value: params.value?.other,
        dispatch: wrapDispatch(params.dispatch, "other"),
      }),
    };
  }
  getView() {
    return null;
  }
  getPropertyView() {
    return null;
  }
}

/** a tiny store: the root comp reduces whatever any (nested) child dispatches */
function mountStore<C extends MultiBaseComp<any, any, any>>(
  Ctor: new (params: CompParams<any>) => C,
  value?: any
) {
  const store = { root: undefined as unknown as C, actions: [] as CompAction[] };
  const dispatch = (action: CompAction) => {
    store.actions.push(action);
    store.root = store.root.reduce(action);
  };
  store.root = new Ctor({ value, dispatch });
  return store;
}

afterEach(() => {
  jest.restoreAllMocks();
});

describe("wrapDispatch", () => {
  it("forwards actions wrapped with the child name, leaving the action's own path behind it", () => {
    const parent = jest.fn();
    wrapDispatch(parent, "kid")(wrapChildAction("deep", changeValueAction(1, true)));
    expect(parent).toHaveBeenCalledTimes(1);
    expect(parent.mock.calls[0][0].path).toEqual(["kid", "deep"]);
    expect(parent.mock.calls[0][0].value).toBe(1);
  });

  it("is a safe no-op when the parent has no dispatch", () => {
    expect(() => wrapDispatch(undefined, "kid")(changeValueAction(1, true))).not.toThrow();
  });
});

describe("MultiBaseComp construction and dispatch wiring", () => {
  it("builds children from the value and from defaults", () => {
    const comp = new PairComp({ value: { a: "A" } });
    expect(comp.getView()).toEqual({ a: "A", b: DEFAULT_TEXT });
    expect(Object.keys(comp.children)).toEqual([CHILD_A, CHILD_B]);
  });

  it("a child dispatch reaches the parent dispatch with the child name as path", () => {
    const dispatch = jest.fn();
    const comp = new PairComp({ dispatch });
    comp.children.b.dispatchChangeValueAction("x");
    expect(dispatch).toHaveBeenCalledWith({
      ...changeValueAction("x", true),
      path: [CHILD_B],
    });
  });

  it("round trip through a store updates a direct child and leaves the sibling untouched", () => {
    const store = mountStore(PairComp, { a: "A", b: "B" });
    const before = store.root;
    const siblingBefore = before.children.b;
    before.children.a.dispatchChangeValueAction("A2");
    expect(store.root).not.toBe(before);
    expect(store.root.getView()).toEqual({ a: "A2", b: "B" });
    expect(store.root.children.b).toBe(siblingBefore);
    expect(before.getView()).toEqual({ a: "A", b: "B" });
  });

  it("round trip works two levels deep, and the updated child still dispatches correctly", () => {
    const store = mountStore(OuterComp, { pair: { a: "A", b: "B" }, other: "O" });
    store.root.children.pair.children.b.dispatchChangeValueAction("B2");
    expect(store.actions[0].path).toEqual(["pair", CHILD_B]);
    expect(store.root.children.pair.getView()).toEqual({ a: "A", b: "B2" });
    // the comp that was rebuilt by the reduce keeps working dispatch wiring
    store.root.children.pair.children.b.dispatchChangeValueAction("B3");
    expect(store.root.children.pair.getView()).toEqual({ a: "A", b: "B3" });
    expect(store.root.children.other.getView()).toBe("O");
  });
});

describe("MultiBaseComp.reduce", () => {
  it("returns the same instance when the child action changes nothing", () => {
    const comp = new PairComp({ value: { a: "A" } });
    expect(comp.reduce(wrapChildAction(CHILD_A, changeValueAction("A", true)))).toBe(comp);
  });

  it("logs and keeps the comp for an action addressed to an unknown child", () => {
    const errorSpy = jest.spyOn(log, "error").mockImplementation(() => {});
    const comp = new PairComp({});
    const result = comp.reduce(wrapChildAction("nope", changeValueAction("x", true)));
    expect(result).toBe(comp);
    expect(errorSpy).toHaveBeenCalledWith("found bad action path ", "nope");
  });

  it("warns and keeps the comp for an action the base class cannot handle", () => {
    const warnSpy = jest.spyOn(console, "warn").mockImplementation(() => {});
    const comp = new PairComp({});
    const action = customAction("x", false);
    expect(comp.reduce(action)).toBe(comp);
    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect(warnSpy.mock.calls[0][1]).toBe(action);
  });

  it("ONLY_EVAL keeps the comp without warning", () => {
    const warnSpy = jest.spyOn(console, "warn").mockImplementation(() => {});
    const comp = new PairComp({});
    expect(comp.reduce(onlyEvalAction())).toBe(comp);
    expect(warnSpy).not.toHaveBeenCalled();
  });

  describe("DELETE_COMP", () => {
    it("removes the child addressed with a path of length one", () => {
      const comp = new PairComp({ value: { a: "A", b: "B" } });
      const next = comp.reduce(wrapChildAction(CHILD_A, deleteCompAction()));
      expect(Object.keys(next.children)).toEqual([CHILD_B]);
      expect(next.children.b).toBe(comp.children.b);
      expect(Object.keys(comp.children)).toEqual([CHILD_A, CHILD_B]);
    });

    it("a delete addressed deeper is routed to the child, not handled at this level", () => {
      const store = mountStore(OuterComp, { pair: { a: "A", b: "B" } });
      const next = store.root.reduce(wrapChildAction("pair", wrapChildAction(CHILD_A, deleteCompAction())));
      expect(Object.keys(next.children)).toEqual(["pair", "other"]);
      expect(Object.keys(next.children.pair.children)).toEqual([CHILD_B]);
    });
  });

  describe("REPLACE_COMP", () => {
    it("rebuilds the addressed child with the factory, from the child's JSON value", () => {
      const comp = new LabelledPairComp({ value: { a: "abc", b: "B" } });
      expect(comp.children.a.getView()).toBe("view-of-abc");
      const action = wrapChildAction(CHILD_A, replaceCompAction(ShoutComp));
      const next = comp.reduce(action);
      expect(next.children.a).toBeInstanceOf(ShoutComp);
      // built from the serialized value "abc", not from the view "view-of-abc"
      expect(next.children.a.getView()).toBe("ABC");
      expect(next.children.b).toBe(comp.children.b);
      expect(comp.children.a).toBeInstanceOf(LabelledComp);
    });

    it("wraps the dispatch of the new child so it reaches the parent with the child name", () => {
      const store = mountStore(PairComp, { a: "abc" });
      store.root = store.root.reduce(wrapChildAction(CHILD_A, replaceCompAction(ShoutComp)));
      store.actions.length = 0;
      store.root.children.a.dispatchChangeValueAction("new");
      expect(store.actions[0].path).toEqual([CHILD_A]);
      expect(store.root.children.a.getView()).toBe("new");
    });

    it("keeps the comp when the action carries no factory", () => {
      const comp = new PairComp({});
      const action = wrapChildAction(CHILD_A, { ...replaceCompAction(ShoutComp), compFactory: undefined as any });
      expect(comp.reduce(action)).toBe(comp);
    });
  });

  // COV-DEF-480: REPLACE_COMP for an unknown child throws instead of logging (plans/coverage-defects.md)
  it.failing("COV-DEF-480 a replace addressed to an unknown child is logged and ignored like other child actions", () => {
    const errorSpy = jest.spyOn(log, "error").mockImplementation(() => {});
    const comp = new PairComp({});
    const action = wrapChildAction("nope", replaceCompAction(ShoutComp));
    let result: PairComp | undefined;
    let thrown: unknown;
    try {
      result = comp.reduce(action);
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeUndefined();
    expect(errorSpy).toHaveBeenCalledWith("found bad action path ", "nope");
    expect(result).toBe(comp);
  });

  describe("MULTI_CHANGE", () => {
    it("applies each change to its own child", () => {
      const comp = new PairComp({ value: { a: "A", b: "B" } });
      const next = comp.reduce(
        multiChangeAction({ a: changeValueAction("A2", true), b: changeValueAction("B2", true) })
      );
      expect(next.getView()).toEqual({ a: "A2", b: "B2" });
    });

    it("leaves children without a change untouched (same instance)", () => {
      const comp = new PairComp({ value: { a: "A", b: "B" } });
      const next = comp.reduce(multiChangeAction({ a: changeValueAction("A2", true) }));
      expect(next.children.b).toBe(comp.children.b);
      expect(next.getView()).toEqual({ a: "A2", b: "B" });
    });

    it("deletes a child whose change is a delete addressed to itself (path length zero)", () => {
      const comp = new PairComp({ value: { a: "A", b: "B" } });
      const next = comp.reduce(
        multiChangeAction({ a: deleteCompAction(), b: changeValueAction("B2", true) })
      );
      expect(Object.keys(next.children)).toEqual([CHILD_B]);
      expect(next.children.b.getView()).toBe("B2");
    });

    it("ignores changes for children that do not exist", () => {
      const comp = new PairComp({});
      expect(comp.reduce(multiChangeAction({ zzz: changeValueAction("x", true) }))).toBe(comp);
    });

    it("does not delete a child for a delete that is addressed deeper", () => {
      const comp = new PairComp({});
      const deeper = wrapChildAction("x", deleteCompAction());
      const next = comp.reduce(multiChangeAction({ a: deeper }));
      expect(Object.keys(next.children)).toEqual([CHILD_A, CHILD_B]);
    });

    it("routes a delete addressed to an existing grandchild into the child, which loses only that grandchild", () => {
      const comp = new OuterComp({ value: { pair: { a: "A", b: "B" }, other: "O" } });
      const next = comp.reduce(
        multiChangeAction({ pair: wrapChildAction(CHILD_A, deleteCompAction()) })
      );
      expect(Object.keys(next.children)).toEqual(["pair", "other"]);
      expect(Object.keys(next.children.pair.children)).toEqual([CHILD_B]);
      expect(next.children.pair.children.b).toBe(comp.children.pair.children.b);
      expect(next.children.other).toBe(comp.children.other);
      expect(Object.keys(comp.children.pair.children)).toEqual([CHILD_A, CHILD_B]);
    });
  });

  describe("UPDATE_NODES_V2", () => {
    it("keeps the comp when the value is undefined", () => {
      const comp = new PairComp({});
      expect(comp.reduce(updateNodesV2Action(undefined))).toBe(comp);
    });

    it("forwards each child's slice of the value, skipping children without a slice", () => {
      const comp = new ReactivePairComp({ value: { a: "A", b: "B" } });
      const next = comp.reduce(updateNodesV2Action({ a: "x" }));
      expect(next.getView()).toEqual({ a: "node-x", b: "B" });
      expect(next.children.b).toBe(comp.children.b);
    });

    it("returns the same instance when the same value object is applied again (cache hit)", () => {
      const comp = new ReactivePairComp({ value: { a: "A" } });
      const value = { a: "x" };
      const next = comp.reduce(updateNodesV2Action(value));
      expect((next as any)[UPDATE_NODE_CACHE_KEY]).toBe(value);
      expect(next.reduce(updateNodesV2Action(value))).toBe(next);
    });

    it("does not hand the same value object to the children again, but does hand an equal new one", () => {
      const comp = new ReactivePairComp({ value: { a: "A" } });
      const value = { a: "x" };
      const next = comp.reduce(updateNodesV2Action(value));
      const childReduce = jest.spyOn(next.children.a, "reduce");
      next.reduce(updateNodesV2Action(value));
      expect(childReduce).not.toHaveBeenCalled();
      next.reduce(updateNodesV2Action({ a: "x" }));
      expect(childReduce).toHaveBeenCalledTimes(1);
    });

    it("an equal but new value object is processed again and, with nothing changing, returns this", () => {
      const comp = new ReactivePairComp({ value: { a: "A" } });
      const next = comp.reduce(updateNodesV2Action({ a: "x" }));
      // the children already hold "node-x", so re-applying an equal value changes nothing
      expect(next.reduce(updateNodesV2Action({ a: "x" }))).toBe(next);
    });

    it("keeps the node cache of the comp across an update", () => {
      const comp = new ReactivePairComp({ value: { a: "A" } });
      const node = comp.node();
      const next = comp.reduce(updateNodesV2Action({ a: "x" }));
      expect(next).not.toBe(comp);
      expect(next.node()).toBe(node);
    });

    it("derives extra fields from the value and replaces the comp when they differ", () => {
      const comp = new ExtraPairComp({});
      const next = comp.reduce(updateNodesV2Action({ extra: "e1" }));
      expect(next).not.toBe(comp);
      expect(next.extraValue).toBe("e1");
      expect(comp.extraValue).toBeUndefined();
    });

    it("keeps the comp when the children and the derived extra fields are already as the value says", () => {
      const comp = new ExtraPairComp({});
      const withExtra = comp.reduce(updateNodesV2Action({ extra: "e1" }));
      expect(withExtra.reduce(updateNodesV2Action({ extra: "e1" }))).toBe(withExtra);
    });
  });

  describe("nodes invalidated by a reduce", () => {
    it("marks one instance only: a copy of a marked comp is not marked", () => {
      const comp = new TextComp({ value: "A" });
      const marked = markNodeInvalidatedByReduce(comp.reduce(changeValueAction("B", false)));
      expect(isNodeInvalidatedByReduce(marked)).toBe(true);
      expect(isNodeInvalidatedByReduce(comp)).toBe(false);
      expect(isNodeInvalidatedByReduce(marked.reduce(changeValueAction("C", false)))).toBe(false);
    });

    it("an UPDATE_NODES_V2 that replaces a marked child drops the node of the parent and marks it", () => {
      const comp = new MarkingPairComp({ value: { a: "A", b: "B" } });
      const node = comp.node();
      const next = comp.reduce(updateNodesV2Action({ a: "x" }));
      expect(next.getView()).toEqual({ a: "node-x", b: "B" });
      expect(isNodeInvalidatedByReduce(next)).toBe(true);
      expect(next.node()).not.toBe(node);
    });

    it("a child that is changed by another action marks the parent through setChildren as well", () => {
      const comp = new MarkingPairComp({ value: { a: "A", b: "B" } });
      const changed = comp.reduce(wrapChildAction(CHILD_A, changeValueAction("x", false)));
      expect(isNodeInvalidatedByReduce(changed)).toBe(true);
    });

    it("does not mark the parent for a child that is changed without a mark", () => {
      const comp = new MarkingPairComp({ value: { a: "A", b: "B" } });
      const changed = comp.reduce(wrapChildAction(CHILD_B, changeValueAction("x", false)));
      expect(changed).not.toBe(comp);
      expect(isNodeInvalidatedByReduce(changed)).toBe(false);
    });

    it("a parent that is rebuilt from a marked parent stays marked, so a wrapper cannot lose the mark", () => {
      const comp = new MarkingPairComp({ value: { a: "A", b: "B" } });
      const marked = comp.reduce(wrapChildAction(CHILD_A, changeValueAction("x", false)));
      expect(isNodeInvalidatedByReduce(marked)).toBe(true);
      // only b changes, a keeps the instance of the earlier reduce
      const later = marked.reduce(wrapChildAction(CHILD_B, changeValueAction("y", false)));
      expect(later.children.a).toBe(marked.children.a);
      expect(isNodeInvalidatedByReduce(later)).toBe(true);
    });

    it("a copy that is not made by changing the children is not marked", () => {
      const comp = new MarkingPairComp({ value: { a: "A", b: "B" } });
      const marked = comp.reduce(wrapChildAction(CHILD_A, changeValueAction("x", false)));
      expect(isNodeInvalidatedByReduce(marked.changeDispatch(jest.fn()))).toBe(false);
    });

    it("setChildren keeps no node for a changed marked child, even when the caller asks to keep it", () => {
      const comp = new RebuildablePairComp({ value: { a: "A", b: "B" } });
      const node = comp.node();
      const markedChild = markNodeInvalidatedByReduce(comp.children.a.reduce(changeValueAction("x", false)));
      const rebuilt = comp.rebuild({ ...comp.children, a: markedChild }, ["node"]);
      expect(isNodeInvalidatedByReduce(rebuilt)).toBe(true);
      expect(rebuilt.node()).not.toBe(node);
    });

    it("setChildren keeps the node the caller asks to keep when no changed child is marked", () => {
      const comp = new RebuildablePairComp({ value: { a: "A", b: "B" } });
      const node = comp.node();
      const plainChild = comp.children.b.reduce(changeValueAction("x", false));
      const rebuilt = comp.rebuild({ ...comp.children, b: plainChild }, ["node"]);
      expect(isNodeInvalidatedByReduce(rebuilt)).toBe(false);
      expect(rebuilt.node()).toBe(node);
    });
  });

  describe("CHANGE_VALUE", () => {
    it("rebuilds all the children from the new value, keeping this comp's dispatch", () => {
      const store = mountStore(PairComp, { a: "A", b: "B" });
      store.root.dispatch(changeValueAction({ a: "A2" }, true));
      expect(store.root.getView()).toEqual({ a: "A2", b: DEFAULT_TEXT });
      store.actions.length = 0;
      store.root.children.a.dispatchChangeValueAction("A3");
      expect(store.actions[0].path).toEqual([CHILD_A]);
      expect(store.root.getView().a).toBe("A3");
    });

    it("re-applying equal data still rebuilds the children as new instances", () => {
      const comp = new PairComp({ value: { a: "A", b: "B" } });
      const next = comp.reduce(changeValueAction({ a: "A", b: "B" }, true));
      expect(next.getView()).toEqual(comp.getView());
      expect(next.children.a).not.toBe(comp.children.a);
    });
  });

  describe("BROADCAST", () => {
    it("is delivered to every child, and children that react are replaced", () => {
      const comp = new ReactivePairComp({ value: { a: "A", b: "B" } });
      const next = comp.reduce(renameAction("old", "new"));
      expect(next.getView()).toEqual({ a: "renamed-to-new", b: "renamed-to-new" });
      expect(comp.getView()).toEqual({ a: "A", b: "B" });
    });

    it("keeps the comp when no child reacts", () => {
      const comp = new PairComp({});
      expect(comp.reduce(renameAction("old", "new"))).toBe(comp);
    });
  });
});

describe("MultiBaseComp.setChild", () => {
  it("returns this for the very same child and a copy for a different one", () => {
    const comp = new PairComp({ value: { a: "A" } });
    expect(comp.setChild("a", comp.children.a)).toBe(comp);
    const replacement = new TextComp({ value: "Z" });
    const next = comp.setChild("a", replacement);
    expect(next).not.toBe(comp);
    expect(next.children.a).toBe(replacement);
    expect(comp.children.a).not.toBe(replacement);
  });
});

describe("MultiBaseComp nodes", () => {
  it("evaluates to a record of the children values", () => {
    const comp = new PairComp({ value: { a: "A", b: "B" } });
    expect(comp.node()?.evaluate()).toEqual({ a: "A", b: "B" });
  });

  it("is memoized, and a changed comp builds a new node", () => {
    const comp = new PairComp({ value: { a: "A" } });
    const node = comp.node();
    expect(comp.node()).toBe(node);
    const next = comp.reduce(wrapChildAction(CHILD_A, changeValueAction("A2", true)));
    expect(next.node()).not.toBe(node);
    expect(next.node()?.evaluate()).toEqual({ a: "A2", b: DEFAULT_TEXT });
  });

  it("leaves out the children whose node is undefined", () => {
    class WithSilent extends MultiBaseComp<{ loud: TextComp; quiet: SilentComp }, any> {
      parseChildrenFromValue(params: CompParams<any>) {
        return { loud: new TextComp({ value: "L" }), quiet: new SilentComp({}) };
      }
      getView() {
        return null;
      }
      getPropertyView() {
        return null;
      }
    }
    expect(new WithSilent({}).node()?.evaluate()).toEqual({ loud: "L" });
  });

  it("merges the extra node over the children nodes, extra winning on a name clash", () => {
    class ClashComp extends PairComp {
      protected override extraNode(): ExtraNodeType {
        return { node: { b: fromValue("from-extra"), extra: fromValue("E") }, updateNodeFields: () => ({}) };
      }
    }
    expect(new ClashComp({ value: { a: "A", b: "B" } }).node()?.evaluate()).toEqual({
      a: "A",
      b: "from-extra",
      extra: "E",
    });
  });
});

describe("MultiBaseComp.changeDispatch", () => {
  it("re-wires every child to the new parent dispatch and leaves the old one unused", () => {
    const first = jest.fn();
    const second = jest.fn();
    const comp = new PairComp({ value: { a: "A" }, dispatch: first });
    const moved = comp.changeDispatch(second);
    moved.children.a.dispatchChangeValueAction("x");
    moved.children.b.dispatchChangeValueAction("y");
    expect(second).toHaveBeenCalledTimes(2);
    expect(second.mock.calls.map(([action]) => action.path)).toEqual([[CHILD_A], [CHILD_B]]);
    expect(first).not.toHaveBeenCalled();
    moved.dispatch(changeValueAction({}, true));
    expect(second).toHaveBeenCalledTimes(3);
    comp.children.a.dispatchChangeValueAction("y");
    expect(first).toHaveBeenCalledTimes(1);
  });

  it("keeps the node of the comp (the tree is the same, only dispatch changed)", () => {
    const comp = new PairComp({ value: { a: "A" } });
    const node = comp.node();
    expect(comp.changeDispatch(jest.fn()).node()).toBe(node);
  });
});

describe("MultiBaseComp.toJsonValue", () => {
  it("collects each child's JSON value by name", () => {
    expect(new PairComp({ value: { a: "A", b: "B" } }).toJsonValue()).toEqual({ a: "A", b: "B" });
  });

  it("does not persist children flagged NO_PERSISTENCE", () => {
    const json = new KeepAllComp({ value: { kept: "k", transient: "t" } }).toJsonValue();
    expect(json).toEqual({ kept: "k", nested: {} });
  });

  it("drops children equal to their IGNORABLE_DEFAULT_VALUE when the comp asks for it", () => {
    const comp = new PersistComp({ value: { kept: "k", transient: "t" } });
    expect(comp.toJsonValue()).toEqual({ kept: "k" });
  });

  it("keeps such default-valued children when the comp does not ask for it", () => {
    const comp = new KeepAllComp({ value: { kept: "k" } });
    expect(comp.toJsonValue()).toHaveProperty("nested", {});
  });

  it("round trips the JSON value into an equal comp", () => {
    const comp = new PairComp({ value: { a: "A", b: "B" } });
    expect(new PairComp({ value: comp.toJsonValue() }).getView()).toEqual(comp.getView());
  });
});

describe("MultiBaseComp misc", () => {
  it("autoHeight is true by default", () => {
    expect(new PairComp({}).autoHeight()).toBe(true);
  });

  it("changeChildAction addresses the child's change-value action with the child name", () => {
    const comp = new PairComp({});
    expect(comp.changeChildAction(CHILD_B, "x")).toEqual({
      ...changeValueAction("x", true),
      path: [CHILD_B],
    });
  });
});

describe("mergeExtra", () => {
  const first: ExtraNodeType = {
    node: { x: fromValue(1) as Node<any>, shared: fromValue("first") },
    updateNodeFields: (v: any) => ({ f1: v, shared: "first" }),
  };
  const second: ExtraNodeType = {
    node: { y: fromValue(2) as Node<any>, shared: fromValue("second") },
    updateNodeFields: (v: any) => ({ f2: v, shared: "second" }),
  };

  it("returns the second when there is no first", () => {
    expect(mergeExtra(undefined, second)).toBe(second);
  });

  it("merges nodes and update fields, the second winning on conflicts", () => {
    const merged = mergeExtra(first, second);
    expect(Object.keys(merged.node).sort()).toEqual(["shared", "x", "y"]);
    expect(merged.node.shared).toBe(second.node.shared);
    expect(merged.node.x).toBe(first.node.x);
    expect(merged.updateNodeFields("v")).toEqual({ f1: "v", f2: "v", shared: "second" });
  });
});
