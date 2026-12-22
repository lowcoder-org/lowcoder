import { changeValueAction, CompActionTypes, onlyEvalAction } from "actions";
import { SimpleAbstractComp, SimpleComp } from "./simpleComp";
import { CompParams } from "./comp";

const DEFAULT_TEXT = "default-text";

class TextComp extends SimpleComp<string> {
  protected getDefaultValue() {
    return DEFAULT_TEXT;
  }
  getPropertyView() {
    return null;
  }
}

// migrates an old persisted shape ("legacy:<x>") into the new one
class MigratingComp extends SimpleComp<string> {
  protected getDefaultValue() {
    return DEFAULT_TEXT;
  }
  getPropertyView() {
    return null;
  }
  protected override oldValueToNew(value?: string) {
    return value?.startsWith("legacy:") ? value.slice("legacy:".length) : value;
  }
}

const NUMBER_DEFAULT = 5;
class NumberComp extends SimpleComp<number> {
  protected getDefaultValue() {
    return NUMBER_DEFAULT;
  }
  getPropertyView() {
    return null;
  }
}

// exposes through getView something other than the raw value
class UpperAbstractComp extends SimpleAbstractComp<string> {
  protected getDefaultValue() {
    return "";
  }
  getPropertyView() {
    return null;
  }
  getView() {
    return this.value.toUpperCase();
  }
}

describe("SimpleComp construction", () => {
  it("uses the default value when no value is given", () => {
    const comp = new TextComp({});
    expect(comp.getView()).toBe(DEFAULT_TEXT);
    expect(comp.toJsonValue()).toBe(DEFAULT_TEXT);
  });

  it("uses the given value over the default", () => {
    expect(new TextComp({ value: "given" }).getView()).toBe("given");
  });

  it("keeps falsy but defined values (empty string, zero) instead of the default", () => {
    expect(new TextComp({ value: "" }).getView()).toBe("");
    expect(new NumberComp({ value: 0 }).getView()).toBe(0);
    expect(new NumberComp({}).getView()).toBe(NUMBER_DEFAULT);
  });

  it("passes the value through oldValueToNew, which may migrate it", () => {
    expect(new MigratingComp({ value: "legacy:abc" }).getView()).toBe("abc");
    expect(new MigratingComp({ value: "plain" }).getView()).toBe("plain");
    // a migration that returns undefined falls back to the default
    expect(new MigratingComp({}).getView()).toBe(DEFAULT_TEXT);
  });

  it("defaults the dispatch to a no-op that does not throw", () => {
    const comp = new TextComp({});
    expect(() => comp.dispatch(changeValueAction("x", true))).not.toThrow();
    expect(() => comp.dispatchChangeValueAction("x")).not.toThrow();
  });
});

describe("SimpleComp reduce", () => {
  it("returns a new instance carrying the new value for CHANGE_VALUE, leaving the old one intact", () => {
    const comp = new TextComp({ value: "a" });
    const next = comp.reduce(changeValueAction("b", true));
    expect(next).not.toBe(comp);
    expect(next).toBeInstanceOf(TextComp);
    expect(next.getView()).toBe("b");
    expect(next.toJsonValue()).toBe("b");
    expect(comp.getView()).toBe("a");
  });

  it("returns the same instance when the value is unchanged (reference equality for primitives)", () => {
    const comp = new TextComp({ value: "a" });
    expect(comp.reduce(changeValueAction("a", true))).toBe(comp);
  });

  it("treats an equal-but-not-identical object as a change", () => {
    class ObjComp extends SimpleComp<{ n: number }> {
      protected getDefaultValue() {
        return { n: 0 };
      }
      getPropertyView() {
        return null;
      }
    }
    const comp = new ObjComp({ value: { n: 1 } });
    const next = comp.reduce(changeValueAction({ n: 1 }, true));
    expect(next).not.toBe(comp);
    expect(next.getView()).toEqual({ n: 1 });
  });

  it("ignores every action type other than CHANGE_VALUE", () => {
    const comp = new TextComp({ value: "a" });
    expect(comp.reduce(onlyEvalAction())).toBe(comp);
    expect(comp.reduce({ type: CompActionTypes.CUSTOM, path: [], editDSL: false, value: "z" })).toBe(
      comp
    );
  });

  it("keeps the dispatch of the original comp after a change", () => {
    const dispatch = jest.fn();
    const comp = new TextComp({ value: "a", dispatch } as CompParams<string>);
    const next = comp.reduce(changeValueAction("b", true));
    next.dispatchChangeValueAction("c");
    expect(dispatch).toHaveBeenCalledWith(changeValueAction("c", true));
  });
});

describe("SimpleComp node", () => {
  it("evaluates to the held value and is memoized per instance", () => {
    const comp = new TextComp({ value: "a" });
    const node = comp.node();
    expect(node.evaluate()).toBe("a");
    expect(comp.node()).toBe(node);
    expect(comp.exposingNode()).toBe(node);
  });

  it("a changed comp builds a fresh node with the new value (the node cache is not carried over)", () => {
    const comp = new TextComp({ value: "a" });
    const oldNode = comp.node();
    const next = comp.reduce(changeValueAction("b", true));
    expect(next.node()).not.toBe(oldNode);
    expect(next.node().evaluate()).toBe("b");
    expect(oldNode.evaluate()).toBe("a");
  });
});

describe("SimpleAbstractComp", () => {
  it("lets a subclass decide the view while the JSON value stays the raw value", () => {
    const comp = new UpperAbstractComp({ value: "abc" });
    expect(comp.getView()).toBe("ABC");
    expect(comp.toJsonValue()).toBe("abc");
    expect(comp.reduce(changeValueAction("xyz", true)).getView()).toBe("XYZ");
  });
});

describe("AbstractComp helpers used by simple comps", () => {
  it("changeValueAction produces an editDSL change-value action", () => {
    expect(new TextComp({}).changeValueAction("q")).toEqual(changeValueAction("q", true));
  });

  it("getRef is undefined unless overridden", () => {
    expect(new TextComp({}).getRef()).toBeUndefined();
  });

  it("changeDispatch swaps the dispatch, keeps the node cache and does not mutate the original", () => {
    const first = jest.fn();
    const second = jest.fn();
    const comp = new TextComp({ value: "a", dispatch: first } as CompParams<string>);
    const node = comp.node();
    const moved = comp.changeDispatch(second);
    expect(moved).not.toBe(comp);
    expect(moved.node()).toBe(node);
    moved.dispatchChangeValueAction("b");
    expect(second).toHaveBeenCalledTimes(1);
    expect(first).not.toHaveBeenCalled();
    comp.dispatchChangeValueAction("c");
    expect(first).toHaveBeenCalledTimes(1);
  });
});
