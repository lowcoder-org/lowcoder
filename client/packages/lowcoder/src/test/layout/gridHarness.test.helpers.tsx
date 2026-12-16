import { act, createEvent, fireEvent, render, RenderResult } from "@testing-library/react";
import React, { ReactElement } from "react";
import { EditorContext, EditorState } from "@lowcoder-ee/comps/editorState";
import { createEditorStore, EditorStoreProvider } from "comps/editorStore";
import type { EditorStoreApi } from "comps/editorStore";
import { draggingUtils, ReactGridLayout } from "layout";
import type { ExtraLayout, Layout, LayoutItem } from "layout";
import type { GridLayoutProps } from "layout/gridLayoutPropTypes";
import { registerRestorer, restoreProperty } from "test/teardown.test.helpers";

// Rendering helper for the grid layout engine (client-coverage phase 27). It mounts the real `ReactGridLayout` with the
// real `GridItem`, `CompSelectionWrapper` and editor store; it fakes only what jsdom cannot give: the container width
// (a prop of the grid) and the editor state's container lookup (`findUIParentContainer`, used on mouse down).
//
// Grid maths of every grid made here (no margin, no padding): 12 columns of 100 px, rows of 20 px.
//
// Limits: jsdom has no layout, so `getBoundingClientRect()` is all zeros: a drag event's `clientX/Y` are the offsets
// inside the grid. Drag and drop events are synthetic (`fireEvent.drag*` with a `dataTransfer` stub).

export const GRID_COLS = 12;
export const GRID_WIDTH = 1200;
export const COL_PX = GRID_WIDTH / GRID_COLS;
export const ROW_PX = 20;
export const DROPPING_KEY = "__dropping-elem__";
export const COMP_TYPE = "text";

export function layoutItem(i: string, x: number, y: number, w: number, h: number, extra: Partial<LayoutItem> = {}): LayoutItem {
  return { i, x, y, w, h, ...extra };
}

export function extraOf(name: string, extra: Partial<ExtraLayout[string]> = {}): ExtraLayout[string] {
  return { name, comp: undefined, compType: COMP_TYPE as any, ...extra };
}

/** One `extraLayout` entry per item, named after its key, plus the given overrides per key. */
export function extraFor(layout: Layout, overrides: Record<string, Partial<ExtraLayout[string]>> = {}): ExtraLayout {
  return Object.fromEntries(Object.keys(layout).map((k) => [k, extraOf(k, overrides[k])]));
}

export type GridOverrides = Partial<GridLayoutProps> & {
  childKeys?: string[];
  /** Runs on the editor store before the first render (what the editor already knows when the grid appears). */
  beforeRender?: (store: EditorStoreApi) => void;
};

export type GridHandle = RenderResult & {
  props: GridLayoutProps;
  onLayoutChange: jest.Mock;
  onDrop: jest.Mock;
  onFlyStart: jest.Mock;
  onFlyDrop: jest.Mock;
  onResizeStart: jest.Mock;
  onResize: jest.Mock;
  onResizeStop: jest.Mock;
  editorStore: EditorStoreApi;
  findUIParentContainer: jest.Mock;
  /** Renders the same grid again with other props. */
  update: (next: GridOverrides) => void;
  /** The `react-grid-layout` element, the target of drag over / drop / key events. */
  gridEl: () => HTMLElement;
  /** The draggable wrapper of one item, found by its comp name. */
  itemEl: (name: string) => HTMLElement;
  childEl: (key: string) => HTMLElement | null;
};

/** A child element per key, as the canvas passes them: the key is the item id. */
export function childrenFor(keys: string[]): ReactElement[] {
  return keys.map((k) => (
    <div key={k} data-testid={`child-${k}`} className="grid-child">
      {k}
    </div>
  ));
}

export function renderGrid(layout: Layout, overrides: GridOverrides = {}): GridHandle {
  const onLayoutChange = jest.fn();
  const onDrop = jest.fn();
  const onFlyStart = jest.fn();
  const onFlyDrop = jest.fn();
  const onResizeStart = jest.fn();
  const onResize = jest.fn();
  const onResizeStop = jest.fn();
  const findUIParentContainer = jest.fn();
  const editorStore = createEditorStore();
  const editorState = { findUIParentContainer } as unknown as EditorState;

  const build = (next: GridOverrides): ReactElement => {
    const { childKeys, beforeRender: _beforeRender, ...rest } = next;
    const props: GridLayoutProps = {
      width: GRID_WIDTH,
      cols: GRID_COLS,
      rowHeight: ROW_PX,
      margin: [0, 0],
      containerPadding: [0, 0],
      layout,
      extraLayout: extraFor(layout),
      isDraggable: true,
      isResizable: true,
      isSelectable: true,
      isDroppable: true,
      droppingItem: { i: DROPPING_KEY, w: 2, h: 2 },
      onLayoutChange,
      onDrop,
      onFlyStart,
      onFlyDrop,
      onResizeStart,
      onResize,
      onResizeStop,
      children: childrenFor(childKeys ?? Object.keys(layout)),
      ...rest,
    };
    (handle as { props: GridLayoutProps }).props = props;
    return (
      <EditorStoreProvider store={editorStore}>
        <EditorContext.Provider value={editorState}>
          <ReactGridLayout {...props} />
        </EditorContext.Provider>
      </EditorStoreProvider>
    );
  };

  const handle = {} as GridHandle;
  // dragging data is module state: whatever a test leaves behind must not reach the next one (registered before
  // anything can throw, so a failing setup is cleaned up too)
  registerRestorer(() => draggingUtils.clearData());
  overrides.beforeRender?.(editorStore);
  const result = render(build(overrides));
  Object.assign(handle, result, {
    onLayoutChange,
    onDrop,
    onFlyStart,
    onFlyDrop,
    onResizeStart,
    onResize,
    onResizeStop,
    editorStore,
    findUIParentContainer,
    update: (next: GridOverrides) => result.rerender(build(next)),
    gridEl: () => result.container.querySelector(".react-grid-layout") as HTMLElement,
    itemEl: (name: string) => result.container.querySelector(`[data-comp-name="${name}"]`) as HTMLElement,
    childEl: (key: string) => result.container.querySelector(`[data-testid="child-${key}"]`) as HTMLElement | null,
  });
  return handle;
}

/** `dataTransfer` stub for synthetic drag events. */
export function dataTransfer(dropEffect: string = "move") {
  return { dropEffect, setDragImage: jest.fn(), effectAllowed: "all", setData: jest.fn(), getData: jest.fn() };
}

type DragType = "dragStart" | "drag" | "dragEnd" | "dragOver" | "dragEnter" | "dragLeave" | "drop";
type DragInit = { x?: number; y?: number; dropEffect?: string; dataTransfer?: ReturnType<typeof dataTransfer> };

/**
 * Fires a drag event with pointer coordinates. jsdom has no `DragEvent`, so testing-library builds a plain `Event` that
 * drops `clientX/clientY`; they are put on the event here, which is where React reads them from. Returns what
 * `fireEvent` returns (false when a handler called `preventDefault`).
 */
export function fireDrag(type: DragType, target: Element, init: DragInit = {}): boolean {
  const event = createEvent[type](target, { dataTransfer: init.dataTransfer ?? dataTransfer(init.dropEffect) } as EventInit);
  Object.defineProperty(event, "clientX", { value: init.x ?? 0 });
  Object.defineProperty(event, "clientY", { value: init.y ?? 0 });
  return fireEvent(target, event);
}

/** Lets the pending animation frames and timers run (the grid commits drag ops once per frame). */
export function flushFrames(ms: number = 20) {
  act(() => {
    jest.advanceTimersByTime(ms);
  });
}

type SizeObserver = { callback: ResizeObserverCallback; targets: Set<Element>; observer: ResizeObserver };

/**
 * A `ResizeObserver` that reports nothing by itself: the test says what an element measures with `report`. The grid
 * uses it twice: the canvas element (its height sizes the grid lines) and, for auto height items, the wrapper around the
 * component (its border box height decides how many rows the item takes). Observers are debounced by the libraries
 * (fake timers: advance the clock after `report`).
 */
export function stubObservedSizes() {
  const observers = new Set<SizeObserver>();
  restoreProperty(window, "ResizeObserver", Object.getOwnPropertyDescriptor(window, "ResizeObserver"));
  class ReportingObserver {
    private readonly record: SizeObserver;
    constructor(callback: ResizeObserverCallback) {
      this.record = { callback, targets: new Set(), observer: this as unknown as ResizeObserver };
    }
    observe(target: Element) {
      this.record.targets.add(target);
      observers.add(this.record);
    }
    unobserve(target: Element) {
      this.record.targets.delete(target);
    }
    disconnect() {
      this.record.targets.clear();
      observers.delete(this.record);
    }
  }
  Object.defineProperty(window, "ResizeObserver", { configurable: true, writable: true, value: ReportingObserver });
  return {
    /** Tells the observers of `element` that it now measures `width` x `height` (border box and content box). */
    report(element: Element, width: number, height: number) {
      const box = [{ inlineSize: width, blockSize: height }] as unknown as ReadonlyArray<ResizeObserverSize>;
      const entry = {
        target: element,
        contentRect: { width, height, top: 0, left: 0, right: width, bottom: height, x: 0, y: 0, toJSON: () => ({}) },
        borderBoxSize: box,
        contentBoxSize: box,
        devicePixelContentBoxSize: box,
      } as ResizeObserverEntry;
      act(() => {
        observers.forEach((record) => {
          if (record.targets.has(element)) {
            record.callback([entry], record.observer);
          }
        });
      });
    },
    observed: () => Array.from(observers).flatMap((record) => Array.from(record.targets)),
  };
}
