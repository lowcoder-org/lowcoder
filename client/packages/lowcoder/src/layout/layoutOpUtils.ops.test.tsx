import {
  changeItemOp,
  deleteItemOp,
  hideItemOp,
  LayoutOpTypes,
  renameItemOp,
  stickyItemOp,
} from "./layoutOp";
import { getUILayout, layoutOpUtils } from "./layoutOpUtils";
import { ExtraLayout, Layout, LayoutItem } from "./utils";

function item(i: string, x: number, y: number, w: number, h: number): LayoutItem {
  return { i, x, y, w, h };
}

describe("layoutOp constructors", () => {
  it("build ops with their type and payload", () => {
    expect(changeItemOp("a", { x: 1 })).toEqual({ type: LayoutOpTypes.CHANGE_ITEM, key: "a", item: { x: 1 } });
    expect(stickyItemOp("a", { h: 2 })).toEqual({ type: LayoutOpTypes.STICKY_ITEM, key: "a", item: { h: 2 } });
    expect(hideItemOp("a")).toEqual({ type: LayoutOpTypes.HIDE_ITEM, key: "a" });
    expect(deleteItemOp("a")).toEqual({ type: LayoutOpTypes.DELETE_ITEM, key: "a" });
    expect(renameItemOp("a", "b")).toEqual({ type: LayoutOpTypes.RENAME_ITEM, sourceKey: "a", targetKey: "b" });
  });
});

describe("layoutOpUtils.push", () => {
  it("starts a list when there is none", () => {
    expect(layoutOpUtils.push(undefined, hideItemOp("a"))).toEqual([hideItemOp("a")]);
  });
  it("merges two changes of the same item, the later one winning", () => {
    const out = layoutOpUtils.push([changeItemOp("a", { x: 1, y: 1 })], changeItemOp("a", { y: 5 }));
    expect(out).toEqual([changeItemOp("a", { x: 1, y: 5 })]);
  });
  it("keeps changes of different items apart, in order", () => {
    const out = layoutOpUtils.push([changeItemOp("a", { x: 1 })], changeItemOp("b", { x: 2 }));
    expect(out).toEqual([changeItemOp("a", { x: 1 }), changeItemOp("b", { x: 2 })]);
  });
  it("lets a delete swallow earlier change, hide and delete of the same item", () => {
    for (const earlier of [changeItemOp("a", { x: 1 }), hideItemOp("a"), deleteItemOp("a")]) {
      expect(layoutOpUtils.push([earlier], deleteItemOp("a"))).toEqual([deleteItemOp("a")]);
    }
  });
  it("does not merge a delete into an op of another item or a sticky op", () => {
    expect(layoutOpUtils.push([changeItemOp("a", { x: 1 })], deleteItemOp("b"))).toEqual([
      changeItemOp("a", { x: 1 }),
      deleteItemOp("b"),
    ]);
    expect(layoutOpUtils.push([stickyItemOp("a", { h: 1 })], deleteItemOp("a"))).toEqual([
      stickyItemOp("a", { h: 1 }),
      deleteItemOp("a"),
    ]);
  });
  it("merges two sticky ops of the same item only", () => {
    expect(layoutOpUtils.push([stickyItemOp("a", { h: 1, y: 2 })], stickyItemOp("a", { h: 3 }))).toEqual([
      stickyItemOp("a", { h: 1 + 2, y: 2 }),
    ]);
    expect(layoutOpUtils.push([stickyItemOp("a", { h: 1 })], stickyItemOp("b", { h: 3 }))).toEqual([
      stickyItemOp("a", { h: 1 }),
      stickyItemOp("b", { h: 3 }),
    ]);
    expect(layoutOpUtils.push([changeItemOp("a", { h: 1 })], stickyItemOp("a", { h: 3 }))).toEqual([
      changeItemOp("a", { h: 1 }),
      stickyItemOp("a", { h: 3 }),
    ]);
  });
  it("does not merge a change with a hide of the same item", () => {
    expect(layoutOpUtils.push([hideItemOp("a")], changeItemOp("a", { x: 1 }))).toEqual([
      hideItemOp("a"),
      changeItemOp("a", { x: 1 }),
    ]);
  });
  it("reduces through unrelated change ops of other items (they are skipped past)", () => {
    const out = layoutOpUtils.push(
      [changeItemOp("a", { x: 1 }), changeItemOp("b", { x: 2 })],
      changeItemOp("a", { y: 3 })
    );
    expect(out).toEqual([changeItemOp("b", { x: 2 }), changeItemOp("a", { x: 1, y: 3 })]);
  });
  it("stops looking back at the first op it cannot pass, keeping the older ones in order", () => {
    const first = changeItemOp("a", { x: 1 });
    const sticky = stickyItemOp("c", { h: 1 });
    const out = layoutOpUtils.push([first, sticky], changeItemOp("a", { y: 3 }));
    expect(out).toEqual([first, sticky, changeItemOp("a", { y: 3 })]);
  });
  it("batchPush pushes each op in turn", () => {
    expect(layoutOpUtils.batchPush(undefined, [changeItemOp("a", { x: 1 }), changeItemOp("a", { y: 2 })])).toEqual([
      changeItemOp("a", { x: 1, y: 2 }),
    ]);
    expect(layoutOpUtils.batchPush([hideItemOp("z")], [])).toEqual([hideItemOp("z")]);
  });
});

describe("getUILayout", () => {
  const base = (): Layout => ({ a: item("a", 0, 0, 4, 2), b: item("b", 0, 2, 4, 2) });

  it("applies a change op", () => {
    const out = getUILayout(base(), undefined, undefined, [changeItemOp("a", { x: 6 })]);
    expect(out.a.x).toBe(6);
    expect(out.b.y).toBe(2);
  });
  it("applies a hide op as the hide flag", () => {
    const out = getUILayout(base(), undefined, undefined, [hideItemOp("a")]);
    expect(out.a.hide).toBe(true);
    expect(out.b.y).toBe(2);
  });
  it("ignores a hide op for an unknown key", () => {
    const out = getUILayout(base(), undefined, undefined, [hideItemOp("zz")]);
    expect(Object.keys(out).sort()).toEqual(["a", "b"]);
  });
  it("applies a delete op", () => {
    const out = getUILayout(base(), undefined, undefined, [deleteItemOp("a")]);
    expect(Object.keys(out)).toEqual(["b"]);
  });
  it("renames an item, keeping its geometry", () => {
    const out = getUILayout(base(), undefined, undefined, [renameItemOp("a", "c")]);
    expect(out.a).toBeUndefined();
    expect(out.c).toMatchObject({ i: "c", x: 0, y: 0, w: 4, h: 2 });
  });
  it("ignores a rename of an unknown item", () => {
    const out = getUILayout(base(), undefined, undefined, [renameItemOp("zz", "c")]);
    expect(Object.keys(out).sort()).toEqual(["a", "b"]);
  });
  it("a sticky op moves the items directly below", () => {
    const out = getUILayout(base(), undefined, undefined, [stickyItemOp("a", { h: 5 })]);
    expect(out.a.h).toBe(5);
    expect(out.b.y).toBe(5);
  });
  it("a changed height that is smaller pulls followers up (sticky) and a larger one is a plain change that cascades", () => {
    const smaller = getUILayout(base(), undefined, { a: 1 }, undefined);
    expect(smaller.a.h).toBe(1);
    expect(smaller.b.y).toBe(1);
    const larger = getUILayout(base(), undefined, { a: 6 }, undefined);
    expect(larger.a.h).toBe(6);
    expect(larger.b.y).toBe(6);
  });
  it("ignores changed heights of unknown items", () => {
    const out = getUILayout(base(), undefined, { zz: 9 }, undefined);
    expect(Object.keys(out).sort()).toEqual(["a", "b"]);
  });
  it("collapses a hidden, unselected item while solving and then restores its height, leaving followers pulled up", () => {
    const extra: ExtraLayout = { a: { name: "a", comp: null, compType: "text" as any, hidden: true } };
    const out = getUILayout(base(), extra, undefined, undefined);
    expect(out.a.h).toBe(2);
    // b moved up while a had no height, and stays there when a's height is put back
    expect(out.b.y).toBe(0);
  });
  it("keeps a hidden item collapsed, with followers pulled up, when asked", () => {
    const extra: ExtraLayout = { a: { name: "a", comp: null, compType: "text" as any, hidden: true } };
    const out = getUILayout(base(), extra, undefined, undefined, true);
    expect(out.a.h).toBe(0);
    expect(out.b.y).toBe(0);
  });
  it("does not collapse a hidden item that is selected", () => {
    const extra: ExtraLayout = {
      a: { name: "a", comp: null, compType: "text" as any, hidden: true, isSelected: true },
    };
    const out = getUILayout(base(), extra, undefined, undefined, true);
    expect(out.a.h).toBe(2);
    expect(out.b.y).toBe(2);
  });
});
