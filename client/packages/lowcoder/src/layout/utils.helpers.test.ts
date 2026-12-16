import React from "react";
import {
  bottom,
  calcLeftAdjacentItems,
  calcOffsetXY,
  calcPasteBaseXY,
  calcResizeXY,
  calcTotalHeight,
  canResizeBottom,
  canResizeRight,
  cascade,
  changeStickyItem,
  childrenEqual,
  cloneLayoutItem,
  collides,
  correctBounds,
  edgeScroll,
  getDraggingNewPosition,
  getInCanvasCount,
  getItemResizeHandles,
  getStatics,
  getStickyItemMap,
  gridLayoutPropsEquals,
  hasIntersections,
  isItemDraggable,
  isItemResizable,
  isOutOfBox,
  isValidLayoutItem,
  Layout,
  LayoutItem,
  modifyLayout,
  moveToZero,
  narrow,
  narrowItems,
  setTransform,
  shiftInside,
  synchronizeLayoutWithChildren,
  updateInCanvasCount,
  withLayoutItem,
} from "./utils";
import { draggingUtils } from "./draggingUtils";
import { DEFAULT_POSITION_PARAMS, PositionParams } from "./calculateUtils";
import { onEveryTeardown, restoreLocalStorageItem } from "test/teardown.test.helpers";

const COLLISION_KEY = "disableCollision";
const COLS = 12;
const ROWS = 20;
const PARAMS: PositionParams = { ...DEFAULT_POSITION_PARAMS, cols: COLS, maxRows: ROWS };

function item(i: string, x: number, y: number, w: number, h: number, extra: Partial<LayoutItem> = {}): LayoutItem {
  return { i, x, y, w, h, ...extra };
}

// the dragging state is module level: the in-canvas counter tests must not leak it
onEveryTeardown(() => draggingUtils.clearData());

describe("bottom", () => {
  it("is the largest y + h, and 0 for an empty layout", () => {
    expect(bottom({ a: item("a", 0, 0, 2, 3), b: item("b", 0, 5, 2, 4) })).toBe(9);
    expect(bottom({})).toBe(0);
  });
  it("never goes below zero", () => {
    expect(bottom({ a: item("a", 0, -10, 2, 3) })).toBe(0);
  });
});

describe("modifyLayout and withLayoutItem", () => {
  it("modifyLayout returns a new layout and keeps the others", () => {
    const layout: Layout = { a: item("a", 0, 0, 1, 1) };
    const out = modifyLayout(layout, item("b", 1, 1, 1, 1));
    expect(Object.keys(out)).toEqual(["a", "b"]);
    expect(out).not.toBe(layout);
    expect(Object.keys(layout)).toEqual(["a"]);
  });

  it("withLayoutItem applies the callback to a clone of the named item only", () => {
    const a = item("a", 0, 0, 1, 1);
    const b = item("b", 1, 1, 1, 1);
    const [out, changed] = withLayoutItem({ a, b }, "a", (it) => {
      it.w = 7;
      return it;
    });
    expect(changed).toEqual({ ...a, w: 7 });
    expect(a.w).toBe(1);
    expect(out.b).toBe(b);
  });

  it("withLayoutItem returns the same layout and undefined for an unknown key", () => {
    const layout: Layout = { a: item("a", 0, 0, 1, 1) };
    const [out, changed] = withLayoutItem(layout, "zz", (it) => it);
    expect(out).toBe(layout);
    expect(changed).toBeUndefined();
  });

  it("cloneLayoutItem copies", () => {
    const a = item("a", 0, 0, 1, 1);
    const c = cloneLayoutItem(a);
    expect(c).toEqual(a);
    expect(c).not.toBe(a);
  });
});

describe("childrenEqual and gridLayoutPropsEquals", () => {
  const el = (key: string) => React.createElement("div", { key });
  it("compares keys, order and length", () => {
    expect(childrenEqual([el("a"), el("b")], [el("a"), el("b")])).toBe(true);
    expect(childrenEqual([el("a"), el("b")], [el("b"), el("a")])).toBe(false);
    expect(childrenEqual([el("a")], [el("a"), el("b")])).toBe(false);
  });
  it("gridLayoutPropsEquals short-circuits on identity and otherwise compares deeply", () => {
    const props: any = { cols: 2, layout: { a: item("a", 0, 0, 1, 1) } };
    expect(gridLayoutPropsEquals(props, props)).toBe(true);
    expect(gridLayoutPropsEquals(props, { ...props, layout: { a: item("a", 0, 0, 1, 1) } })).toBe(true);
    expect(gridLayoutPropsEquals(props, { ...props, cols: 3 })).toBe(false);
  });
});

describe("collides", () => {
  beforeEach(() => {
    restoreLocalStorageItem(COLLISION_KEY);
    localStorage.removeItem(COLLISION_KEY);
  });
  const base = item("a", 2, 2, 4, 4);
  it("is false for the same element", () => {
    expect(collides(base, { ...base })).toBe(false);
  });
  it("is false on each of the four sides when only touching", () => {
    expect(collides(base, item("b", 6, 2, 2, 2))).toBe(false); // right: base.x + w <= b.x
    expect(collides(base, item("b", 0, 2, 2, 2))).toBe(false); // left: base.x >= b.x + b.w
    expect(collides(base, item("b", 2, 6, 2, 2))).toBe(false); // below
    expect(collides(base, item("b", 2, 0, 2, 2))).toBe(false); // above
  });
  it("is true for one cell of overlap", () => {
    expect(collides(base, item("b", 5, 5, 2, 2))).toBe(true);
  });
  it("is false for an overlap when the user disabled collision in local storage", () => {
    localStorage.setItem(COLLISION_KEY, "true");
    expect(collides(base, item("b", 5, 5, 2, 2))).toBe(false);
  });
  it("still collides when the setting holds another value", () => {
    localStorage.setItem(COLLISION_KEY, "false");
    expect(collides(base, item("b", 5, 5, 2, 2))).toBe(true);
  });
});

describe("correctBounds and getStatics", () => {
  it("narrows an item wider than the grid and shifts one that overflows", () => {
    const layout: Layout = {
      wide: item("wide", 0, 0, 20, 1),
      over: item("over", 10, 0, 5, 1),
      ok: item("ok", 1, 0, 2, 1),
    };
    const out = correctBounds(layout, COLS);
    expect(out.wide).toMatchObject({ x: 0, w: COLS });
    expect(out.over).toMatchObject({ x: 7, w: 5 });
    expect(out.ok).toMatchObject({ x: 1, w: 2 });
  });
  it("getStatics keeps only static items", () => {
    const out = getStatics({ a: item("a", 0, 0, 1, 1, { static: true }), b: item("b", 0, 0, 1, 1) });
    expect(Object.keys(out)).toEqual(["a"]);
  });
});

describe("setTransform", () => {
  const pos = { left: 10, top: 20, width: 30, height: 40 };
  it("translates and sizes in px with a fixed height by default", () => {
    const style = setTransform(pos);
    expect(style).toMatchObject({
      transform: "translate(10px,20px)",
      WebkitTransform: "translate(10px,20px)",
      width: "30px",
      height: "40px",
      position: "absolute",
    });
  });
  it("uses auto height only for an autoHeight, visible, non-chart, non-dragged item", () => {
    expect(setTransform(pos, "text1", true).height).toBe("auto");
    expect(setTransform(pos, "text1", true, true).height).toBe("40px"); // hidden
    expect(setTransform(pos, "text1", true, false, true).height).toBe("40px"); // dragging
    expect(setTransform(pos, "myChart1", true).height).toBe("40px"); // chart, case-insensitive
    expect(setTransform(pos, undefined, true).height).toBe("auto");
  });
});

describe("synchronizeLayoutWithChildren", () => {
  const el = (key: string | null) => React.createElement("div", key === null ? {} : { key });
  it("keeps cloned items for children that have one, drops the others and corrects bounds", () => {
    const initial: Layout = { a: item("a", 10, 0, 5, 1), gone: item("gone", 0, 0, 1, 1) };
    const out = synchronizeLayoutWithChildren(initial, [el("a"), el("new"), el(null)], COLS);
    expect(Object.keys(out)).toEqual(["a"]);
    expect(out.a).toMatchObject({ x: 7, w: 5 });
    expect(out.a).not.toBe(initial.a);
    expect(initial.a.x).toBe(10);
  });
  it("accepts a missing initial layout", () => {
    expect(synchronizeLayoutWithChildren(undefined as unknown as Layout, [el("a")], COLS)).toEqual({});
  });
});

describe("cascade extras", () => {
  it("keeps hidden items where they are and does not push others for them", () => {
    const layout: Layout = {
      a: item("a", 0, 0, 4, 4),
      h: item("h", 0, 0, 4, 4, { hide: true }),
      b: item("b", 0, 2, 4, 2),
    };
    const out = cascade(layout);
    expect(out.h).toMatchObject({ x: 0, y: 0 });
    expect(out.b.y).toBe(4);
  });
  it("moves a colliding item below a prior item and strips isDragging", () => {
    const layout: Layout = {
      d: item("d", 0, 0, 4, 4, { isDragging: true }),
      b: item("b", 0, 1, 4, 2),
    };
    const out = cascade(layout);
    expect(out.d.y).toBe(0);
    expect(out.d.isDragging).toBeUndefined();
    expect(out.b.y).toBe(4);
  });
  it("leaves already separated items alone and keeps static items in place", () => {
    const layout: Layout = {
      s: item("s", 0, 0, 4, 4, { static: true }),
      b: item("b", 4, 0, 4, 4),
      c: item("c", 0, 2, 4, 2),
    };
    const out = cascade(layout);
    expect(out.s.y).toBe(0);
    expect(out.b.y).toBe(0);
    expect(out.c.y).toBe(4);
  });
});

describe("resize and drag helpers", () => {
  it("calcResizeXY shifts the origin only for the west and north handles", () => {
    expect(calcResizeXY("e", 5, 6)).toEqual({ deltaX: 0, deltaY: 0 });
    expect(calcResizeXY("w", 5, 6)).toEqual({ deltaX: -5, deltaY: 0 });
    expect(calcResizeXY("n", 5, 6)).toEqual({ deltaX: 0, deltaY: -6 });
    expect(calcResizeXY("nw", 5, 6)).toEqual({ deltaX: -5, deltaY: -6 });
    expect(calcResizeXY("se", 5, 6)).toEqual({ deltaX: 0, deltaY: 0 });
  });
  it("getDraggingNewPosition adds the deltas", () => {
    expect(getDraggingNewPosition({ top: 10, left: 20 }, -3, 4)).toEqual({ top: 14, left: 17 });
  });
  it("calcOffsetXY is relative to the node and divided by the scale", () => {
    const node = document.createElement("div");
    node.getBoundingClientRect = () => ({ left: 100, top: 50 }) as DOMRect;
    const e = { clientX: 160, clientY: 90 } as React.DragEvent<HTMLElement>;
    expect(calcOffsetXY(e, node as HTMLDivElement)).toEqual({ offsetX: 60, offsetY: 40 });
    expect(calcOffsetXY(e, node as HTMLDivElement, 2)).toEqual({ offsetX: 30, offsetY: 20 });
  });
});

describe("item predicates", () => {
  it("isOutOfBox is true for negative coordinates and hidden items", () => {
    expect(isOutOfBox(item("a", -1, 0, 1, 1))).toBe(true);
    expect(isOutOfBox(item("a", 0, -1, 1, 1))).toBe(true);
    expect(isOutOfBox(item("a", 0, 0, 1, 1, { hide: true }))).toBe(true);
    expect(isOutOfBox(item("a", 0, 0, 1, 1))).toBe(false);
  });
  it("draggable and resizable default to true and obey an explicit false", () => {
    expect(isItemDraggable(item("a", 0, 0, 1, 1))).toBe(true);
    expect(isItemDraggable(item("a", 0, 0, 1, 1, { isDraggable: false }))).toBe(false);
    expect(isItemResizable(item("a", 0, 0, 1, 1))).toBe(true);
    expect(isItemResizable(item("a", 0, 0, 1, 1, { isResizable: false }))).toBe(false);
  });
  it("resize handles: explicit handles win; otherwise none unselected, e/w auto height, all eight selected", () => {
    const plain = item("a", 0, 0, 1, 1);
    const extra = (o: object) => ({ name: "a", comp: null, compType: "text" as any, ...o });
    expect(getItemResizeHandles(item("a", 0, 0, 1, 1, { resizeHandles: ["n"] }), extra({ isSelected: true }))).toEqual(["n"]);
    expect(getItemResizeHandles(item("a", 0, 0, 1, 1, { resizeHandles: [] }), extra({ isSelected: true }))).toHaveLength(8);
    expect(getItemResizeHandles(plain)).toEqual([]);
    expect(getItemResizeHandles(plain, extra({ isSelected: false }))).toEqual([]);
    expect(getItemResizeHandles(plain, extra({ isSelected: true, autoHeight: true }))).toEqual(["e", "w"]);
    expect(getItemResizeHandles(plain, extra({ isSelected: true }))).toEqual(["s", "n", "w", "e", "sw", "nw", "se", "ne"]);
  });
  it("canResizeRight / canResizeBottom look for an e / s handle", () => {
    const plain = item("a", 0, 0, 1, 1);
    const extra = (o: object) => ({ name: "a", comp: null, compType: "text" as any, ...o });
    expect(canResizeRight(plain)).toBe(false);
    expect(canResizeBottom(plain)).toBe(false);
    expect(canResizeRight(plain, extra({ isSelected: true, autoHeight: true }))).toBe(true);
    expect(canResizeBottom(plain, extra({ isSelected: true, autoHeight: true }))).toBe(false);
    expect(canResizeBottom(plain, extra({ isSelected: true }))).toBe(true);
    expect(canResizeBottom(item("a", 0, 0, 1, 1, { resizeHandles: ["se"] }))).toBe(true);
  });
});

describe("sticky items", () => {
  const layout: Layout = {
    top: item("top", 0, 0, 4, 2),
    mid: item("mid", 0, 2, 4, 2),
    low: item("low", 2, 4, 4, 2),
    side: item("side", 8, 2, 2, 2),
  };
  it("getStickyItemMap lists items directly below with overlapping columns", () => {
    const map = getStickyItemMap(layout);
    expect([...map.top]).toEqual(["mid"]);
    expect([...map.mid]).toEqual(["low"]);
    expect([...map.low]).toEqual([]);
    expect([...map.side]).toEqual([]);
  });
  it("changeStickyItem without a map only replaces the item", () => {
    const out = changeStickyItem(layout, { ...layout.top, h: 5 });
    expect(out.top.h).toBe(5);
    expect(out.mid.y).toBe(2);
  });
  it("changeStickyItem pushes the chain below a grown item", () => {
    const out = changeStickyItem(layout, { ...layout.top, h: 5 }, getStickyItemMap(layout));
    expect(out.mid.y).toBe(5);
    expect(out.low.y).toBe(7);
    expect(out.side.y).toBe(2);
  });
  it("changeStickyItem keeps an item above its other upper neighbours and does not chain through zero height", () => {
    const l: Layout = {
      a: item("a", 0, 0, 4, 2),
      up: item("up", 4, 0, 4, 1),
      b: item("b", 2, 2, 4, 2),
      c: item("c", 2, 4, 4, 2),
    };
    const shrink = changeStickyItem(l, { ...l.a, h: 0 }, getStickyItemMap(l));
    // a shrinks to nothing, but b also sits below "up" (bottom 1) in its columns: it cannot go above that
    expect(shrink.b.y).toBe(1);
    const zero: Layout = { a: item("a", 0, 0, 4, 2), b: item("b", 0, 2, 4, 0), c: item("c", 0, 2, 4, 2) };
    const map = { a: new Set(["b"]), b: new Set(["c"]), c: new Set<string>() };
    const out = changeStickyItem(zero, { ...zero.a, h: 3 }, map);
    expect(out.b.y).toBe(3);
    expect(out.c.y).toBe(2); // zero-height b is not queued, so its followers stay
  });
  it("changeStickyItem skips hidden or missing sticky items", () => {
    const l: Layout = { a: item("a", 0, 0, 4, 2), b: item("b", 0, 2, 4, 2, { hide: true }) };
    const map = { a: new Set(["b", "ghost"]) };
    const out = changeStickyItem(l, { ...l.a, h: 6 }, map);
    expect(out.b.y).toBe(2);
    expect(out.ghost).toBeUndefined();
  });
});

describe("moveToZero and calcPasteBaseXY", () => {
  it("moveToZero shifts the top-left item to the origin", () => {
    const out = moveToZero({ a: item("a", 3, 4, 1, 1), b: item("b", 5, 9, 1, 1) });
    expect(out.a).toMatchObject({ x: 0, y: 0 });
    expect(out.b).toMatchObject({ x: 2, y: 5 });
  });
  it("calcPasteBaseXY uses the selected keys, or the layout bottom when nothing is selected", () => {
    const layout: Layout = { a: item("a", 3, 0, 2, 2), b: item("b", 1, 5, 2, 2) };
    expect(calcPasteBaseXY(layout, ["a", "b"])).toEqual({ x: 1, y: 7 });
    expect(calcPasteBaseXY(layout, ["a"])).toEqual({ x: 3, y: 2 });
    expect(calcPasteBaseXY(layout, ["nope"])).toEqual({ x: 0, y: 7 });
    expect(calcPasteBaseXY(layout)).toEqual({ x: 0, y: 7 });
  });
});

describe("calcLeftAdjacentItems", () => {
  it("lists items touching on the left side and overlapping vertically", () => {
    const layout: Layout = {
      l: item("l", 0, 0, 2, 4),
      r: item("r", 2, 3, 2, 4),
      far: item("far", 2, 10, 2, 1),
      gap: item("gap", 5, 0, 1, 1),
    };
    expect(calcLeftAdjacentItems(layout)).toEqual({ l: [], r: ["l"], far: [], gap: [] });
  });
});

describe("shiftInside", () => {
  it("returns the items unchanged when they already fit", () => {
    const items = [item("a", 1, 1, 2, 2)];
    expect(shiftInside(PARAMS, items)).toEqual(items);
  });
  it("shifts right when the group sticks out on the left or top", () => {
    const out = shiftInside(PARAMS, [item("a", -2, -1, 2, 2), item("b", 1, 3, 2, 2)]);
    expect(out[0]).toMatchObject({ x: 0, y: 0 });
    expect(out[1]).toMatchObject({ x: 3, y: 4 });
  });
  it("shifts left and up when the group sticks out on the right or bottom", () => {
    const out = shiftInside(PARAMS, [item("a", 10, 19, 4, 3)]);
    expect(out[0]).toMatchObject({ x: 8, y: 17, w: 4, h: 3 });
  });
  it("truncates an item wider or taller than the grid", () => {
    const out = shiftInside(PARAMS, [item("a", 2, 2, 15, 25)]);
    expect(out[0]).toMatchObject({ x: 0, y: 0, w: COLS, h: ROWS });
  });
  it("does not shift farther than the min side allows", () => {
    // group spans x 1..14: shifting left by 2 would leave minX = -1, so it stops at -minX = -1
    const out = shiftInside(PARAMS, [item("a", 1, 0, 2, 1), item("b", 12, 0, 2, 1)]);
    expect(out[0].x).toBe(0);
    expect(out[1]).toMatchObject({ x: 10, w: 2 });
  });
});

describe("narrow and narrowItems", () => {
  it("narrow clips to start and end with a width of at least 1", () => {
    expect(narrow(item("a", -2, 0, 4, 1), 0, 10)).toMatchObject({ x: 0, w: 2 });
    expect(narrow(item("a", -5, 0, 2, 1), 0, 10)).toMatchObject({ x: 0, w: 1 });
    expect(narrow(item("a", 8, 0, 4, 1), 0, 10)).toMatchObject({ x: 8, w: 2 });
    expect(narrow(item("a", 12, 0, 4, 1), 0, 10)).toMatchObject({ x: 9, w: 1 });
    expect(narrow(item("a", 2, 0, 4, 1), undefined, 10)).toMatchObject({ x: 2, w: 4 });
  });
  it("narrowItems squeezes overlapping neighbours so that nothing leaves the grid", () => {
    const out = narrowItems([item("a", 0, 0, 8, 2), item("b", 4, 0, 8, 2)], COLS);
    const byId = Object.fromEntries(out.map((i) => [i.i, i]));
    expect(byId.a.x + byId.a.w).toBeLessThanOrEqual(byId.b.x);
    expect(byId.b.x + byId.b.w).toBeLessThanOrEqual(COLS);
    expect(byId.a.w).toBeGreaterThanOrEqual(1);
    expect(byId.b.w).toBeGreaterThanOrEqual(1);
  });
  it("narrowItems leaves rows that do not share vertical space independent", () => {
    const out = narrowItems([item("a", 0, 0, 12, 1), item("b", 0, 5, 12, 1)], COLS);
    expect(out.map((i) => [i.x, i.w])).toEqual([[0, 12], [0, 12]]);
  });
});

describe("validity and intersection", () => {
  it("isValidLayoutItem checks each of the six bounds", () => {
    expect(isValidLayoutItem(item("a", 0, 0, 12, 20), PARAMS)).toBe(true);
    expect(isValidLayoutItem(item("a", -1, 0, 1, 1), PARAMS)).toBe(false);
    expect(isValidLayoutItem(item("a", 0, -1, 1, 1), PARAMS)).toBe(false);
    expect(isValidLayoutItem(item("a", 0, 0, 0, 1), PARAMS)).toBe(false);
    expect(isValidLayoutItem(item("a", 0, 0, 1, 0), PARAMS)).toBe(false);
    expect(isValidLayoutItem(item("a", 11, 0, 2, 1), PARAMS)).toBe(false);
    expect(isValidLayoutItem(item("a", 0, 19, 1, 2), PARAMS)).toBe(false);
  });
  it("hasIntersections is true only for overlapping areas, not touching ones", () => {
    const a = [item("a", 0, 0, 2, 2)];
    expect(hasIntersections(a, [item("b", 1, 1, 2, 2)])).toBe(true);
    expect(hasIntersections(a, [item("b", 2, 0, 2, 2)])).toBe(false);
    expect(hasIntersections(a, [item("b", 0, 2, 2, 2)])).toBe(false);
    expect(hasIntersections(a, [])).toBe(false);
    expect(hasIntersections([], a)).toBe(false);
    expect(hasIntersections(a, [item("far", 9, 9, 1, 1), item("b", 0, 1, 1, 1)])).toBe(true);
  });
});

describe("in-canvas counter", () => {
  it("starts at 0 and is clamped to [-1, 1]", () => {
    expect(getInCanvasCount()).toBe(0);
    updateInCanvasCount(1);
    expect(getInCanvasCount()).toBe(1);
    updateInCanvasCount(1);
    expect(getInCanvasCount()).toBe(1);
    updateInCanvasCount(-5);
    expect(getInCanvasCount()).toBe(-1);
  });
  it("does not touch the dragging state when the value does not change", () => {
    updateInCanvasCount(0);
    expect(draggingUtils.isDragging()).toBe(false);
    updateInCanvasCount(1);
    expect(draggingUtils.isDragging()).toBe(true);
  });
});

describe("edgeScroll", () => {
  const scrollable = (top: number) => {
    const el = document.createElement("div");
    el.scrollTop = top;
    return el;
  };
  it("scrolls up near the top edge, faster the closer to it", () => {
    const near = scrollable(100);
    edgeScroll(near, 0);
    expect(near.scrollTop).toBe(100 - 6);
    const mid = scrollable(100);
    edgeScroll(mid, 0.075);
    expect(mid.scrollTop).toBe(100 - 4);
  });
  it("scrolls down near the bottom edge", () => {
    const el = scrollable(100);
    edgeScroll(el, 1);
    expect(el.scrollTop).toBe(106);
  });
  it("does nothing in the middle, nor exactly at the threshold", () => {
    const el = scrollable(100);
    edgeScroll(el, 0.5);
    edgeScroll(el, 0.15);
    edgeScroll(el, 0.85);
    expect(el.scrollTop).toBe(100);
  });
});

describe("calcTotalHeight", () => {
  it("spans from the highest top to the lowest bottom", () => {
    expect(calcTotalHeight([item("a", 0, 2, 1, 3), item("b", 0, 10, 1, 2)])).toBe(10);
  });
  it("is 0 for an empty list", () => {
    expect(calcTotalHeight([])).toBe(0);
  });
});
