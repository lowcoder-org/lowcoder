import { act, fireEvent, render, screen } from "@testing-library/react";
import { restoreProperty } from "test/teardown.test.helpers";
import SubSideBar from "./SubSideBar";

const COMPACT_QUERY = "(max-width: 1100px)";

/** `matchMedia` with a media query list the test can change; `innerWidth` decides the first render. */
function stubViewport(innerWidth: number) {
  const listeners = new Set<() => void>();
  const media = {
    matches: innerWidth <= 1100,
    media: COMPACT_QUERY,
    addEventListener: jest.fn((_type: string, listener: () => void) => listeners.add(listener)),
    removeEventListener: jest.fn((_type: string, listener: () => void) => listeners.delete(listener)),
  };
  restoreProperty(window, "innerWidth", Object.getOwnPropertyDescriptor(window, "innerWidth"));
  restoreProperty(window, "matchMedia", Object.getOwnPropertyDescriptor(window, "matchMedia"));
  Object.defineProperty(window, "innerWidth", { configurable: true, writable: true, value: innerWidth });
  Object.defineProperty(window, "matchMedia", { configurable: true, writable: true, value: jest.fn(() => media) });
  return {
    media,
    change(matches: boolean) {
      media.matches = matches;
      listeners.forEach((listener) => listener());
    },
    listeners,
  };
}

const details = (container: HTMLElement) => container.querySelector("details") as HTMLDetailsElement;
const summary = (container: HTMLElement) => container.querySelector("summary") as HTMLElement;

describe("[SubSideBar]", () => {
  it("shows the title and the children, open, on a wide screen", () => {
    stubViewport(1400);
    const { container } = render(
      <SubSideBar title="Settings">
        <nav>entries</nav>
      </SubSideBar>
    );
    expect(screen.getByRole("heading", { name: "Settings" })).toBeInTheDocument();
    expect(screen.getByText("entries")).toBeInTheDocument();
    expect(details(container).open).toBe(true);
    expect(summary(container)).toHaveAttribute("tabindex", "-1");
  });

  it("renders no heading without a title", () => {
    stubViewport(1400);
    render(<SubSideBar>entries</SubSideBar>);
    expect(screen.queryByRole("heading")).not.toBeInTheDocument();
  });

  it("keeps the section open when its title is clicked on a wide screen", () => {
    stubViewport(1400);
    const { container } = render(<SubSideBar title="Settings">entries</SubSideBar>);
    const notPrevented = fireEvent.click(summary(container));
    // the click is cancelled so that the browser does not toggle the section
    expect(notPrevented).toBe(false);
    expect(details(container).open).toBe(true);
  });

  it("starts collapsed on a narrow screen and opens by a click on the title", () => {
    stubViewport(800);
    const { container } = render(<SubSideBar title="Settings">entries</SubSideBar>);
    expect(details(container).open).toBe(false);
    expect(summary(container)).toHaveAttribute("tabindex", "0");

    const notPrevented = fireEvent.click(summary(container));
    expect(notPrevented).toBe(true);
    // jsdom does not toggle a details element on click: the browser's toggle event is sent by hand
    act(() => {
      details(container).open = true;
      fireEvent(details(container), new Event("toggle"));
    });
    expect(details(container).open).toBe(true);
    act(() => {
      details(container).open = false;
      fireEvent(details(container), new Event("toggle"));
    });
    expect(details(container).open).toBe(false);
  });

  it("does not remember a toggle that happened on a wide screen once the screen gets narrow", () => {
    const viewport = stubViewport(1400);
    const { container } = render(<SubSideBar title="Settings">entries</SubSideBar>);
    act(() => {
      fireEvent(details(container), new Event("toggle"));
    });
    act(() => viewport.change(true));
    expect(details(container).open).toBe(false);
  });

  it("remembers that the section was opened on a narrow screen when the screen is widened and narrowed again", () => {
    const viewport = stubViewport(800);
    const { container } = render(<SubSideBar title="Settings">entries</SubSideBar>);
    act(() => {
      details(container).open = true;
      fireEvent(details(container), new Event("toggle"));
    });
    act(() => viewport.change(false));
    act(() => viewport.change(true));
    expect(details(container).open).toBe(true);
  });

  it("follows the media query when the window is resized", () => {
    const viewport = stubViewport(1400);
    const { container } = render(<SubSideBar title="Settings">entries</SubSideBar>);
    expect(details(container).open).toBe(true);

    act(() => viewport.change(true));
    expect(details(container).open).toBe(false);
    expect(summary(container)).toHaveAttribute("tabindex", "0");

    act(() => viewport.change(false));
    expect(details(container).open).toBe(true);
  });

  it("listens to the media query while mounted only", () => {
    const viewport = stubViewport(1400);
    const { unmount } = render(<SubSideBar title="Settings">entries</SubSideBar>);
    expect(viewport.media.addEventListener).toHaveBeenCalledWith("change", expect.any(Function));
    expect(viewport.listeners.size).toBe(1);
    unmount();
    expect(viewport.media.removeEventListener).toHaveBeenCalledWith("change", expect.any(Function));
    expect(viewport.listeners.size).toBe(0);
  });
});
