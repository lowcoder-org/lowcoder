import { fireEvent, render, screen } from "@testing-library/react";
import { BottomResComp, BottomResCompResult } from "types/bottomRes";
import { stubMatchMedia } from "test/browser.test.helpers";
import { restoreProperty } from "test/teardown.test.helpers";
import { QueryLibraryResultPanel } from "./QueryLibraryResultPanel";

const INITIAL_HEIGHT = 360;
const MIN_HEIGHT = 285;
const CLIENT_HEIGHT = 900;
// the window of 900px minus the 48px header and the 95px toolbar around the panel
const MAX_HEIGHT = 757;

function mount(result: BottomResCompResult | null = { success: true, data: "payload", dataType: "default", title: "lib query" }) {
  stubMatchMedia(false);
  restoreProperty(document.documentElement, "clientHeight", Object.getOwnPropertyDescriptor(document.documentElement, "clientHeight"));
  Object.defineProperty(document.documentElement, "clientHeight", { configurable: true, value: CLIENT_HEIGHT });
  const onClose = jest.fn();
  const comp = { result: () => result } as unknown as BottomResComp;
  const view = render(<QueryLibraryResultPanel comp={comp} onClose={onClose} />);
  return { ...view, onClose };
}

const box = () => document.querySelector(".react-resizable") as HTMLElement;
const handle = () => document.querySelector(".react-resizable-handle-n") as HTMLElement;

/** Drags the top handle by `dy` (negative is up, which makes the panel taller). */
function dragHandle(dy: number, { release = true } = {}) {
  fireEvent.mouseDown(handle(), { clientX: 10, clientY: 500 });
  fireEvent.mouseMove(document, { clientX: 10, clientY: 500 + dy });
  if (release) {
    fireEvent.mouseUp(document, { clientX: 10, clientY: 500 + dy });
  }
}

describe("[QueryLibraryResultPanel]", () => {
  it("renders the result with its title", () => {
    mount();
    expect(screen.getByText("payload")).toBeInTheDocument();
    expect(screen.getByText(/lib query/)).toBeInTheDocument();
  });

  it("renders nothing without a result", () => {
    const { container } = mount(null);
    expect(container).toBeEmptyDOMElement();
  });

  it("closes through the close icon of the header", () => {
    const { onClose } = mount();
    const icons = document.querySelectorAll("svg");
    fireEvent.click(icons[icons.length - 1]);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("shows an error result with its message", () => {
    mount({ success: false, errorMessage: "lib failed", data: "payload", dataType: "default" });
    expect(screen.getByText("lib failed")).toBeInTheDocument();
    expect(screen.queryByText("payload")).not.toBeInTheDocument();
  });

  it("starts at the default height with a handle on its top edge", () => {
    mount();
    expect(box().style.height).toBe(`${INITIAL_HEIGHT}px`);
    expect(handle()).not.toBeNull();
  });

  it("grows when the top handle is dragged up and keeps the new height", () => {
    mount();
    dragHandle(-40);
    expect(box().style.height).toBe(`${INITIAL_HEIGHT + 40}px`);
  });

  it("shrinks when the top handle is dragged down", () => {
    mount();
    dragHandle(30);
    expect(box().style.height).toBe(`${INITIAL_HEIGHT - 30}px`);
  });

  it("cannot become smaller than the minimum", () => {
    mount();
    dragHandle(2000);
    expect(box().style.height).toBe(`${MIN_HEIGHT}px`);
  });

  it("cannot become taller than the window minus the header and the toolbar", () => {
    mount();
    dragHandle(-5000);
    expect(box().style.height).toBe(`${MAX_HEIGHT}px`);
  });

  it("keeps the height when it is shown again with new data", () => {
    const { rerender } = mount();
    dragHandle(-20);
    const next = { result: () => ({ success: true, data: "payload 2", dataType: "default" }) } as unknown as BottomResComp;
    rerender(<QueryLibraryResultPanel comp={next} onClose={jest.fn()} />);
    expect(box().style.height).toBe(`${INITIAL_HEIGHT + 20}px`);
    expect(screen.getByText("payload 2")).toBeInTheDocument();
  });

  describe("text selection while resizing", () => {
    it("blocks the mouse down default of the window during a resize and lets go afterwards", () => {
      mount();
      const outside = () => {
        const event = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
        document.body.dispatchEvent(event);
        return event.defaultPrevented;
      };
      expect(outside()).toBe(false);
      fireEvent.mouseDown(handle(), { clientX: 10, clientY: 500 });
      expect(outside()).toBe(true);
      fireEvent.mouseMove(document, { clientX: 10, clientY: 480 });
      fireEvent.mouseUp(document, { clientX: 10, clientY: 480 });
      expect(outside()).toBe(false);
    });
  });
});
