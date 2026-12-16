import { act, fireEvent } from "@testing-library/react";
import { ModulePrimaryColor, PrimaryColor } from "constants/style";
import { Layers } from "constants/Layers";
import { stubElementSizes } from "test/browser.test.helpers";
import { extraFor, GridHandle, layoutItem, renderGrid, stubObservedSizes } from "test/layout/gridHarness.test.helpers";
import { getGridItemPadding, GRID_ITEM_BORDER_WIDTH } from "./compSelectionWrapper";
import type { Layout } from "./utils";
import type { ResizeHandleAxis } from "./gridLayoutPropTypes";

/** jsdom keeps a hex colour as it is written, in lower case. */
function normalized(color: string): string {
  return color.toLowerCase();
}

const SMALL: Layout = { a: layoutItem("a", 0, 6, 2, 2) };
const TALL: Layout = { a: layoutItem("a", 0, 6, 2, 6) };

beforeEach(() => {
  stubElementSizes();
});

function frame(g: GridHandle, key = "a") {
  return g.container.querySelector(`[id="${key}"]`) as HTMLElement;
}
function selectable(g: GridHandle, key = "a") {
  return frame(g, key).firstElementChild as HTMLElement;
}
/** The icons drawn straight on the frame (the name tag has its own). */
function svgIcons(g: GridHandle) {
  return Array.from(selectable(g).children).filter((el) => el.tagName.toLowerCase() === "svg").length;
}
function borderOf(g: GridHandle) {
  const style = getComputedStyle(selectable(g));
  return { color: style.borderTopColor, style: style.borderTopStyle, width: style.borderTopWidth };
}

describe("getGridItemPadding", () => {
  it("is [8, 4] for components and none for modules", () => {
    expect(getGridItemPadding("text" as any)).toEqual([8, 4]);
    expect(getGridItemPadding("module" as any)).toEqual([0, 0]);
  });
});

describe("selection frame", () => {
  it("is invisible until there is a reason to show it", () => {
    const g = renderGrid(SMALL);
    expect(borderOf(g)).toEqual({
      color: "transparent",
      style: "solid",
      width: `${GRID_ITEM_BORDER_WIDTH}px`,
    });
  });

  it("is solid in the primary colour when the item is selected", () => {
    const g = renderGrid(SMALL, { extraLayout: extraFor(SMALL, { a: { isSelected: true } }) });
    expect(borderOf(g)).toMatchObject({ color: normalized(PrimaryColor), style: "solid" });
  });

  it("is solid in the module colour for a selected module", () => {
    const g = renderGrid(SMALL, { extraLayout: extraFor(SMALL, { a: { isSelected: true, compType: "module" as any } }) });
    expect(borderOf(g)).toMatchObject({ color: normalized(ModulePrimaryColor), style: "solid" });
  });

  it("follows the hover", () => {
    const g = renderGrid(SMALL);
    fireEvent.mouseOver(selectable(g));
    expect(borderOf(g)).toMatchObject({ color: normalized(PrimaryColor), style: "solid" });
    fireEvent.mouseOut(selectable(g));
    expect(borderOf(g).color).toBe("transparent");
  });

  it("is dashed and faded when the editor already shows the grid as the item appears", () => {
    const g = renderGrid(SMALL, { beforeRender: (store) => store.getState().setForceShowGrid(true) });
    expect(borderOf(g).style).toBe("dashed");
    expect(borderOf(g).color).not.toBe("transparent");
    expect(borderOf(g).color).not.toBe(normalized(PrimaryColor));
  });

  it("is dashed when the editor is already dragging a component as the item appears", () => {
    const g = renderGrid(SMALL, { beforeRender: (store) => store.getState().setDragging(true) });
    expect(borderOf(g).style).toBe("dashed");
  });

  describe("when the editor starts showing the grid after the item is on screen", () => {
    let g: GridHandle;
    let frameEl: HTMLElement;
    let before: { color: string; style: string };
    beforeEach(() => {
      g = renderGrid(SMALL);
      frameEl = selectable(g);
      before = { color: getComputedStyle(frameEl).borderTopColor, style: getComputedStyle(frameEl).borderTopStyle };
      act(() => {
        g.editorStore.getState().setForceShowGrid(true);
      });
    });

    // passes with and without the defect: the setup is sound, the frame was a plain solid one and the store changed
    it("the item was drawn solid and the editor store really holds the grid switch (fix-agnostic precondition)", () => {
      expect(before).toEqual({ color: "transparent", style: "solid" });
      expect(g.editorStore.getState().showGridLines()).toBe(true);
      expect(frameEl.isConnected).toBe(true);
    });

    // COV-DEF-676: CompSelectionWrapper's selectableDivProps memo omits the editor's showGridLines (plans/coverage-defects.md)
    it.failing("COV-DEF-676 the frame turns dashed", () => {
      expect(getComputedStyle(frameEl).borderTopStyle).toBe("dashed");
    });
  });

  it("is dashed for a hidden item", () => {
    const g = renderGrid(SMALL, { extraLayout: extraFor(SMALL, { a: { hidden: true } }) });
    expect(borderOf(g).style).toBe("dashed");
  });

  it("is never shown for a grid that is not selectable", () => {
    const g = renderGrid(SMALL, {
      isSelectable: false,
      extraLayout: extraFor(SMALL, { a: { isSelected: true, hidden: true } }),
    });
    expect(borderOf(g)).toMatchObject({ color: "transparent", style: "solid" });
  });
});

describe("layer of an item", () => {
  const z = (g: GridHandle) => Number(frame(g).style.zIndex);
  it("is above the others when selected, and at hover level while hovered or hidden", () => {
    const plain = renderGrid(SMALL);
    expect(frame(plain).style.zIndex).toBe("");
    fireEvent.mouseOver(selectable(plain));
    expect(z(plain)).toBe(Layers.compHover);
    plain.unmount();

    const selected = renderGrid(SMALL, { extraLayout: extraFor(SMALL, { a: { isSelected: true } }) });
    expect(z(selected)).toBe(Layers.compSelected);
    selected.unmount();

    const hidden = renderGrid(SMALL, { extraLayout: extraFor(SMALL, { a: { hidden: true } }) });
    expect(z(hidden)).toBe(Layers.compHidden);
  });

  it("keeps a selected item above a hovered one, and a hovered or hidden item share a layer", () => {
    expect(Layers.compSelected).toBeGreaterThan(Layers.compHover);
    expect(Layers.compHidden).toBe(Layers.compHover);
    const selected = renderGrid(SMALL, { extraLayout: extraFor(SMALL, { a: { hidden: true, isSelected: true } }) });
    fireEvent.mouseOver(selectable(selected));
    // selected and hidden and hovered: the selection layer wins
    expect(Number(frame(selected).style.zIndex)).toBe(Layers.compSelected);
  });
});

describe("name tag position", () => {
  const nameTag = (g: GridHandle) => g.container.querySelector("#a span")!.parentElement as HTMLElement;
  const selected = (l: Layout) => extraFor(l, { a: { isSelected: true } });

  it("sits above the item when there are more than 16 px above it", () => {
    const g = renderGrid(SMALL, { extraLayout: selected(SMALL) }); // item at y = 120 px
    expect(getComputedStyle(nameTag(g)).top).toBe("-16px");
  });

  it("sits below the item when it is too close to the top but has room below", () => {
    const top: Layout = { a: layoutItem("a", 0, 0, 2, 2) };
    const g = renderGrid(top, { extraLayout: selected(top), showName: { bottom: 200 } });
    expect(getComputedStyle(nameTag(g)).bottom).toBe("-16px");
  });

  it("sits inside the bottom edge when there is no room on either side", () => {
    const top: Layout = { a: layoutItem("a", 0, 0, 2, 2) };
    const g = renderGrid(top, { extraLayout: selected(top) });
    expect(getComputedStyle(nameTag(g)).bottom).toBe("0px");
  });

  it("counts the reserved space above the canvas for the tag above the item", () => {
    const top: Layout = { a: layoutItem("a", 0, 0, 2, 2) };
    const g = renderGrid(top, { extraLayout: selected(top), showName: { top: 30 } });
    expect(getComputedStyle(nameTag(g)).top).toBe("-16px");
  });

  it("shows the grab icon when the grid can drag, and the eye icon only for hidden items", () => {
    const visible = renderGrid(SMALL, { extraLayout: selected(SMALL) });
    expect(nameTag(visible).querySelectorAll("svg").length).toBe(1); // grab icon
    visible.unmount();
    const hidden = renderGrid(SMALL, { extraLayout: extraFor(SMALL, { a: { isSelected: true, hidden: true } }) });
    expect(nameTag(hidden).querySelectorAll("svg").length).toBe(2); // grab icon + eye icon
  });

  it("shows no name tag at all when the grid cannot drag", () => {
    const fixed = renderGrid(SMALL, {
      isDraggable: false,
      extraLayout: extraFor(SMALL, { a: { isSelected: true, hidden: true } }),
    });
    expect(fixed.container.querySelectorAll("#a span").length).toBe(0);
  });
});

describe("resize marks", () => {
  const selected = (l: Layout, extra: object = {}) => extraFor(l, { a: { isSelected: true, ...extra } });
  /** The small round marks drawn on the frame: absolutely positioned, 8 px (corners) or 7 px (sides) wide. */
  const marks = (g: GridHandle) =>
    Array.from(selectable(g).children).filter((el) => {
      const style = getComputedStyle(el);
      // children, not querySelectorAll(":scope > div"): nwsapi caches ":scope" selectors wrongly for a second call
      return style.position === "absolute" && (style.width === "8px" || style.width === "7px");
    });
  const shown = (g: GridHandle) => marks(g).filter((el) => getComputedStyle(el).display === "block");

  it("draws the four corner marks of a fixed height item that is selected alone", () => {
    const g = renderGrid(SMALL, { extraLayout: selected(SMALL), selectedSize: 1 });
    expect(marks(g).length).toBe(4);
    expect(shown(g).length).toBe(4);
  });

  it("draws no marks for an unselected item", () => {
    const g = renderGrid(SMALL, { selectedSize: 1 });
    expect(marks(g).length).toBe(0);
  });

  it("draws no marks while several items are selected", () => {
    const g = renderGrid(SMALL, { extraLayout: selected(SMALL), selectedSize: 2 });
    expect(marks(g).length).toBe(0);
  });

  it("draws no marks when the grid is not resizable", () => {
    const g = renderGrid(SMALL, { extraLayout: selected(SMALL), selectedSize: 1, isResizable: false });
    expect(marks(g).length).toBe(0);
  });

  it("shows only the corner marks that have a handle", () => {
    const l: Layout = { a: layoutItem("a", 0, 6, 2, 2, { resizeHandles: ["se"] }) };
    const g = renderGrid(l, { extraLayout: selected(l), selectedSize: 1 });
    expect(marks(g).length).toBe(4);
    expect(shown(g).length).toBe(1);
    expect(getComputedStyle(shown(g)[0]).right).toBe("-2.5px");
    expect(getComputedStyle(shown(g)[0]).bottom).toBe("-2.5px");
  });

  it("draws side icons for a tall auto height item", () => {
    const g = renderGrid(TALL, { extraLayout: selected(TALL, { autoHeight: true }), selectedSize: 1 });
    expect(svgIcons(g)).toBe(2);
    expect(marks(g).length).toBe(0);
  });

  it("draws small side marks, east and west, for a short auto height item", () => {
    const g = renderGrid(SMALL, { extraLayout: selected(SMALL, { autoHeight: true }), selectedSize: 1 });
    expect(svgIcons(g)).toBe(0);
    expect(marks(g).length).toBe(2);
    expect(shown(g).length).toBe(2);
  });
});

describe("auto height content wrapper", () => {
  it("lets an image fill its row when the content is measured", () => {
    stubObservedSizes();
    const l: Layout = { a: layoutItem("a", 0, 0, 2, 2) };
    const g = renderGrid(l, { extraLayout: extraFor(l, { a: { autoHeight: true, compType: "image" as any } }) });
    expect(getComputedStyle(selectable(g)).display).toBe("inline-flex");
    g.unmount();
    const plain = renderGrid(l, { extraLayout: extraFor(l, { a: { autoHeight: true } }) });
    expect(getComputedStyle(selectable(plain)).display).not.toBe("inline-flex");
  });

  it("does not measure a placeholder", () => {
    const sizes = stubObservedSizes();
    const l: Layout = { a: layoutItem("a", 0, 0, 2, 2, { placeholder: true }) };
    const g = renderGrid(l, { extraLayout: extraFor(l, { a: { autoHeight: true } }) });
    const box = g.container.querySelector(".react-grid-placeholder") as HTMLElement;
    expect(box).not.toBeNull();
    // nothing observed inside the item is the placeholder or wraps it
    const item = g.container.querySelector('[id="a"]') as HTMLElement;
    expect(sizes.observed().filter((el) => item.contains(el) && (el === box || el.contains(box)))).toEqual([]);
  });

  it("stops observing the content wrapper when the item goes away", () => {
    const sizes = stubObservedSizes();
    const l: Layout = { a: layoutItem("a", 0, 0, 2, 2) };
    const g = renderGrid(l, { extraLayout: extraFor(l, { a: { autoHeight: true } }) });
    const wrapper = g.childEl("a")!.parentElement as HTMLElement;
    expect(sizes.observed()).toContain(wrapper);
    g.unmount();
    expect(sizes.observed()).not.toContain(wrapper);
    expect(sizes.observed().length).toBe(0);
  });
});
