import { act, render, screen } from "@testing-library/react";
import { Drawer } from "lowcoder-design/src/components/Drawer";
import { stubElementSizes, stubMatchMedia } from "test/browser.test.helpers";
import { restoreProperty } from "test/teardown.test.helpers";
import { setupUser } from "test/user.test.helpers";

const OBSERVED_WIDTH_PX = 500;
const DRAG_START = { clientX: 10, clientY: 10 };

beforeEach(() => {
  stubMatchMedia(false);
  stubElementSizes(OBSERVED_WIDTH_PX);
});

const handles = () => Array.from(document.querySelectorAll(".react-resizable-handle")) as HTMLElement[];
const panel = () => document.querySelector(".ant-drawer-content-wrapper") as HTMLElement;

async function dragBy(user: ReturnType<typeof setupUser>, handle: HTMLElement, dx: number, dy: number) {
  await user.pointer([
    { keys: "[MouseLeft>]", target: handle, coords: DRAG_START },
    { coords: { clientX: DRAG_START.clientX + dx, clientY: DRAG_START.clientY + dy } },
    { keys: "[/MouseLeft]" },
  ]);
}

describe("[Drawer] content", () => {
  it("shows its title and children when open and nothing when closed", () => {
    const { rerender } = render(
      <Drawer open={false} title="Side panel">
        drawer content
      </Drawer>
    );
    expect(screen.queryByText("drawer content")).not.toBeInTheDocument();
    rerender(
      <Drawer open title="Side panel">
        drawer content
      </Drawer>
    );
    expect(screen.getByText("Side panel")).toBeInTheDocument();
    expect(screen.getByText("drawer content")).toBeInTheDocument();
  });

  it("has no resize handle unless it is resizable", () => {
    const { rerender } = render(
      <Drawer open>
        content
      </Drawer>
    );
    expect(handles()).toHaveLength(0);
    rerender(
      <Drawer open resizable>
        content
      </Drawer>
    );
    expect(handles()).toHaveLength(1);
  });
});

describe("[Drawer] resize handle by placement", () => {
  it.each([
    [undefined, "col-resize"], // right is the default placement: the handle is on its west edge
    ["right", "col-resize"],
    ["left", "col-resize"],
    ["top", "row-resize"],
    ["bottom", "row-resize"],
  ] as const)("a %s drawer shows a %s handle", (placement, cursor) => {
    render(
      <Drawer open resizable placement={placement}>
        content
      </Drawer>
    );
    expect(handles()).toHaveLength(1);
    expect(handles()[0]).toHaveStyle({ cursor });
  });
});

describe("[Drawer] resizing", () => {
  it("widens a right drawer when its handle is dragged to the left, and reports the sizes", async () => {
    const user = setupUser();
    const onResizeStart = jest.fn();
    const onResize = jest.fn();
    const onResizeStop = jest.fn();
    render(
      <Drawer open resizable width={400} onResizeStart={onResizeStart} onResize={onResize} onResizeStop={onResizeStop}>
        content
      </Drawer>
    );
    await dragBy(user, handles()[0], -60, 0);
    expect(onResizeStart).toHaveBeenCalledTimes(1);
    expect(onResizeStart.mock.calls[0][3]).toBe("w");
    expect(onResize).toHaveBeenCalledTimes(1);
    expect(onResize.mock.calls[0][2].width).toBe(OBSERVED_WIDTH_PX + 60);
    expect(onResizeStop).toHaveBeenCalledTimes(1);
    expect(panel()).toHaveStyle({ width: `${OBSERVED_WIDTH_PX + 60}px` });
  });

  it("narrows a right drawer when its handle is dragged to the right", async () => {
    const user = setupUser();
    const onResize = jest.fn();
    render(
      <Drawer open resizable width={400} onResize={onResize}>
        content
      </Drawer>
    );
    await dragBy(user, handles()[0], 40, 0);
    expect(onResize.mock.calls[0][2].width).toBe(OBSERVED_WIDTH_PX - 40);
  });

  it("widens a left drawer when its handle is dragged to the right", async () => {
    const user = setupUser();
    const onResize = jest.fn();
    render(
      <Drawer open resizable placement="left" width={400} onResize={onResize}>
        content
      </Drawer>
    );
    await dragBy(user, handles()[0], 30, 0);
    expect(onResize.mock.calls[0][2].width).toBe(OBSERVED_WIDTH_PX + 30);
    expect(onResize.mock.calls[0][3]).toBe("e");
  });

  it("resizes the height, not the width, of a top drawer, from the geometry it started with", async () => {
    const START_HEIGHT_PX = 300;
    const DRAG_DOWN_PX = 25;
    // the element sizes stub reports no height; this observer reports a 500x300 box once, as a browser would
    restoreProperty(window, "ResizeObserver", Object.getOwnPropertyDescriptor(window, "ResizeObserver"));
    class SizedObserver {
      constructor(private readonly callback: ResizeObserverCallback) {}
      observe(target: Element) {
        const box = { inlineSize: OBSERVED_WIDTH_PX, blockSize: START_HEIGHT_PX };
        const entry = {
          target,
          contentRect: { width: OBSERVED_WIDTH_PX, height: START_HEIGHT_PX },
          borderBoxSize: [box],
          contentBoxSize: [box],
        } as unknown as ResizeObserverEntry;
        queueMicrotask(() => act(() => this.callback([entry], this as unknown as ResizeObserver)));
      }
      unobserve() {}
      disconnect() {}
    }
    Object.defineProperty(window, "ResizeObserver", { configurable: true, writable: true, value: SizedObserver });

    const user = setupUser();
    const onResizeStart = jest.fn();
    const onResize = jest.fn();
    render(
      <Drawer open resizable placement="top" height={200} onResizeStart={onResizeStart} onResize={onResize}>
        content
      </Drawer>
    );
    await dragBy(user, handles()[0], 0, DRAG_DOWN_PX);
    expect(onResizeStart.mock.calls[0][2]).toEqual({ width: OBSERVED_WIDTH_PX, height: START_HEIGHT_PX });
    expect(onResize).toHaveBeenCalledTimes(1);
    const [, , size, handle] = onResize.mock.calls[0];
    expect(handle).toBe("s");
    expect(size).toEqual({ width: OBSERVED_WIDTH_PX, height: START_HEIGHT_PX + DRAG_DOWN_PX });
    expect(panel()).toHaveStyle({ height: `${START_HEIGHT_PX + DRAG_DOWN_PX}px` });
    // the width was not written: a top drawer has none of its own
    expect(panel().style.width).toBe("");
  });

  it("works without any resize callbacks", async () => {
    const user = setupUser();
    render(
      <Drawer open resizable width={400}>
        content
      </Drawer>
    );
    await dragBy(user, handles()[0], -20, 0);
    expect(panel()).toHaveStyle({ width: `${OBSERVED_WIDTH_PX + 20}px` });
  });

  it("goes back to the width of the prop when the prop changes after a drag", async () => {
    const user = setupUser();
    const { rerender } = render(
      <Drawer open resizable width={400}>
        content
      </Drawer>
    );
    await dragBy(user, handles()[0], -20, 0);
    expect(panel()).toHaveStyle({ width: `${OBSERVED_WIDTH_PX + 20}px` });
    rerender(
      <Drawer open resizable width={640}>
        content
      </Drawer>
    );
    expect(panel()).toHaveStyle({ width: "640px" });
  });
});
