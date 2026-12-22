import { act, render, renderHook } from "@testing-library/react";
import { restoreProperty } from "test/teardown.test.helpers";
import { useContainerHeight, useTableHeights, useTableMode, useVirtualization } from "./useTableConfiguration";

describe("useTableMode", () => {
  test("auto height is the auto mode, anything else the fixed mode", () => {
    expect(renderHook(() => useTableMode(true)).result.current).toEqual({ mode: "AUTO", isAutoMode: true, isFixedMode: false });
    expect(renderHook(() => useTableMode(false)).result.current).toEqual({ mode: "FIXED", isAutoMode: false, isFixedMode: true });
  });

  test("the result is stable while the setting does not change", () => {
    const { result, rerender } = renderHook(({ auto }) => useTableMode(auto), { initialProps: { auto: true } });
    const first = result.current;
    rerender({ auto: true });
    expect(result.current).toBe(first);
    rerender({ auto: false });
    expect(result.current.mode).toBe("FIXED");
  });
});

describe("useTableHeights", () => {
  const CONFIG = { showToolbar: true, showHeader: true };
  const fixed = (containerHeight: number, config: Parameters<typeof useTableHeights>[2] = CONFIG) =>
    renderHook(() => useTableHeights("FIXED", containerHeight, config)).result.current;

  test("an auto table fills its container and measures nothing", () => {
    const result = renderHook(() => useTableHeights("AUTO", 800, CONFIG)).result.current;
    expect(result).toEqual({
      containerStyle: { height: "100%", display: "flex", flexDirection: "column" },
      tableHeight: undefined,
      bodyHeight: undefined,
      scrollY: undefined,
      canVirtualize: false,
    });
  });

  test("a fixed table gives the body what the header leaves, a toolbar that is not sticky takes nothing", () => {
    // header 40
    expect(fixed(300)).toMatchObject({ tableHeight: 300, bodyHeight: 260, scrollY: 260 });
  });

  test("a sticky toolbar takes 48 pixels, only while it is shown", () => {
    expect(fixed(300, { ...CONFIG, stickyToolbar: true })).toMatchObject({ bodyHeight: 212 });
    expect(fixed(300, { ...CONFIG, stickyToolbar: true, showToolbar: false })).toMatchObject({ bodyHeight: 260 });
  });

  test("a hidden header takes nothing, and the padding and given heights are taken into account", () => {
    expect(fixed(300, { ...CONFIG, showHeader: false })).toMatchObject({ bodyHeight: 300 });
    expect(fixed(300, { ...CONFIG, containerPadding: 10, headerHeight: 20 })).toMatchObject({ bodyHeight: 270 });
    expect(fixed(300, { ...CONFIG, stickyToolbar: true, toolbarHeight: 100 })).toMatchObject({ bodyHeight: 160 });
  });

  test("a container too small for the header leaves no body and no vertical scroll", () => {
    expect(fixed(30)).toMatchObject({ bodyHeight: 0, scrollY: undefined, canVirtualize: false });
  });

  test("a body can be virtual only above 100 pixels", () => {
    // header 40: container 140 leaves a body of exactly 100
    expect(fixed(140).canVirtualize).toBe(false);
    expect(fixed(141).canVirtualize).toBe(true);
  });
});

describe("useVirtualization", () => {
  const run = (canVirtualize: boolean, rows: number, threshold?: number) =>
    renderHook(() => useVirtualization(canVirtualize, rows, threshold)).result.current;

  test("virtual from the threshold of 50 rows on, when the room allows it", () => {
    expect(run(true, 49)).toEqual({ enabled: false, threshold: 50, itemHeight: 40, reason: "data_too_small" });
    expect(run(true, 50)).toEqual({ enabled: true, threshold: 50, itemHeight: 40, reason: "enabled" });
  });

  test("never virtual without room, whatever the rows", () => {
    expect(run(false, 5000)).toMatchObject({ enabled: false, reason: "height_insufficient" });
  });

  test("the threshold is a parameter", () => {
    expect(run(true, 10, 10).enabled).toBe(true);
    expect(run(true, 9, 10)).toMatchObject({ enabled: false, threshold: 10 });
  });
});

describe("useContainerHeight", () => {
  let heightOfElement = 0;
  type Observer = { callback: () => void; targets: Element[]; disconnected: boolean };
  let observers: Observer[] = [];

  beforeEach(() => {
    heightOfElement = 0;
    observers = [];
    restoreProperty(Element.prototype, "clientHeight", Object.getOwnPropertyDescriptor(Element.prototype, "clientHeight"));
    Object.defineProperty(Element.prototype, "clientHeight", { configurable: true, get: () => heightOfElement });
    restoreProperty(window, "ResizeObserver", Object.getOwnPropertyDescriptor(window, "ResizeObserver"));
    class RecordingObserver {
      private readonly record: Observer;
      constructor(callback: () => void) {
        this.record = { callback, targets: [], disconnected: false };
        observers.push(this.record);
      }
      observe(target: Element) {
        this.record.targets.push(target);
      }
      disconnect() {
        this.record.disconnected = true;
      }
    }
    Object.defineProperty(window, "ResizeObserver", { configurable: true, writable: true, value: RecordingObserver });
  });

  function Probe({ enabled, onHeight }: { enabled: boolean; onHeight: (height: number) => void }) {
    const { containerHeight, containerRef } = useContainerHeight(enabled);
    onHeight(containerHeight);
    return <div ref={containerRef} data-testid="box" />;
  }

  test("measures the element once it is there and again whenever it is resized", () => {
    heightOfElement = 320;
    const seen: number[] = [];
    render(<Probe enabled onHeight={(h) => seen.push(h)} />);
    expect(seen[seen.length - 1]).toBe(320);
    expect(observers).toHaveLength(1);
    expect(observers[0].targets).toHaveLength(1);
    heightOfElement = 180;
    act(() => observers[0].callback());
    expect(seen[seen.length - 1]).toBe(180);
  });

  test("measures and observes nothing while it is not enabled", () => {
    heightOfElement = 320;
    const seen: number[] = [];
    render(<Probe enabled={false} onHeight={(h) => seen.push(h)} />);
    expect(seen.every((h) => h === 0)).toBe(true);
    expect(observers).toHaveLength(0);
  });

  test("measures nothing when the ref points to no element", () => {
    const { result } = renderHook(() => useContainerHeight(true));
    expect(result.current.containerHeight).toBe(0);
    expect(observers).toHaveLength(0);
  });

  test("stops observing when the table goes away and when it is no longer enabled", () => {
    const { unmount } = render(<Probe enabled onHeight={() => {}} />);
    expect(observers[0].disconnected).toBe(false);
    unmount();
    expect(observers[0].disconnected).toBe(true);

    const toggled = render(<Probe enabled onHeight={() => {}} />);
    const live = observers[observers.length - 1];
    toggled.rerender(<Probe enabled={false} onHeight={() => {}} />);
    expect(live.disconnected).toBe(true);
  });
});
