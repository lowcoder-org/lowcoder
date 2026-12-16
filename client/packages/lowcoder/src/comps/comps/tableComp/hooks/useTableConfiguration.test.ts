import { renderHook } from "@testing-library/react";
import { stubElementSizes } from "test/browser.test.helpers";
import { registerRestorer, restoreProperty } from "test/teardown.test.helpers";
import {
  HEADER_HEIGHT,
  MIN_VIRTUAL_HEIGHT,
  TOOLBAR_HEIGHT,
  VIRTUAL_ROW_HEIGHTS,
  VIRTUAL_THRESHOLD,
} from "../tableUtils";
import { useContainerHeight, useScrollConfiguration, useTableMode, useVirtualization } from "./useTableConfiguration";

describe("useTableMode", () => {
  test("auto height is the auto mode, anything else the fixed mode", () => {
    expect(renderHook(() => useTableMode(true)).result.current).toEqual({ isAutoMode: true, isFixedMode: false });
    expect(renderHook(() => useTableMode(false)).result.current).toEqual({ isAutoMode: false, isFixedMode: true });
  });
});

describe("useVirtualization", () => {
  const CONFIG = { showToolbar: true, showHeader: true, stickyToolbar: false, isFixedMode: true };
  const run = (height: number, rows: number, size: "small" | "middle" | "large" = "middle", config = CONFIG) =>
    renderHook(() => useVirtualization(height, rows, size, config)).result.current;

  test("an auto height table is never virtual", () => {
    expect(run(1000, 500, "small", { ...CONFIG, isFixedMode: false })).toEqual({
      enabled: false,
      scrollY: undefined,
      itemHeight: VIRTUAL_ROW_HEIGHTS.small,
      reason: "auto_mode",
    });
  });

  test("a fixed table is virtual with enough room and enough rows, scrolling in the room left by the header", () => {
    const height = MIN_VIRTUAL_HEIGHT + HEADER_HEIGHT + 1;
    expect(run(height, VIRTUAL_THRESHOLD)).toEqual({
      enabled: true,
      scrollY: height - HEADER_HEIGHT,
      itemHeight: VIRTUAL_ROW_HEIGHTS.middle,
      reason: "enabled",
    });
  });

  test("the room must be more than the minimum height", () => {
    const edge = MIN_VIRTUAL_HEIGHT + HEADER_HEIGHT;
    expect(run(edge, 100)).toMatchObject({ enabled: false, reason: "insufficient_height", scrollY: MIN_VIRTUAL_HEIGHT });
    expect(run(edge + 1, 100).enabled).toBe(true);
  });

  test("the rows must reach the threshold", () => {
    expect(run(1000, VIRTUAL_THRESHOLD - 1)).toMatchObject({ enabled: false, reason: "insufficient_data" });
    expect(run(1000, VIRTUAL_THRESHOLD).enabled).toBe(true);
  });

  test("a toolbar that is sticky takes room, a hidden header and a toolbar that is not sticky do not", () => {
    const base = MIN_VIRTUAL_HEIGHT + HEADER_HEIGHT;
    // exactly enough room only without the toolbar: 1 more pixel than the minimum
    expect(run(base + 1 + TOOLBAR_HEIGHT, 100, "large", { ...CONFIG, stickyToolbar: true }).enabled).toBe(true);
    expect(run(base + TOOLBAR_HEIGHT, 100, "large", { ...CONFIG, stickyToolbar: true }).enabled).toBe(false);
    expect(run(base + 1, 100, "large", { ...CONFIG, stickyToolbar: true, showToolbar: false }).enabled).toBe(true);
    expect(run(MIN_VIRTUAL_HEIGHT + 1, 100, "large", { ...CONFIG, showHeader: false }).enabled).toBe(true);
    expect(run(base + 1, 100, "large").itemHeight).toBe(VIRTUAL_ROW_HEIGHTS.large);
  });

  test("there is no scroll height when the container is smaller than the header", () => {
    expect(run(10, 100).scrollY).toBeUndefined();
  });
});

describe("useScrollConfiguration", () => {
  const WIDTH = 330;
  const run = (enabled: boolean, scrollY: number | undefined) =>
    renderHook(() => useScrollConfiguration(enabled, scrollY, WIDTH)).result.current;

  test("scrolls vertically only when the table is virtual and has a height", () => {
    expect(run(true, 400)).toEqual({ scroll: { x: WIDTH, y: 400 }, virtual: true });
    expect(run(false, 400)).toEqual({ scroll: { x: WIDTH }, virtual: false });
    expect(run(true, undefined)).toEqual({ scroll: { x: WIDTH }, virtual: false });
    expect(run(true, 0)).toEqual({ scroll: { x: WIDTH }, virtual: false });
  });
});

describe("useContainerHeight", () => {
  const HEIGHT = 420;
  const stubClientHeight = (height: number) => {
    restoreProperty(Element.prototype, "clientHeight", Object.getOwnPropertyDescriptor(Element.prototype, "clientHeight"));
    Object.defineProperty(Element.prototype, "clientHeight", { configurable: true, get: () => height });
  };

  test("is 0 until an element is attached and when measuring is off", () => {
    const off = renderHook(() => useContainerHeight(false));
    expect(off.result.current.containerHeight).toBe(0);
    const on = renderHook(() => useContainerHeight(true));
    expect(on.result.current.containerHeight).toBe(0);
  });

  test("measures the attached element and measures again when it is resized", () => {
    const sizes = stubElementSizes();
    stubClientHeight(HEIGHT);
    const element = document.createElement("div");
    document.body.appendChild(element);
    registerRestorer(() => element.remove());
    const { result, rerender } = renderHook(({ enabled }) => {
      const value = useContainerHeight(enabled);
      (value.containerRef as { current: HTMLDivElement | null }).current = element;
      return value;
    }, { initialProps: { enabled: false } });
    expect(result.current.containerHeight).toBe(0);
    rerender({ enabled: true });
    expect(result.current.containerHeight).toBe(HEIGHT);
    // a resize of the observed element measures it again
    stubClientHeight(HEIGHT + 100);
    sizes.resize(element, 300);
    expect(result.current.containerHeight).toBe(HEIGHT + 100);
  });
});
