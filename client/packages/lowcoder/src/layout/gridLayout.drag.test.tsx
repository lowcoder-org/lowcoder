import { act, screen } from "@testing-library/react";
import { stubElementSizes } from "test/browser.test.helpers";
import { registerRestorer } from "test/teardown.test.helpers";
import {
  COL_PX,
  DROPPING_KEY,
  GRID_WIDTH,
  dataTransfer,
  extraFor,
  fireDrag,
  flushFrames,
  GridHandle,
  layoutItem,
  renderGrid,
  ROW_PX,
  stubObservedSizes,
} from "test/layout/gridHarness.test.helpers";
import { draggingUtils } from "./draggingUtils";
import { FLY_START_INFO } from "./gridLayout";
import { DEFAULT_POSITION_PARAMS } from "./calculateUtils";
import type { Layout } from "./utils";

const L: Layout = {
  a: layoutItem("a", 0, 0, 2, 2),
  b: layoutItem("b", 4, 0, 3, 3),
};
const AFTER_FRAME_MS = 20;
const COLLISION_DELAY_MS = 100;
const HEIGHT_DELAY_MS = 5;

beforeEach(() => {
  // the grid commits drag state once per animation frame and delays some moves by wall clock time: both are faked
  jest.useFakeTimers();
  registerRestorer(() => jest.useRealTimers());
  stubElementSizes();
});

function px(g: GridHandle, key: string) {
  const el = g.container.querySelector(`[id="${key}"]`) as HTMLElement | null;
  return el && { transform: el.style.transform, width: el.style.width, height: el.style.height, opacity: el.style.opacity };
}
function at(x: number, y: number) {
  return `translate(${x * COL_PX}px,${y * ROW_PX}px)`;
}
function placeholder(g: GridHandle) {
  return px(g, DROPPING_KEY);
}
function lastChange(g: GridHandle): Layout {
  const calls = g.onLayoutChange.mock.calls;
  return calls[calls.length - 1][0];
}

/** Picks the item up at its top-left corner area (50, 10) and starts the frame-driven part of the drag. */
function pickUp(g: GridHandle, name: string, x = 50, y = 10) {
  fireDrag("dragStart", g.itemEl(name), { x, y });
  fireDrag("drag", g.itemEl(name));
  flushFrames(AFTER_FRAME_MS);
}

describe("dragging an item inside its canvas", () => {
  it("reports the dragged items when the drag starts, and sets the drag image", () => {
    const g = renderGrid(L);
    const dt = dataTransfer();
    fireDrag("dragStart", g.itemEl("a"), { x: 50, y: 10, dataTransfer: dt });
    expect(dt.setDragImage).toHaveBeenCalledTimes(1);
    expect(g.onFlyStart).toHaveBeenCalledTimes(1);
    const [layout, dragged] = g.onFlyStart.mock.calls[0];
    expect(Object.keys(layout).sort()).toEqual(["a", "b"]);
    expect(Object.keys(dragged)).toEqual(["a"]);
    expect(draggingUtils.isDragging()).toBe(true);
    expect(draggingUtils.getData("i")).toBe("a");
  });

  it("keeps a placeholder where the item was and hides the original, once the drag runs", () => {
    const g = renderGrid(L);
    pickUp(g, "a");
    expect(placeholder(g)).toMatchObject({ transform: at(0, 0), width: `${2 * COL_PX}px`, height: `${2 * ROW_PX}px` });
    expect(px(g, "a")!.opacity).toBe("0");
    expect(g.container.querySelector(".react-grid-placeholder")).not.toBeNull();
    expect(g.onFlyDrop).not.toHaveBeenCalled();
  });

  it("moves the placeholder with the pointer and drops the item there", () => {
    const g = renderGrid(L);
    pickUp(g, "a", 50, 10);
    // pointer +600 px right, +40 px down: 6 columns, 2 rows
    fireDrag("dragOver", g.gridEl(), { x: 650, y: 50 });
    flushFrames(AFTER_FRAME_MS);
    expect(placeholder(g)!.transform).toBe(at(6, 2));
    fireDrag("dragEnd", g.itemEl("a"), { dropEffect: "move" });
    flushFrames(AFTER_FRAME_MS);

    expect(g.onFlyDrop).toHaveBeenCalledTimes(1);
    const [layout, items] = g.onFlyDrop.mock.calls[0];
    expect(Object.keys(items)).toEqual(["a"]);
    expect(items.a).toMatchObject({ x: 6, y: 2, w: 2, h: 2 });
    expect(layout.a).toMatchObject({ x: 6, y: 2 });
    // the neighbour it landed on is pushed below it
    expect(layout.b).toMatchObject({ x: 4, y: 4 });
    expect(lastChange(g).a).toMatchObject({ x: 6, y: 2 });
    expect(px(g, "a")).toMatchObject({ transform: at(6, 2), opacity: "" });
    expect(placeholder(g)).toBeNull();
    expect(draggingUtils.isDragging()).toBe(false);
  });

  it("only the latest pointer position of a frame is committed", () => {
    const g = renderGrid(L);
    pickUp(g, "a", 50, 10);
    fireDrag("dragOver", g.gridEl(), { x: 250, y: 10 });
    fireDrag("dragOver", g.gridEl(), { x: 850, y: 10 });
    // nothing is rendered before the frame: the placeholder is still where the drag started
    expect(placeholder(g)!.transform).toBe(at(0, 0));
    flushFrames(AFTER_FRAME_MS);
    expect(placeholder(g)!.transform).toBe(at(8, 0));
  });

  it("narrows an item dragged over the right edge so that it ends at the edge", () => {
    const g = renderGrid(L);
    pickUp(g, "a", 50, 10);
    fireDrag("dragOver", g.gridEl(), { x: 1190, y: 10 }); // x = 11.4 -> 11, one column left of two
    flushFrames(AFTER_FRAME_MS);
    fireDrag("dragEnd", g.itemEl("a"), { dropEffect: "move" });
    const [, items] = g.onFlyDrop.mock.calls[0];
    expect(items.a).toMatchObject({ x: 11, w: 1, y: 0, h: 2 });
  });

  it("narrows an item dragged over the left edge to start at the edge", () => {
    const l: Layout = { a: layoutItem("a", 6, 4, 2, 2) };
    const g = renderGrid(l);
    pickUp(g, "a", 650, 90);
    fireDrag("dragOver", g.gridEl(), { x: -100, y: 90 }); // x = 6 - 7.5 = -1.5 -> -1
    flushFrames(AFTER_FRAME_MS);
    fireDrag("dragEnd", g.itemEl("a"), { dropEffect: "move" });
    const [, items] = g.onFlyDrop.mock.calls[0];
    expect(items.a).toMatchObject({ x: 0, w: 1, y: 4, h: 2 });
  });

  it("shifts an item dragged above the top edge back down, keeping its size", () => {
    const l: Layout = { a: layoutItem("a", 6, 4, 2, 2) };
    const g = renderGrid(l);
    pickUp(g, "a", 650, 90);
    fireDrag("dragOver", g.gridEl(), { x: 650, y: -200 });
    flushFrames(AFTER_FRAME_MS);
    fireDrag("dragEnd", g.itemEl("a"), { dropEffect: "move" });
    const [, items] = g.onFlyDrop.mock.calls[0];
    expect(items.a).toMatchObject({ x: 6, y: 0, w: 2, h: 2 });
  });

  it("cancels the move when the drop effect is none inside the canvas", () => {
    const g = renderGrid(L);
    pickUp(g, "a", 50, 10);
    fireDrag("dragOver", g.gridEl(), { x: 650, y: 50 });
    flushFrames(AFTER_FRAME_MS);
    g.onLayoutChange.mockClear();
    fireDrag("dragEnd", g.itemEl("a"), { dropEffect: "none" });
    flushFrames(AFTER_FRAME_MS);
    expect(g.onFlyDrop).not.toHaveBeenCalled();
    expect(px(g, "a")).toMatchObject({ transform: at(0, 0), opacity: "" });
    expect(px(g, "b")!.transform).toBe(at(4, 0));
    expect(placeholder(g)).toBeNull();
    expect(g.onLayoutChange).not.toHaveBeenCalled();
    expect(draggingUtils.isDragging()).toBe(false);
  });

  it("still drops when the pointer left the canvas and the drop effect is none (esc outside is not told apart)", () => {
    const g = renderGrid(L);
    pickUp(g, "a", 50, 10); // never dragged over the grid: counts as outside
    fireDrag("dragEnd", g.itemEl("a"), { dropEffect: "none" });
    expect(g.onFlyDrop).toHaveBeenCalledTimes(1);
  });

  it("ignores a drag end that no drag started", () => {
    const g = renderGrid(L);
    fireDrag("dragEnd", g.itemEl("a"), { dropEffect: "move" });
    expect(g.onFlyDrop).not.toHaveBeenCalled();
    expect(g.onLayoutChange).not.toHaveBeenCalled();
  });

  it.each(["input", "textarea"] as const)("the grid does not take a drag over while a %s has the focus", (tag) => {
    const g = renderGrid(L);
    const field = document.createElement(tag);
    document.body.appendChild(field);
    registerRestorer(() => field.remove());
    field.focus();
    expect(document.activeElement).toBe(field);
    const notPrevented = fireDrag("dragStart", g.itemEl("a"), { x: 50, y: 10 });
    expect(notPrevented).toBe(false); // the browser drag is cancelled, so that the text can be selected
    expect(g.onFlyStart).not.toHaveBeenCalled();
    expect(draggingUtils.getData(FLY_START_INFO)).toBeUndefined();
  });

  it("drags all selected items together, keeping their distance", () => {
    const two: Layout = { a: layoutItem("a", 0, 0, 2, 2), b: layoutItem("b", 4, 0, 2, 2) };
    const g = renderGrid(two, { extraLayout: extraFor(two, { a: { isSelected: true }, b: { isSelected: true } }) });
    fireDrag("dragStart", g.itemEl("a"), { x: 50, y: 10 });
    expect(Object.keys(g.onFlyStart.mock.calls[0][1]).sort()).toEqual(["a", "b"]);
    fireDrag("drag", g.itemEl("a"));
    flushFrames(AFTER_FRAME_MS);
    fireDrag("dragOver", g.gridEl(), { x: 250, y: 50 }); // +200 px, +40 px: 2 columns, 2 rows
    flushFrames(AFTER_FRAME_MS);
    fireDrag("dragEnd", g.itemEl("a"), { dropEffect: "move" });
    const [, items] = g.onFlyDrop.mock.calls[0];
    expect(items.a).toMatchObject({ x: 2, y: 2 });
    expect(items.b).toMatchObject({ x: 6, y: 2 });
  });

  it("drags only the grabbed item when it is not part of the selection", () => {
    const two: Layout = { a: layoutItem("a", 0, 0, 2, 2), b: layoutItem("b", 4, 0, 2, 2) };
    const g = renderGrid(two, { extraLayout: extraFor(two, { b: { isSelected: true } }) });
    fireDrag("dragStart", g.itemEl("a"), { x: 50, y: 10 });
    expect(Object.keys(g.onFlyStart.mock.calls[0][1])).toEqual(["a"]);
  });

  it("keeps neighbours that touch on the left side together when they cross into a grid of other column width", () => {
    // 1200 px source (100 px columns), 1050 px target (87.5 px columns): the two widths round independently
    const two: Layout = { a: layoutItem("a", 0, 0, 3, 2), b: layoutItem("b", 3, 0, 3, 2) };
    const source = renderGrid(two, { extraLayout: extraFor(two, { a: { isSelected: true }, b: { isSelected: true } }) });
    const target = renderGrid({ t: layoutItem("t", 0, 6, 1, 1) }, { width: 1050, childKeys: ["t"] });
    fireDrag("dragStart", source.itemEl("a"), { x: 50, y: 10 });
    fireDrag("drag", source.itemEl("a"));
    flushFrames(AFTER_FRAME_MS);
    // +300 px: the left edges land at 300 px and 600 px, which round to columns 3 and 7 of 87.5 px each; the items are
    // 3 columns wide, so rounding alone would leave a gap of one column between them
    fireDrag("dragOver", target.gridEl(), { x: 350, y: 10 });
    flushFrames(AFTER_FRAME_MS);
    fireDrag("dragEnd", source.itemEl("a"), { dropEffect: "move" });
    const [, items] = target.onFlyDrop.mock.calls[0];
    expect(items.a).toMatchObject({ x: 3, w: 3 });
    expect(items.b).toMatchObject({ x: 6, w: 3 });
  });

  it("scrolls the scroll container when the pointer is near its top or bottom edge", () => {
    const scroller = document.createElement("div");
    Object.defineProperty(scroller, "clientHeight", { value: 1000, configurable: true });
    scroller.scrollTop = 100;
    const g = renderGrid(L, { scrollContainerRef: { current: scroller } });
    pickUp(g, "a", 50, 10);
    fireDrag("dragOver", g.gridEl(), { x: 50, y: 110 }); // (110 - 100) / 1000: inside the top 15 percent
    expect(scroller.scrollTop).toBeLessThan(100);
    expect(scroller.scrollTop).toBeGreaterThanOrEqual(94);
    const afterTop = scroller.scrollTop;
    fireDrag("dragOver", g.gridEl(), { x: 50, y: 1090 }); // (1090 - 94) / 1000 = 0.996
    expect(scroller.scrollTop).toBeGreaterThan(afterTop);
  });

  it("does not scroll when the pointer is in the middle of the scroll container", () => {
    const scroller = document.createElement("div");
    Object.defineProperty(scroller, "clientHeight", { value: 1000, configurable: true });
    scroller.scrollTop = 100;
    const g = renderGrid(L, { scrollContainerRef: { current: scroller } });
    pickUp(g, "a", 50, 10);
    fireDrag("dragOver", g.gridEl(), { x: 50, y: 600 });
    expect(scroller.scrollTop).toBe(100);
  });

  it("ignores a drop event on the grid during an inner drag (the drag end decides)", () => {
    const g = renderGrid(L);
    pickUp(g, "a", 50, 10);
    fireDrag("dragOver", g.gridEl(), { x: 650, y: 50 });
    fireDrag("drop", g.gridEl(), { x: 650, y: 50 });
    expect(g.onDrop).not.toHaveBeenCalled();
    expect(draggingUtils.isDragging()).toBe(true);
  });

  it("renders the placeholder in the colour of the comp type: modules differ from other comps", () => {
    const mod: Layout = { a: layoutItem("a", 0, 0, 2, 2) };
    const plain = renderGrid(mod);
    pickUp(plain, "a");
    const plainBg = getComputedStyle(plain.container.querySelector(".react-grid-placeholder") as HTMLElement).backgroundColor;
    plain.unmount();
    draggingUtils.clearData();
    const m = renderGrid(mod, { extraLayout: extraFor(mod, { a: { compType: "module" as any } }) });
    pickUp(m, "a");
    const moduleBg = getComputedStyle(m.container.querySelector(".react-grid-placeholder") as HTMLElement).backgroundColor;
    expect(plainBg).not.toBe("");
    expect(moduleBg).not.toBe("");
    expect(moduleBg).not.toBe(plainBg);
  });
});

describe("dropping a new component from the panel", () => {
  const SIZE = { size: { w: 3, h: 2 } };

  function over(g: GridHandle, x: number, y: number) {
    fireDrag("dragOver", g.gridEl(), { x, y });
    flushFrames(AFTER_FRAME_MS);
  }

  it("shows a placeholder of the dragged size, centred under the pointer", () => {
    const g = renderGrid(L, { onDropDragOver: () => SIZE });
    over(g, 650, 130); // top-left = (650 - 150, 130 - 20): 5 columns, 5.5 rows
    expect(placeholder(g)).toMatchObject({
      transform: at(5, Math.round(110 / ROW_PX)),
      width: `${3 * COL_PX}px`,
      height: `${2 * ROW_PX}px`,
    });
  });

  it("shows nothing while the callback does not accept the drag", () => {
    const g = renderGrid(L, { onDropDragOver: () => undefined });
    over(g, 650, 130);
    expect(placeholder(g)).toBeNull();
  });

  it("falls back to the default dropping item size when the callback gives no size", () => {
    const g = renderGrid(L, { onDropDragOver: () => ({ size: {} }) });
    over(g, 650, 130);
    expect(placeholder(g)).toMatchObject({ width: `${2 * COL_PX}px`, height: `${2 * ROW_PX}px` });
  });

  it("keeps an auto height canvas at least as high as it was measured when a drop hovers it", () => {
    const sizes = stubObservedSizes();
    const g = renderGrid(L, { autoHeight: true, isCanvas: true, onDropDragOver: () => SIZE });
    const content = () => g.gridEl().firstElementChild as HTMLElement;
    act(() => {
      jest.advanceTimersByTime(1); // react-resize-detector hands its target to the observer from a zero-delay timer
    });
    sizes.report(g.gridEl(), GRID_WIDTH, 200);
    act(() => {
      jest.advanceTimersByTime(200); // and debounces what the observer reports
    });
    expect(content().style.minHeight).toBe("100%");
    over(g, 950, 20);
    expect(content().style.minHeight).toBe("200px");
    g.update({ autoHeight: true, isCanvas: true, minHeight: "300px", onDropDragOver: () => SIZE });
    expect(content().style.minHeight).toBe("max(300px, 200px)");
  });

  it("falls back to a one by one dropping item when none is given", () => {
    const g = renderGrid(L, { droppingItem: undefined, onDropDragOver: () => ({ size: {} }) });
    over(g, 650, 130);
    expect(placeholder(g)).toMatchObject({ width: `${COL_PX}px`, height: `${ROW_PX}px` });
  });

  it("passes the drag event to onDropDragOver", () => {
    const onDropDragOver = jest.fn(() => SIZE);
    const g = renderGrid(L, { onDropDragOver });
    over(g, 650, 130);
    expect(onDropDragOver).toHaveBeenCalled();
    const e = (onDropDragOver.mock.calls as unknown as any[][])[0][0];
    expect(e.clientX).toBe(650);
    expect(e.clientY).toBe(130);
  });

  it("drops the placeholder item through onDrop, without it in the layout", () => {
    const g = renderGrid(L, { onDropDragOver: () => SIZE });
    over(g, 650, 130);
    fireDrag("drop", g.gridEl(), { x: 650, y: 130 });
    expect(g.onDrop).toHaveBeenCalledTimes(1);
    const [layout, items] = g.onDrop.mock.calls[0];
    expect(Object.keys(layout).sort()).toEqual(["a", "b"]);
    expect(Object.keys(items)).toEqual([DROPPING_KEY]);
    expect(items[DROPPING_KEY]).toMatchObject({ x: 5, w: 3, h: 2 });
    expect(draggingUtils.isDragging()).toBe(false);
    flushFrames(AFTER_FRAME_MS);
    expect(placeholder(g)).toBeNull();
  });

  it("drops with the latest pointer position of the frame, even before it is rendered", () => {
    const g = renderGrid(L, { onDropDragOver: () => SIZE });
    over(g, 650, 130);
    fireDrag("dragOver", g.gridEl(), { x: 950, y: 130 }); // not flushed
    expect(placeholder(g)!.transform).toBe(at(5, Math.round(110 / ROW_PX))); // still drawn at the old place
    fireDrag("drop", g.gridEl(), { x: 950, y: 130 });
    expect(g.onDrop.mock.calls[0][1][DROPPING_KEY].x).toBe(8);
  });

  it("clamps the placeholder to the left edge by narrowing it", () => {
    const g = renderGrid(L, { onDropDragOver: () => SIZE });
    over(g, 0, 130); // left = -150 px: x = -1.5 -> -1 or -2, cut at 0
    const p = placeholder(g)!;
    expect(p.transform.startsWith("translate(0px,")).toBe(true);
    expect(parseInt(p.width)).toBeLessThan(3 * COL_PX);
    expect(parseInt(p.width)).toBeGreaterThanOrEqual(COL_PX);
  });

  it("narrows the placeholder at the right edge so that it ends there", () => {
    const g = renderGrid(L, { onDropDragOver: () => SIZE });
    over(g, 1190, 130);
    const p = placeholder(g)!;
    // left = 1040 px: column 10 of 12, so only two of the three columns fit
    expect(p.transform).toBe(`translate(${10 * COL_PX}px,${Math.round(110 / ROW_PX) * ROW_PX}px)`);
    expect(p.width).toBe(`${2 * COL_PX}px`);
  });

  it("converts the size from the grid it comes from, keeping its pixel size", () => {
    const narrowSource = { ...DEFAULT_POSITION_PARAMS, cols: 12, containerWidth: 600, rowHeight: ROW_PX };
    const g = renderGrid(L, { onDropDragOver: () => ({ size: { w: 4, h: 2 }, positionParams: narrowSource }) });
    over(g, 650, 130);
    // 4 columns of 50 px are 200 px: 2 columns of 100 px here
    expect(placeholder(g)!.width).toBe(`${2 * COL_PX}px`);
    expect(placeholder(g)!.height).toBe(`${2 * ROW_PX}px`);
  });

  it("does nothing for drag events when the grid is not droppable", () => {
    const g = renderGrid(L, { isDroppable: false, onDropDragOver: () => SIZE });
    over(g, 650, 130);
    fireDrag("drop", g.gridEl(), { x: 650, y: 130 });
    expect(placeholder(g)).toBeNull();
    expect(g.onDrop).not.toHaveBeenCalled();
  });

  it("removes the placeholder once the pointer left, counting nested enter and leave events", () => {
    const g = renderGrid(L, { onDropDragOver: () => SIZE });
    fireDrag("dragEnter", g.gridEl());
    fireDrag("dragEnter", g.childEl("a")!); // entering a child fires another enter on the way in
    over(g, 650, 130);
    expect(placeholder(g)).not.toBeNull();
    fireDrag("dragLeave", g.childEl("a")!);
    flushFrames(AFTER_FRAME_MS);
    expect(placeholder(g)).not.toBeNull(); // still inside the grid
    fireDrag("dragLeave", g.gridEl());
    flushFrames(AFTER_FRAME_MS);
    expect(placeholder(g)).toBeNull();
  });

  it("restores the neighbours and the layout when the drag leaves without a drop", () => {
    const g = renderGrid(L, { onDropDragOver: () => SIZE });
    fireDrag("dragEnter", g.gridEl());
    over(g, 550, 20); // on top of b: b is pushed down
    expect(px(g, "b")!.transform).toBe(at(4, 2));
    g.onLayoutChange.mockClear();
    fireDrag("dragLeave", g.gridEl());
    flushFrames(AFTER_FRAME_MS);
    expect(placeholder(g)).toBeNull();
    expect(px(g, "b")!.transform).toBe(at(4, 0));
    expect(g.onDrop).not.toHaveBeenCalled();
    expect(g.onLayoutChange).not.toHaveBeenCalled();
  });

  it("moves the neighbours out of the way while hovering", () => {
    const g = renderGrid(L, { onDropDragOver: () => SIZE });
    over(g, 550, 20); // top-left (400, 0): column 4, row 0, where b is
    expect(placeholder(g)!.transform).toBe(at(4, 0));
    expect(px(g, "b")!.transform).toBe(at(4, 2));
  });

  describe("waiting before a move that would shift or grow things", () => {
    describe("a drop that pushes a delay-collision item", () => {
      const withDelayItem: Layout = {
        a: layoutItem("a", 0, 0, 2, 2),
        c: layoutItem("c", 0, 4, 2, 2, { delayCollision: true }),
      };
      /** Hovers the spot where the dropped item lands on `c`, at clock offset 0, and again after `waitMs`. */
      function hoverTwice(waitMs: number) {
        const g = renderGrid(withDelayItem, { onDropDragOver: () => ({ size: { w: 2, h: 2 } }) });
        fireDrag("dragOver", g.gridEl(), { x: 100, y: 100 });
        act(() => {
          jest.advanceTimersByTime(waitMs);
        });
        fireDrag("dragOver", g.gridEl(), { x: 100, y: 100 });
        flushFrames(AFTER_FRAME_MS);
        return g;
      }

      it("is held back at the first hover", () => {
        const g = renderGrid(withDelayItem, { onDropDragOver: () => ({ size: { w: 2, h: 2 } }) });
        fireDrag("dragOver", g.gridEl(), { x: 100, y: 100 });
        flushFrames(AFTER_FRAME_MS);
        expect(placeholder(g)).toBeNull();
        expect(px(g, "c")!.transform).toBe(at(0, 4));
      });

      it("is still held back 1 ms before the delay is over", () => {
        expect(placeholder(hoverTwice(COLLISION_DELAY_MS - 1))).toBeNull();
      });

      it("is applied once the delay is over, and pushes the item", () => {
        const g = hoverTwice(COLLISION_DELAY_MS);
        expect(placeholder(g)).not.toBeNull();
        expect(px(g, "c")!.transform).not.toBe(at(0, 4));
      });
    });

    it("applies at once a drop that disturbs only items without delay-collision", () => {
      const l: Layout = { a: layoutItem("a", 0, 0, 2, 2), c: layoutItem("c", 0, 4, 2, 2) };
      const g = renderGrid(l, { onDropDragOver: () => ({ size: { w: 2, h: 2 } }) });
      fireDrag("dragOver", g.gridEl(), { x: 100, y: 100 });
      flushFrames(AFTER_FRAME_MS);
      expect(placeholder(g)).not.toBeNull();
    });

    describe("a move that makes an auto-height grid taller", () => {
      function growTwice(waitMs: number) {
        const g = renderGrid(L, { autoHeight: true, onDropDragOver: () => SIZE });
        fireDrag("dragOver", g.gridEl(), { x: 650, y: 400 }); // far below the content: it would grow
        act(() => {
          jest.advanceTimersByTime(waitMs);
        });
        fireDrag("dragOver", g.gridEl(), { x: 650, y: 400 });
        flushFrames(AFTER_FRAME_MS);
        return g;
      }
      it("is held back 1 ms before the delay is over", () => {
        expect(placeholder(growTwice(HEIGHT_DELAY_MS - 1))).toBeNull();
      });
      it("is applied once 5 ms have passed", () => {
        expect(placeholder(growTwice(HEIGHT_DELAY_MS))).not.toBeNull();
      });
    });

    it("does not hold a growing move in a canvas", () => {
      const g = renderGrid(L, { autoHeight: true, isCanvas: true, onDropDragOver: () => SIZE });
      over(g, 650, 400);
      expect(placeholder(g)).not.toBeNull();
    });

    it("pulls a far-away drop of an auto-height grid up to one row below the content", () => {
      const g = renderGrid(L, { autoHeight: true, onDropDragOver: () => SIZE });
      // beside the content: applied at once (no push, no growth), so that the drag is known to the grid
      over(g, 950, 20);
      over(g, 950, 2000);
      act(() => {
        jest.advanceTimersByTime(HEIGHT_DELAY_MS * 2);
      });
      over(g, 950, 2000);
      fireDrag("drop", g.gridEl(), { x: 950, y: 2000 });
      // content bottom is row 3: the item stops at row 4 instead of row 99
      expect(g.onDrop.mock.calls[0][1][DROPPING_KEY].y).toBe(4);
    });

    it("keeps a far-away drop where it is when the grid is not auto height", () => {
      const g = renderGrid(L, { onDropDragOver: () => SIZE });
      over(g, 950, 20);
      over(g, 950, 2000);
      fireDrag("drop", g.gridEl(), { x: 950, y: 2000 });
      expect(g.onDrop.mock.calls[0][1][DROPPING_KEY].y).toBe(99);
    });
  });
});

describe("dragging an item from one grid to another", () => {
  function twoGrids() {
    const source = renderGrid(L);
    const targetLayout: Layout = { t: layoutItem("t", 0, 0, 2, 2) };
    const target = renderGrid(targetLayout, { childKeys: ["t"] });
    return { source, target };
  }

  it("hands the dragged item over to the target on drop and gives up the placeholder in the source", () => {
    const { source, target } = twoGrids();
    pickUp(source, "a", 50, 10);
    fireDrag("dragOver", target.gridEl(), { x: 650, y: 130 });
    flushFrames(AFTER_FRAME_MS);
    expect(placeholder(target)).not.toBeNull();
    // the source gives up its placeholder while the pointer is over the other grid
    expect(placeholder(source)).toBeNull();
    fireDrag("dragEnd", source.itemEl("a"), { dropEffect: "move" });
    flushFrames(AFTER_FRAME_MS);
    expect(target.onFlyDrop).toHaveBeenCalledTimes(1);
    expect(source.onFlyDrop).not.toHaveBeenCalled();
    const [layout, items] = target.onFlyDrop.mock.calls[0];
    expect(Object.keys(items)).toEqual(["a"]);
    expect(Object.keys(layout).sort()).toEqual(["a", "t"]);
    // the pointer moved by (600, 120) px from the pick-up point: 6 columns right, 6 rows down; same column width
    expect(items.a).toMatchObject({ x: 6, y: 6, w: 2, h: 2 });
    expect(layout.t).toMatchObject({ x: 0, y: 0, w: 2, h: 2 });
    expect(placeholder(target)).toBeNull();
    expect(draggingUtils.isDragging()).toBe(false);
  });

  it("brings the placeholder back to the source when the pointer returns", () => {
    const { source, target } = twoGrids();
    pickUp(source, "a", 50, 10);
    fireDrag("dragOver", target.gridEl(), { x: 650, y: 130 });
    flushFrames(AFTER_FRAME_MS);
    fireDrag("dragOver", source.gridEl(), { x: 650, y: 130 });
    flushFrames(AFTER_FRAME_MS);
    expect(placeholder(source)).not.toBeNull();
    expect(placeholder(target)).toBeNull();
  });

  it("scales the dropped size to the target grid keeping its pixel size", () => {
    const wide = renderGrid({ a: layoutItem("a", 0, 0, 4, 2) }, { width: 600 }); // columns of 50 px
    const target = renderGrid({ t: layoutItem("t", 0, 0, 2, 2) }, { childKeys: ["t"] });
    pickUp(wide, "a", 50, 10);
    fireDrag("dragOver", target.gridEl(), { x: 650, y: 130 });
    flushFrames(AFTER_FRAME_MS);
    expect(placeholder(target)!.width).toBe(`${2 * COL_PX}px`); // 4 x 50 px = 2 x 100 px
  });
});

describe("a pending frame", () => {
  it("is cancelled when the grid goes away", () => {
    const g = renderGrid(L, { onDropDragOver: () => ({ size: { w: 3, h: 2 } }) });
    const cancel = jest.spyOn(window, "cancelAnimationFrame");
    registerRestorer(() => cancel.mockRestore());
    fireDrag("dragOver", g.gridEl(), { x: 650, y: 130 }); // schedules the commit of the placeholder, not yet run
    expect(placeholder(g)).toBeNull();
    g.unmount();
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(() => flushFrames(AFTER_FRAME_MS)).not.toThrow();
  });
});
