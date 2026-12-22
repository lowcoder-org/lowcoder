import { act, fireEvent } from "@testing-library/react";
import { registerRestorer } from "test/teardown.test.helpers";
import {
  COL_PX,
  extraFor,
  GridHandle,
  layoutItem,
  renderGrid,
  ROW_PX,
  stubObservedSizes,
} from "test/layout/gridHarness.test.helpers";
import { stubElementSizes } from "test/browser.test.helpers";
import { draggingUtils } from "./draggingUtils";
import { PrimaryColor, ModulePrimaryColor } from "constants/style";
import type { Layout, LayoutItem } from "./utils";
import type { ResizeHandleAxis } from "./gridLayoutPropTypes";

const DEBOUNCE_MS = 200;

beforeEach(() => {
  jest.useFakeTimers();
  registerRestorer(() => jest.useRealTimers());
});

function one(extra: Partial<LayoutItem> = {}, x = 4, y = 4): Layout {
  return { a: layoutItem("a", x, y, 2, 2, extra) };
}
function box(g: GridHandle, key = "a") {
  const el = g.container.querySelector(`[id="${key}"]`) as HTMLElement;
  return { transform: el.style.transform, width: el.style.width, height: el.style.height };
}
function handleOf(g: GridHandle, key = "a") {
  return g.container.querySelector(`[id="${key}"] .react-resizable-handle`) as HTMLElement;
}

/** Presses the handle, moves the pointer by (dx, dy) in one step and releases it. */
function resize(g: GridHandle, dx: number, dy: number, release = true) {
  const handle = handleOf(g);
  fireEvent.mouseDown(handle, { clientX: 500, clientY: 500, button: 0 });
  fireEvent.mouseMove(document, { clientX: 500 + dx, clientY: 500 + dy });
  if (release) {
    fireEvent.mouseUp(document, { clientX: 500 + dx, clientY: 500 + dy });
  }
}
function lastLayout(mock: jest.Mock): Layout {
  return mock.mock.calls[mock.mock.calls.length - 1][0];
}

describe("resizing an item with its handles", () => {
  beforeEach(() => {
    stubElementSizes();
  });

  it.each<[ResizeHandleAxis, number, number, Partial<LayoutItem>]>([
    ["e", 200, 0, { x: 4, y: 4, w: 4, h: 2 }],
    ["e", -100, 0, { x: 4, y: 4, w: 1, h: 2 }],
    ["s", 0, 40, { x: 4, y: 4, w: 2, h: 4 }],
    ["s", 0, -20, { x: 4, y: 4, w: 2, h: 1 }],
    ["se", 100, 20, { x: 4, y: 4, w: 3, h: 3 }],
    ["w", -100, 0, { x: 3, y: 4, w: 3, h: 2 }],
    ["n", 0, -40, { x: 4, y: 2, w: 2, h: 4 }],
    ["nw", -100, -20, { x: 3, y: 3, w: 3, h: 3 }],
    ["ne", 100, -20, { x: 4, y: 3, w: 3, h: 3 }],
    ["sw", -100, 20, { x: 3, y: 4, w: 3, h: 3 }],
  ])("the %s handle dragged by (%i, %i) gives the grid box %o", (axis, dx, dy, expected) => {
    const g = renderGrid(one({ resizeHandles: [axis] }));
    resize(g, dx, dy);
    expect(g.onResizeStart).toHaveBeenCalledTimes(1);
    expect(g.onResize).toHaveBeenCalled();
    expect(g.onResizeStop).toHaveBeenCalledTimes(1);
    expect(lastLayout(g.onLayoutChange).a).toMatchObject(expected);
    expect(box(g)).toMatchObject({
      transform: `translate(${(expected.x as number) * COL_PX}px,${(expected.y as number) * ROW_PX}px)`,
      width: `${(expected.w as number) * COL_PX}px`,
      height: `${(expected.h as number) * ROW_PX}px`,
    });
  });

  it("reports the old and the new item to the resize callbacks", () => {
    const g = renderGrid(one({ resizeHandles: ["e"] }));
    resize(g, 200, 0);
    const [startLayout, startOld, startNew] = g.onResizeStart.mock.calls[0];
    expect(startOld).toMatchObject({ w: 2 });
    expect(startNew).toMatchObject({ w: 2 });
    expect(Object.keys(startLayout)).toEqual(["a"]);
    const [, oldItem, newItem] = g.onResize.mock.calls[g.onResize.mock.calls.length - 1];
    expect(oldItem).toMatchObject({ w: 2 });
    expect(newItem).toMatchObject({ w: 4 });
    const [, stopOld, stopNew] = g.onResizeStop.mock.calls[0];
    expect(stopOld).toMatchObject({ w: 2 });
    expect(stopNew).toMatchObject({ w: 4 });
  });

  it("follows the pointer in pixels while the button is down, then snaps to the grid on release", () => {
    const g = renderGrid(one({ resizeHandles: ["e"] }));
    resize(g, 130, 0, false);
    expect(box(g).width).toBe(`${2 * COL_PX + 130}px`);
    fireEvent.mouseUp(document, { clientX: 630, clientY: 500 });
    expect(box(g).width).toBe(`${3 * COL_PX}px`);
  });

  it("marks the grid as busy while a resize is running and clears it afterwards", () => {
    const g = renderGrid(one({ resizeHandles: ["e"] }));
    resize(g, 100, 0, false);
    expect(draggingUtils.isDragging()).toBe(true);
    fireEvent.mouseUp(document, { clientX: 600, clientY: 500 });
    expect(draggingUtils.isDragging()).toBe(false);
  });

  it("does not shrink below the minimum size of the item", () => {
    const g = renderGrid(one({ resizeHandles: ["se"], minW: 2, minH: 2 }));
    resize(g, -500, -500);
    expect(g.onResizeStop).toHaveBeenCalledTimes(1);
    expect(lastLayout(g.onResizeStop).a).toMatchObject({ w: 2, h: 2 });
    expect(box(g)).toMatchObject({ width: `${2 * COL_PX}px`, height: `${2 * ROW_PX}px` });
  });

  it("does not grow beyond the maximum size of the item", () => {
    const g = renderGrid(one({ resizeHandles: ["se"], maxW: 3, maxH: 3 }));
    resize(g, 900, 900);
    expect(lastLayout(g.onResizeStop).a).toMatchObject({ w: 3, h: 3 });
  });

  it("does not grow beyond the right edge of the grid", () => {
    const g = renderGrid(one({ resizeHandles: ["e"] }, 10, 0));
    resize(g, 900, 0);
    expect(lastLayout(g.onResizeStop).a).toMatchObject({ x: 10, w: 2 });
  });

  it("does not grow to the left beyond the left edge of the grid", () => {
    const g = renderGrid(one({ resizeHandles: ["w"] }, 1, 0));
    resize(g, -900, 0);
    expect(lastLayout(g.onResizeStop).a).toMatchObject({ x: 0, w: 3 });
  });

  it("does not grow upwards beyond the top of the grid", () => {
    const g = renderGrid(one({ resizeHandles: ["n"] }, 4, 1));
    resize(g, 0, -900);
    expect(lastLayout(g.onResizeStop).a).toMatchObject({ y: 0, h: 3 });
  });

  it("pushes the items below out of the way while growing", () => {
    const two: Layout = {
      a: layoutItem("a", 0, 0, 2, 2, { resizeHandles: ["s"] }),
      b: layoutItem("b", 0, 2, 2, 2),
    };
    const g = renderGrid(two);
    resize(g, 0, 40);
    expect(lastLayout(g.onLayoutChange)).toMatchObject({ a: { h: 4 }, b: { y: 4 } });
  });

  it("does not react to the handle of an item that is not resizable", () => {
    const g = renderGrid(one({ resizeHandles: ["e"], isResizable: false }));
    resize(g, 200, 0);
    expect(g.onResizeStart).not.toHaveBeenCalled();
    expect(g.onResizeStop).not.toHaveBeenCalled();
    expect(box(g).width).toBe(`${2 * COL_PX}px`);
    expect(g.container.querySelector(".react-resizable-hide")).not.toBeNull();
  });

  it("does not react when the whole grid is not resizable", () => {
    const g = renderGrid(one({ resizeHandles: ["e"] }), { isResizable: false });
    resize(g, 200, 0);
    expect(g.onResizeStart).not.toHaveBeenCalled();
  });

  it("ignores a pointer move without a size change", () => {
    const g = renderGrid(one({ resizeHandles: ["e"] }));
    resize(g, 0, 0, false);
    expect(g.onResize).not.toHaveBeenCalled();
    fireEvent.mouseUp(document, { clientX: 500, clientY: 500 });
  });
});

describe("items that take the height of their content", () => {
  const AUTO: Layout = {
    a: layoutItem("a", 0, 0, 2, 2),
    b: layoutItem("b", 0, 2, 2, 2),
  };
  const autoExtra = (l: Layout, overrides: Parameters<typeof extraFor>[1] = {}) =>
    extraFor(l, { a: { autoHeight: true }, ...overrides });

  function setup(extra?: Parameters<typeof extraFor>[1], layout: Layout = AUTO) {
    const sizes = stubObservedSizes();
    const g = renderGrid(layout, { extraLayout: autoExtra(layout, extra) });
    const content = (key: string) => g.childEl(key)!.parentElement as HTMLElement;
    return { sizes, g, content };
  }
  function measure(sizes: ReturnType<typeof stubObservedSizes>, el: Element, width: number, height: number) {
    sizes.report(el, width, height);
    act(() => {
      jest.advanceTimersByTime(DEBOUNCE_MS);
    });
  }

  it("watches the wrapper of an auto height component, and only that", () => {
    const { sizes, content, g } = setup();
    expect(sizes.observed()).toContain(content("a"));
    expect(sizes.observed()).not.toContain(content("b"));
  });

  it("takes as many rows as the content needs, plus its padding, and pushes the items below", () => {
    const { sizes, content, g } = setup();
    // 50 px of content + 2 x 4 px padding = 58 px: three rows of 20 px
    measure(sizes, content("a"), 200, 50);
    expect(box(g, "b").transform).toBe(`translate(0px,${3 * ROW_PX}px)`);
  });

  it("pulls the items below up when the content gets smaller", () => {
    const { sizes, content, g } = setup();
    measure(sizes, content("a"), 200, 50);
    measure(sizes, content("a"), 200, 10); // 18 px: one row
    expect(box(g, "b").transform).toBe(`translate(0px,${ROW_PX}px)`);
  });

  it("changes nothing when the content needs exactly the rows it already has", () => {
    const { sizes, content, g } = setup();
    measure(sizes, content("a"), 200, 30); // 38 px: two rows
    expect(box(g, "b").transform).toBe(`translate(0px,${2 * ROW_PX}px)`);
  });

  it("rounds a partial row up", () => {
    const { sizes, content, g } = setup();
    measure(sizes, content("a"), 200, 33); // 41 px: three rows
    expect(box(g, "b").transform).toBe(`translate(0px,${3 * ROW_PX}px)`);
  });

  it("does not add padding for a module", () => {
    const { sizes, content, g } = setup({ a: { autoHeight: true, compType: "module" as any } });
    measure(sizes, content("a"), 200, 40); // exactly two rows without padding
    expect(box(g, "b").transform).toBe(`translate(0px,${2 * ROW_PX}px)`);
    measure(sizes, content("a"), 200, 41); // three rows
    expect(box(g, "b").transform).toBe(`translate(0px,${3 * ROW_PX}px)`);
  });

  it("needs only the height of a report: a zero width does not matter", () => {
    const { sizes, content, g } = setup();
    measure(sizes, content("a"), 0, 50);
    expect(box(g, "b").transform).toBe(`translate(0px,${3 * ROW_PX}px)`);
  });

  it("lays out an auto height item with automatic height, except charts and hidden items", () => {
    const { g } = setup();
    expect((g.container.querySelector('[id="a"]') as HTMLElement).style.height).toBe("auto");
    expect((g.container.querySelector('[id="b"]') as HTMLElement).style.height).toBe(`${2 * ROW_PX}px`);
    g.unmount();
    const chart = setup({ a: { autoHeight: true, name: "lineChart1" } });
    expect((chart.g.container.querySelector('[id="a"]') as HTMLElement).style.height).toBe(`${2 * ROW_PX}px`);
    chart.g.unmount();
    const hidden = setup({ a: { autoHeight: true, hidden: true, isSelected: true } });
    expect((hidden.g.container.querySelector('[id="a"]') as HTMLElement).style.height).toBe(`${2 * ROW_PX}px`);
  });

  it("sizes the grid lines from the height of the canvas", () => {
    const sizes = stubObservedSizes();
    const g = renderGrid(AUTO, { showGridLines: true });
    const lines = () => (g.gridEl().firstElementChild as HTMLElement).firstElementChild as HTMLElement;
    expect(lines().style.height).toBe("1px");
    // react-resize-detector hands a target ref to the observer from a zero-delay timer, after the first render
    act(() => {
      jest.advanceTimersByTime(1);
    });
    expect(sizes.observed()).toContain(g.gridEl());
    measure(sizes, g.gridEl(), 1200, 205); // ten rows fit into 205 px
    g.update({ showGridLines: true, bgColor: "#101010" }); // new render reads the measured height
    expect(lines().style.height).toBe(`${10 * ROW_PX + 1}px`);
  });
});
