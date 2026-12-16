import { createEvent, fireEvent, screen } from "@testing-library/react";
import React, { useContext } from "react";
import { stubElementSizes } from "test/browser.test.helpers";
import { registerRestorer, restoreLocalStorageItem } from "test/teardown.test.helpers";
import { CompContext } from "@lowcoder-ee/comps/utils/compContext";
import { CompTypeContext } from "@lowcoder-ee/comps/utils/compTypeContext";
import {
  COL_PX,
  extraFor,
  extraOf,
  GRID_WIDTH,
  GridHandle,
  layoutItem,
  renderGrid,
  ROW_PX,
} from "test/layout/gridHarness.test.helpers";
import { draggingUtils } from "./draggingUtils";
import type { Layout } from "./utils";

const TWO_ITEMS: Layout = {
  a: layoutItem("a", 0, 0, 2, 2),
  b: layoutItem("b", 4, 0, 3, 3),
};

beforeEach(() => {
  stubElementSizes();
});

function transformOf(el: HTMLElement): string {
  return (el.querySelector("[id]") as HTMLElement).style.transform;
}
function boxOf(g: GridHandle, key: string) {
  const el = g.container.querySelector(`#${key}`) as HTMLElement;
  return { transform: el.style.transform, width: el.style.width, height: el.style.height };
}

describe("ReactGridLayout rendering", () => {
  it("places every item at its grid position, in pixels", () => {
    const g = renderGrid(TWO_ITEMS);
    expect(boxOf(g, "a")).toEqual({ transform: "translate(0px,0px)", width: `${2 * COL_PX}px`, height: `${2 * ROW_PX}px` });
    expect(boxOf(g, "b")).toEqual({
      transform: `translate(${4 * COL_PX}px,0px)`,
      width: `${3 * COL_PX}px`,
      height: `${3 * ROW_PX}px`,
    });
  });

  it("is as high as its lowest item", () => {
    const g = renderGrid(TWO_ITEMS);
    const content = g.gridEl().firstElementChild as HTMLElement;
    expect(content.style.height).toBe(`${3 * ROW_PX}px`);
  });

  it("adds margin between rows and the padding on both sides to the height", () => {
    const g = renderGrid(TWO_ITEMS, { margin: [0, 4], containerPadding: [0, 6] });
    const content = g.gridEl().firstElementChild as HTMLElement;
    expect(content.style.height).toBe(`${3 * ROW_PX + 2 * 4 + 12}px`);
  });

  it("uses emptyRows for an empty layout, and for a fixed-row canvas", () => {
    const empty = renderGrid({}, { emptyRows: 5 });
    expect((empty.gridEl().firstElementChild as HTMLElement).style.height).toBe(`${5 * ROW_PX}px`);
    empty.unmount();
    const fixed = renderGrid(TWO_ITEMS, { emptyRows: 8, fixedRowCount: true, isCanvas: true });
    expect((fixed.gridEl().firstElementChild as HTMLElement).style.height).toBe(`${8 * ROW_PX}px`);
    fixed.unmount();
    const notFixed = renderGrid(TWO_ITEMS, { emptyRows: 8 });
    expect((notFixed.gridEl().firstElementChild as HTMLElement).style.height).toBe(`${3 * ROW_PX}px`);
  });

  it("renders no item before the container has a width", () => {
    const g = renderGrid(TWO_ITEMS, { width: 0 });
    expect(g.childEl("a")).toBeNull();
    expect(g.childEl("b")).toBeNull();
  });

  it("shows the hint placeholder only while the layout is empty", () => {
    const hint = <span data-testid="hint">drop here</span>;
    const empty = renderGrid({}, { hintPlaceholder: hint });
    expect(screen.getByTestId("hint")).toBeTruthy();
    empty.unmount();
    renderGrid(TWO_ITEMS, { hintPlaceholder: hint });
    expect(screen.queryByTestId("hint")).toBeNull();
  });

  it("skips layout items that have no child element", () => {
    const g = renderGrid(TWO_ITEMS, { childKeys: ["a"] });
    expect(g.childEl("a")).not.toBeNull();
    expect(g.childEl("b")).toBeNull();
    expect(g.itemEl("b")).toBeNull();
  });

  it("sizes a hidden, unselected item to zero height and keeps a selected hidden one", () => {
    const hiddenLayout: Layout = { a: layoutItem("a", 0, 0, 2, 2), b: layoutItem("b", 0, 2, 2, 2) };
    const g = renderGrid(hiddenLayout, { extraLayout: extraFor(hiddenLayout, { a: { hidden: true } }) });
    expect(boxOf(g, "a").height).toBe("0px");
    expect(boxOf(g, "b").height).toBe(`${2 * ROW_PX}px`);
    g.update({ extraLayout: extraFor(hiddenLayout, { a: { hidden: true, isSelected: true } }) });
    expect(boxOf(g, "a").height).toBe(`${2 * ROW_PX}px`);
  });

  it("hides an item that is only holding its position (layout hide)", () => {
    const l: Layout = { a: layoutItem("a", 0, 0, 2, 2, { hide: true }) };
    const g = renderGrid(l);
    const el = g.container.querySelector("#a") as HTMLElement;
    expect(el.style.opacity).toBe("0");
    expect(el.style.pointerEvents).toBe("none");
  });

  it("renders a placeholder box instead of the child for a placeholder item", () => {
    const l: Layout = { a: layoutItem("a", 0, 0, 2, 2, { placeholder: true }) };
    const g = renderGrid(l);
    expect(g.childEl("a")).toBeNull();
    expect(g.container.querySelector(".react-grid-placeholder")).not.toBeNull();
  });

  it("draws the grid lines when asked, as wide as the container plus one", () => {
    const g = renderGrid(TWO_ITEMS, { showGridLines: true, bgColor: "#000000" });
    const content = g.gridEl().firstElementChild as HTMLElement;
    const lines = content.firstElementChild as HTMLElement;
    expect(lines.style.width).toBe(`${GRID_WIDTH + 1}px`);
    expect(lines.style.position).toBe("absolute");
    const without = renderGrid(TWO_ITEMS);
    const first = (without.gridEl().firstElementChild as HTMLElement).firstElementChild as HTMLElement;
    expect(first.classList.contains("react-grid-item") || first.hasAttribute("data-comp-name")).toBe(true);
  });

  it("stacks items by pos: a lower pos gets the higher z-index", () => {
    const l: Layout = { a: layoutItem("a", 0, 0, 2, 2, { pos: 0 }), b: layoutItem("b", 4, 0, 2, 2, { pos: 2 }) };
    const g = renderGrid(l);
    const zOf = (key: string) => Number(getComputedStyle(g.container.querySelector(`#${key}`) as HTMLElement).zIndex);
    // maxPos 2: a -> 3, b -> 1, each times 10
    expect(zOf("a")).toBe(30);
    expect(zOf("b")).toBe(10);
  });

  it("gives items without a pos the lowest layer", () => {
    const g = renderGrid(TWO_ITEMS);
    const el = g.container.querySelector("#a") as HTMLElement;
    expect(Number(getComputedStyle(el).zIndex)).toBe(10);
  });

  it("moves an item when the layout prop changes and reports the new layout", () => {
    const g = renderGrid(TWO_ITEMS);
    g.onLayoutChange.mockClear();
    g.update({ layout: { ...TWO_ITEMS, a: layoutItem("a", 8, 1, 2, 2) } });
    expect(boxOf(g, "a").transform).toBe(`translate(${8 * COL_PX}px,${ROW_PX}px)`);
    expect(g.onLayoutChange).toHaveBeenLastCalledWith(expect.objectContaining({ a: expect.objectContaining({ x: 8, y: 1 }) }));
  });

  it("drops the layout entry of a child that disappears", () => {
    const g = renderGrid(TWO_ITEMS);
    g.onLayoutChange.mockClear();
    g.update({ childKeys: ["a"] });
    expect(g.childEl("b")).toBeNull();
    const last = g.onLayoutChange.mock.calls[g.onLayoutChange.mock.calls.length - 1][0] as Layout;
    expect(Object.keys(last)).toEqual(["a"]);
  });

  it("does not call onLayoutChange again for an unchanged layout", () => {
    const g = renderGrid(TWO_ITEMS);
    g.onLayoutChange.mockClear();
    g.update({ layout: { ...TWO_ITEMS }, bgColor: "#eeeeee" });
    expect(g.onLayoutChange).not.toHaveBeenCalled();
  });

  it("is at least as high as its container, unless autoHeight asks for another minimum", () => {
    const g = renderGrid(TWO_ITEMS);
    expect((g.gridEl().firstElementChild as HTMLElement).style.minHeight).toBe("100%");
    g.update({ autoHeight: true, minHeight: "300px" });
    expect((g.gridEl().firstElementChild as HTMLElement).style.minHeight).toBe("300px");
    g.update({ autoHeight: true });
    expect((g.gridEl().firstElementChild as HTMLElement).style.minHeight).toBe("100%");
  });
});

describe("item selection wrapper", () => {
  it("shows the name tag on hover, and hides it again on mouse out", () => {
    const g = renderGrid(TWO_ITEMS);
    expect(g.container.querySelectorAll("#a span").length).toBe(0);
    const selectable = g.container.querySelector("#a > div") as HTMLElement;
    fireEvent.mouseOver(selectable);
    expect(g.container.querySelectorAll("#a span").length).toBe(1);
    expect(g.container.querySelector("#a span")!.textContent).toBe("a");
    fireEvent.mouseOut(selectable);
    expect(g.container.querySelectorAll("#a span").length).toBe(0);
  });

  it("keeps the name tag while the pointer moves onto it", () => {
    const g = renderGrid(TWO_ITEMS);
    const selectable = g.container.querySelector("#a > div") as HTMLElement;
    fireEvent.mouseOver(selectable);
    const tag = g.container.querySelector("#a span")!.parentElement as HTMLElement;
    fireEvent.mouseOut(selectable, { relatedTarget: tag });
    expect(g.container.querySelectorAll("#a span").length).toBe(1);
    // moving over the tag from its own child must not re-trigger hover either
    fireEvent.mouseOver(selectable, { relatedTarget: g.container.querySelector("#a span") });
    expect(g.container.querySelectorAll("#a span").length).toBe(1);
  });

  it("shows no name tag on hover while something is being dragged", () => {
    const g = renderGrid(TWO_ITEMS);
    draggingUtils.setData("any", 1);
    fireEvent.mouseOver(g.container.querySelector("#b > div") as HTMLElement);
    expect(g.container.querySelectorAll("#b span").length).toBe(0);
  });

  it("keeps the name tag when the pointer moves out of it into one of its own children", () => {
    const g = renderGrid(TWO_ITEMS);
    const selectable = g.container.querySelector("#a > div") as HTMLElement;
    fireEvent.mouseOver(selectable);
    const label = g.container.querySelector("#a span") as HTMLElement;
    fireEvent.mouseOut(selectable, { relatedTarget: label });
    expect(g.container.querySelectorAll("#a span").length).toBe(1);
  });

  it("always shows the name of a selected item and of a hidden one", () => {
    const g = renderGrid(TWO_ITEMS, { extraLayout: extraFor(TWO_ITEMS, { a: { isSelected: true }, b: { hidden: true } }) });
    expect(g.container.querySelector("#a span")!.textContent).toBe("a");
    expect(g.container.querySelector("#b span")!.textContent).toBe("b");
  });

  it("shows no name when the grid is not draggable (nameConfig.show needs isDraggable)", () => {
    const g = renderGrid(TWO_ITEMS, { isDraggable: false, extraLayout: extraFor(TWO_ITEMS, { a: { isSelected: true } }) });
    expect(g.container.querySelectorAll("#a span").length).toBe(0);
  });

  it("calls clickItem with the comp name when an item is clicked", () => {
    const clickItem = jest.fn();
    const g = renderGrid(TWO_ITEMS, { clickItem });
    fireEvent.click(g.container.querySelector("#b > div") as HTMLElement);
    expect(clickItem).toHaveBeenCalledTimes(1);
    expect(clickItem.mock.calls[0][1]).toBe("b");
  });

  it("does nothing on click and hover for a grid that is not selectable", () => {
    const clickItem = jest.fn();
    const g = renderGrid(TWO_ITEMS, { clickItem, isSelectable: false });
    fireEvent.click(g.container.querySelector("#b > div") as HTMLElement);
    fireEvent.mouseOver(g.container.querySelector("#b > div") as HTMLElement);
    expect(clickItem).not.toHaveBeenCalled();
    expect(g.container.querySelectorAll("#b span").length).toBe(0);
  });

  it("does not call clickItem for an item without a name", () => {
    const clickItem = jest.fn();
    const g = renderGrid(TWO_ITEMS, {
      clickItem,
      extraLayout: { a: extraOf("a", { name: "" }), b: extraOf("b") },
    });
    fireEvent.click(g.container.querySelector("#a > div") as HTMLElement);
    expect(clickItem).not.toHaveBeenCalled();
  });
});

/** Listens for mouse down on `target` until the end of the test. */
function listen(target: Document | HTMLElement, handler: (e: Event) => void) {
  target.addEventListener("mousedown", handler);
  registerRestorer(() => target.removeEventListener("mousedown", handler));
}

describe("mouse down on an item", () => {
  it("is stopped at the item and re-announced on the document (to close open popups)", () => {
    const g = renderGrid(TWO_ITEMS);
    const onDoc = jest.fn();
    const onOuter = jest.fn();
    listen(document, onDoc);
    listen(document.body, onOuter);
    fireEvent.mouseDown(g.itemEl("a"));
    expect(onDoc).toHaveBeenCalledTimes(1); // the synthetic one, the real one was stopped
    expect(onOuter).toHaveBeenCalledTimes(0);
  });

  it("looks the parent container up by name and lets a kanban parent keep the event", () => {
    const g = renderGrid(TWO_ITEMS);
    g.findUIParentContainer.mockReturnValue({ toJsonValue: () => ({ compType: "lowcoder-comp-kanban" }) });
    const onDoc = jest.fn();
    listen(document, onDoc);
    const original = createEvent.mouseDown(g.itemEl("a"));
    fireEvent(g.itemEl("a"), original);
    expect(g.findUIParentContainer).toHaveBeenCalledWith("a");
    // not stopped, not replaced: the original event reaches the document
    expect(onDoc).toHaveBeenCalledTimes(1);
    expect(onDoc.mock.calls[0][0]).toBe(original);
  });

  it("lets items of a kanban or excalidraw comp keep the event", () => {
    for (const compType of ["lowcoder-comp-kanban", "lowcoder-comp-excalidraw"]) {
      const l: Layout = { a: layoutItem("a", 0, 0, 2, 2) };
      const g = renderGrid(l, { extraLayout: { a: extraOf("a", { compType: compType as any }) } });
      const onOuter = jest.fn();
      listen(document.body, onOuter);
      fireEvent.mouseDown(g.itemEl("a"));
      expect(onOuter).toHaveBeenCalledTimes(1);
      g.unmount();
    }
  });
});

type Seen = { id: string; compType: unknown; comp: unknown; own: unknown };
// `tick` only changes the element, so that a new one is not skipped by the item's props comparison
function Probe({ id, seen }: { id: string; seen: Seen[]; tick?: number }) {
  const ctx = useContext(CompContext);
  const own = useContext(CompTypeContext);
  seen.push({ id, compType: ctx.compType, comp: ctx.comp, own });
  return <span data-testid={`probe-${id}`}>{id}</span>;
}

describe("component context of an item", () => {
  const widget = (theme: string) => ({
    children: {
      appliedThemeId: { getView: () => theme },
      preventStyleOverwriting: { getView: () => true },
      showDataLoadingIndicators: { getView: () => false },
      version: { getView: () => "1.2" },
    },
  });
  const extraWith = (theme: string, compType = "text") => ({
    a: extraOf("a", { compType: compType as any, comp: { children: { comp: widget(theme) } } }),
  });
  const L: Layout = { a: layoutItem("a", 0, 0, 2, 2) };

  it("hands the widget's theme fields and the comp type to the item's children", () => {
    const seen: Seen[] = [];
    renderGrid(L, { extraLayout: extraWith("theme1"), children: [<Probe key="a" id="a" seen={seen} />] });
    const last = seen[seen.length - 1];
    expect(last.compType).toBe("text");
    expect(last.own).toBe("text");
    expect(last.comp).toEqual({
      comp: { appliedThemeId: "theme1", preventStyleOverwriting: true, showDataLoadingIndicators: false, version: "1.2" },
    });
  });

  it("gives an item without a widget comp an empty comp type and no comp info", () => {
    const seen: Seen[] = [];
    renderGrid(L, { extraLayout: {}, children: [<Probe key="a" id="a" seen={seen} />] });
    const last = seen[seen.length - 1];
    expect(last.compType).toBe("");
    expect(last.comp).toBeUndefined();
  });

  it("gives a widget without children no comp fields", () => {
    const seen: Seen[] = [];
    renderGrid(L, {
      extraLayout: { a: extraOf("a", { comp: { children: { comp: {} } } }) },
      children: [<Probe key="a" id="a" seen={seen} />],
    });
    expect(seen[seen.length - 1].comp).toEqual({ comp: undefined });
  });

  it("reuses the same context value across renders while the widget is unchanged", () => {
    const seen: Seen[] = [];
    const extra = extraWith("theme1");
    const g = renderGrid(L, { extraLayout: extra, children: [<Probe key="a" id="a" seen={seen} />] });
    const first = seen[seen.length - 1].comp;
    const renders = seen.length;
    g.update({ extraLayout: extra, bgColor: "#abcdef", children: [<Probe key="a" id="a" seen={seen} tick={1} />] });
    expect(seen.length).toBeGreaterThan(renders); // the child rendered again ...
    expect(seen[seen.length - 1].comp).toBe(first); // ... and was given the very same value
  });

  it("builds a new value when the widget instance changes", () => {
    const seen: Seen[] = [];
    const g = renderGrid(L, { extraLayout: extraWith("theme1"), children: [<Probe key="a" id="a" seen={seen} />] });
    g.update({ extraLayout: extraWith("theme2"), children: [<Probe key="a" id="a" seen={seen} />] });
    expect((seen[seen.length - 1].comp as any).comp.appliedThemeId).toBe("theme2");
  });

  it("builds a new value when the comp type changes", () => {
    const seen: Seen[] = [];
    const extra = extraWith("theme1");
    const g = renderGrid(L, { extraLayout: extra, children: [<Probe key="a" id="a" seen={seen} />] });
    const widgetComp = extra.a.comp;
    const before = seen[seen.length - 1].comp;
    g.update({
      extraLayout: { a: extraOf("a", { compType: "button" as any, comp: widgetComp }) },
      children: [<Probe key="a" id="a" seen={seen} />],
    });
    expect(seen[seen.length - 1].compType).toBe("button");
    expect(seen[seen.length - 1].comp).not.toBe(before); // a fresh value, not the cached one
    expect(seen[seen.length - 1].comp).toEqual(before);
  });

  it("forgets the value of an item that left the layout", () => {
    const seen: Seen[] = [];
    const extra = extraWith("theme1");
    const two: Layout = { a: layoutItem("a", 0, 0, 2, 2), z: layoutItem("z", 4, 0, 2, 2) };
    const kids = () => [<Probe key="a" id="a" seen={seen} />, <Probe key="z" id="z" seen={seen} />];
    const g = renderGrid(two, { extraLayout: { ...extra, z: extraOf("z") }, children: kids() });
    const before = seen.filter((s) => s.id === "a").pop()!.comp;
    g.update({ layout: { z: two.z }, extraLayout: { z: extraOf("z") }, children: [kids()[1]] });
    g.update({ layout: two, extraLayout: { ...extra, z: extraOf("z") }, children: kids() });
    const after = seen.filter((s) => s.id === "a").pop()!.comp;
    expect(after).toEqual(before); // same content, rebuilt
    expect(after).not.toBe(before);
  });
});

describe("keyboard", () => {
  const SEL = (keys: string[]) => (l: Layout) =>
    extraFor(l, Object.fromEntries(keys.map((k) => [k, { isSelected: true }])));
  const L: Layout = { a: layoutItem("a", 2, 2, 2, 2), b: layoutItem("b", 6, 2, 2, 2) };

  function lastLayout(g: GridHandle): Layout {
    const calls = g.onLayoutChange.mock.calls;
    return calls[calls.length - 1][0];
  }

  it.each([
    ["ArrowLeft", { x: 1, y: 2 }],
    ["ArrowRight", { x: 3, y: 2 }],
    ["ArrowUp", { x: 2, y: 1 }],
    ["ArrowDown", { x: 2, y: 3 }],
  ])("%s moves the selected item one cell", (key, expected) => {
    const g = renderGrid(L, { extraLayout: SEL(["a"])(L) });
    g.onLayoutChange.mockClear();
    fireEvent.keyDown(g.gridEl(), { key });
    expect(lastLayout(g).a).toMatchObject(expected);
    expect(lastLayout(g).b).toMatchObject({ x: 6, y: 2 });
    expect(boxOf(g, "a").transform).toBe(`translate(${expected.x * COL_PX}px,${expected.y * ROW_PX}px)`);
  });

  it("moves every selected item together", () => {
    const g = renderGrid(L, { extraLayout: SEL(["a", "b"])(L) });
    g.onLayoutChange.mockClear();
    fireEvent.keyDown(g.gridEl(), { key: "ArrowRight" });
    expect(lastLayout(g).a.x).toBe(3);
    expect(lastLayout(g).b.x).toBe(7);
  });

  it("does not prevent the browser default when nothing is selected, and changes nothing", () => {
    const g = renderGrid(L);
    g.onLayoutChange.mockClear();
    const notCancelled = fireEvent.keyDown(g.gridEl(), { key: "ArrowRight" });
    expect(notCancelled).toBe(true);
    expect(g.onLayoutChange).not.toHaveBeenCalled();
  });

  it("prevents the browser default (page scroll) when it moves something", () => {
    const g = renderGrid(L, { extraLayout: SEL(["a"])(L) });
    expect(fireEvent.keyDown(g.gridEl(), { key: "ArrowRight" })).toBe(false);
  });

  it("ignores keys that are not arrows", () => {
    const g = renderGrid(L, { extraLayout: SEL(["a"])(L) });
    g.onLayoutChange.mockClear();
    fireEvent.keyDown(g.gridEl(), { key: "a" });
    fireEvent.keyDown(g.gridEl(), { key: "Delete" });
    expect(g.onLayoutChange).not.toHaveBeenCalled();
  });

  it("ignores arrows typed into an input", () => {
    const g = renderGrid(L, {
      extraLayout: SEL(["a"])(L),
      children: [<input key="a" data-testid="typing" />, <div key="b" />],
    });
    g.onLayoutChange.mockClear();
    fireEvent.keyDown(screen.getByTestId("typing"), { key: "ArrowRight" });
    expect(g.onLayoutChange).not.toHaveBeenCalled();
  });

  it("ignores arrows when disableDirectionKey is set", () => {
    const g = renderGrid(L, { extraLayout: SEL(["a"])(L), disableDirectionKey: true });
    g.onLayoutChange.mockClear();
    fireEvent.keyDown(g.gridEl(), { key: "ArrowRight" });
    expect(g.onLayoutChange).not.toHaveBeenCalled();
  });

  it("does not move when the grid is not draggable, nor when the item itself is not", () => {
    const frozen = renderGrid(L, { extraLayout: SEL(["a"])(L), isDraggable: false });
    frozen.onLayoutChange.mockClear();
    fireEvent.keyDown(frozen.gridEl(), { key: "ArrowRight" });
    expect(frozen.onLayoutChange).not.toHaveBeenCalled();
    frozen.unmount();

    const pinned: Layout = { a: layoutItem("a", 2, 2, 2, 2, { isDraggable: false }) };
    const g = renderGrid(pinned, { extraLayout: SEL(["a"])(pinned) });
    g.onLayoutChange.mockClear();
    fireEvent.keyDown(g.gridEl(), { key: "ArrowRight" });
    expect(g.onLayoutChange).not.toHaveBeenCalled();
  });

  it("stops at the grid edges for the whole selection", () => {
    const edge: Layout = { a: layoutItem("a", 0, 0, 2, 2), b: layoutItem("b", 5, 5, 2, 2) };
    const g = renderGrid(edge, { extraLayout: SEL(["a", "b"])(edge) });
    g.onLayoutChange.mockClear();
    fireEvent.keyDown(g.gridEl(), { key: "ArrowLeft" }); // a would leave to x = -1: nobody moves
    fireEvent.keyDown(g.gridEl(), { key: "ArrowUp" });
    expect(g.onLayoutChange).not.toHaveBeenCalled();
  });

  it("stops at the right edge", () => {
    const edge: Layout = { a: layoutItem("a", 10, 0, 2, 2) };
    const g = renderGrid(edge, { extraLayout: SEL(["a"])(edge) });
    g.onLayoutChange.mockClear();
    fireEvent.keyDown(g.gridEl(), { key: "ArrowRight" });
    expect(g.onLayoutChange).not.toHaveBeenCalled();
  });

  it("does not move onto a neighbour", () => {
    const near: Layout = { a: layoutItem("a", 0, 0, 2, 2), b: layoutItem("b", 2, 0, 2, 2) };
    const g = renderGrid(near, { extraLayout: SEL(["a"])(near) });
    g.onLayoutChange.mockClear();
    fireEvent.keyDown(g.gridEl(), { key: "ArrowRight" });
    expect(g.onLayoutChange).not.toHaveBeenCalled();
  });

  it("moves onto a neighbour when collision is disabled in the settings", () => {
    restoreLocalStorageItem("disableCollision");
    localStorage.setItem("disableCollision", "true");
    const near: Layout = { a: layoutItem("a", 0, 0, 2, 2), b: layoutItem("b", 2, 0, 2, 2) };
    const g = renderGrid(near, { extraLayout: SEL(["a"])(near) });
    g.onLayoutChange.mockClear();
    fireEvent.keyDown(g.gridEl(), { key: "ArrowRight" });
    expect(lastLayout(g).a.x).toBe(1);
  });

  it("moves several selected neighbours together although they touch", () => {
    const near: Layout = { a: layoutItem("a", 0, 0, 2, 2), b: layoutItem("b", 2, 0, 2, 2) };
    const g = renderGrid(near, { extraLayout: SEL(["a", "b"])(near) });
    g.onLayoutChange.mockClear();
    fireEvent.keyDown(g.gridEl(), { key: "ArrowRight" });
    expect(lastLayout(g).a.x).toBe(1);
    expect(lastLayout(g).b.x).toBe(3);
  });

  describe("with the modifier key (resize)", () => {
    it.each([
      ["ArrowRight", { w: 3, h: 2 }],
      ["ArrowLeft", { w: 1, h: 2 }],
      ["ArrowDown", { w: 2, h: 3 }],
      ["ArrowUp", { w: 2, h: 1 }],
    ])("%s resizes the single selected item", (key, expected) => {
      const g = renderGrid(L, { extraLayout: SEL(["a"])(L) });
      g.onLayoutChange.mockClear();
      fireEvent.keyDown(g.gridEl(), { key, ctrlKey: true });
      expect(lastLayout(g).a).toMatchObject({ x: 2, y: 2, ...expected });
    });

    it("needs exactly one selected item", () => {
      const both = renderGrid(L, { extraLayout: SEL(["a", "b"])(L) });
      both.onLayoutChange.mockClear();
      fireEvent.keyDown(both.gridEl(), { key: "ArrowRight", ctrlKey: true });
      expect(both.onLayoutChange).not.toHaveBeenCalled();
    });

    it("is off when the grid is not resizable, the item is not, or there is no handle for the axis", () => {
      const stuck = renderGrid(L, { extraLayout: SEL(["a"])(L), isResizable: false });
      stuck.onLayoutChange.mockClear();
      fireEvent.keyDown(stuck.gridEl(), { key: "ArrowRight", ctrlKey: true });
      expect(stuck.onLayoutChange).not.toHaveBeenCalled();
      stuck.unmount();

      const fixedItem: Layout = { a: layoutItem("a", 2, 2, 2, 2, { isResizable: false }) };
      const g = renderGrid(fixedItem, { extraLayout: SEL(["a"])(fixedItem) });
      g.onLayoutChange.mockClear();
      fireEvent.keyDown(g.gridEl(), { key: "ArrowRight", ctrlKey: true });
      expect(g.onLayoutChange).not.toHaveBeenCalled();
      g.unmount();

      // auto height items have only the east and west handles: no vertical resize
      const auto = renderGrid(L, { extraLayout: extraFor(L, { a: { isSelected: true, autoHeight: true } }) });
      auto.onLayoutChange.mockClear();
      fireEvent.keyDown(auto.gridEl(), { key: "ArrowDown", ctrlKey: true });
      expect(auto.onLayoutChange).not.toHaveBeenCalled();
      fireEvent.keyDown(auto.gridEl(), { key: "ArrowRight", ctrlKey: true });
      expect(lastLayout(auto).a.w).toBe(3);
    });

    it("refuses a resize that would leave the grid or reach zero size", () => {
      const tiny: Layout = { a: layoutItem("a", 10, 0, 2, 1) };
      const g = renderGrid(tiny, { extraLayout: SEL(["a"])(tiny) });
      g.onLayoutChange.mockClear();
      fireEvent.keyDown(g.gridEl(), { key: "ArrowRight", ctrlKey: true }); // x + w = 13 > 12
      fireEvent.keyDown(g.gridEl(), { key: "ArrowUp", ctrlKey: true }); // h = 0
      expect(g.onLayoutChange).not.toHaveBeenCalled();
    });

    it("refuses a resize onto a neighbour", () => {
      const near: Layout = { a: layoutItem("a", 0, 0, 2, 2), b: layoutItem("b", 2, 0, 2, 2) };
      const g = renderGrid(near, { extraLayout: SEL(["a"])(near) });
      g.onLayoutChange.mockClear();
      fireEvent.keyDown(g.gridEl(), { key: "ArrowRight", ctrlKey: true });
      expect(g.onLayoutChange).not.toHaveBeenCalled();
    });
  });
});

