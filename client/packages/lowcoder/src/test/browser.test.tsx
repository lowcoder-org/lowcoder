import { render, screen } from "@testing-library/react";
import copy from "copy-to-clipboard";
import { useEffect, useRef, useState } from "react";
import {
  DEFAULT_ELEMENT_WIDTH_PX,
  stubClipboard,
  stubElementSizes,
  stubExecCommandCopy,
  stubMatchMedia,
} from "test/browser.test.helpers";
import { setupUser } from "test/user.test.helpers";

const NARROW_WIDTH_PX = 320;
const WIDE_WIDTH_PX = 900;
const COPIED_TEXT = "copied text";

/** Reads what a responsive component reads: observer entries, and clientWidth/offsetWidth of its own box. */
function WidthProbe({ observeTwice = false }: { observeTwice?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const [observed, setObserved] = useState<number | null>(null);
  const [measured, setMeasured] = useState("");
  const [reports, setReports] = useState(0);
  const [targetIsBox, setTargetIsBox] = useState(false);
  const [observerIsOwn, setObserverIsOwn] = useState(false);
  useEffect(() => {
    const box = ref.current!;
    setMeasured(`${box.clientWidth}/${box.offsetWidth}`);
    const observer = new ResizeObserver((entries, source) => {
      setObserved(entries[0].contentRect.width);
      setTargetIsBox(entries[0].target === box);
      setObserverIsOwn(source === observer);
      setReports((count) => count + 1);
      setMeasured(`${box.clientWidth}/${box.offsetWidth}`);
    });
    observer.observe(box);
    if (observeTwice) observer.observe(box);
    return () => observer.disconnect();
  }, [observeTwice]);
  return (
    <div ref={ref} data-testid="box">
      <span>observed:{observed === null ? "none" : observed}</span>
      <span>measured:{measured}</span>
      <span>reports:{reports}</span>
      <span>target:{String(targetIsBox)}</span>
      <span>observer:{String(observerIsOwn)}</span>
    </div>
  );
}

/** The `ResizeObserver` the shared setup installs, captured before any stub of this file replaces it. */
const ORIGINAL_RESIZE_OBSERVER = window.ResizeObserver;

function MediaProbe() {
  return <span>{window.matchMedia("(max-width: 600px)").matches ? "narrow" : "wide"}</span>;
}

function CopyButtons() {
  return (
    <>
      <button onClick={() => navigator.clipboard.writeText(COPIED_TEXT)}>api copy</button>
      <button onClick={() => copy(COPIED_TEXT)}>library copy</button>
    </>
  );
}

describe("stubMatchMedia", () => {
  it("answers the stubbed value for every query", () => {
    stubMatchMedia(true);
    render(<MediaProbe />);
    expect(screen.getByText("narrow")).toBeInTheDocument();
  });

  it("is gone in the next test: jsdom has no matchMedia of its own", () => {
    console.log(`[browser] matchMedia at the start of the second test: ${typeof window.matchMedia}`);
    expect(window.matchMedia).toBeUndefined();
  });

  it("answers false when the stub says so", () => {
    stubMatchMedia(false);
    render(<MediaProbe />);
    expect(screen.getByText("wide")).toBeInTheDocument();
  });
});

describe("stubElementSizes", () => {
  it("gives every element the default width and records the observed element", () => {
    const sizes = stubElementSizes();
    render(<WidthProbe />);
    expect(screen.getByText(`measured:${DEFAULT_ELEMENT_WIDTH_PX}/${DEFAULT_ELEMENT_WIDTH_PX}`)).toBeInTheDocument();
    expect(sizes.observedCount()).toBe(1);
  });

  it("reports the element's width once when observation starts, with the element and the observer itself", async () => {
    stubElementSizes();
    render(<WidthProbe />);
    expect(await screen.findByText(`observed:${DEFAULT_ELEMENT_WIDTH_PX}`)).toBeInTheDocument();
    expect(screen.getByText("reports:1")).toBeInTheDocument();
    expect(screen.getByText("target:true")).toBeInTheDocument();
    expect(screen.getByText("observer:true")).toBeInTheDocument();
  });

  it("does not report an element twice when it is observed twice", async () => {
    const sizes = stubElementSizes();
    render(<WidthProbe observeTwice />);
    await screen.findByText(`observed:${DEFAULT_ELEMENT_WIDTH_PX}`);
    expect(screen.getByText("reports:1")).toBeInTheDocument();
    expect(sizes.observedCount()).toBe(1);
  });

  it("calls the observer with an entry whose contentRect.width is the new width, and the element reports it", async () => {
    const sizes = stubElementSizes();
    render(<WidthProbe />);
    await screen.findByText(`observed:${DEFAULT_ELEMENT_WIDTH_PX}`);
    sizes.resize(screen.getByTestId("box"), NARROW_WIDTH_PX);
    expect(screen.getByText(`observed:${NARROW_WIDTH_PX}`)).toBeInTheDocument();
    expect(screen.getByText("reports:2")).toBeInTheDocument();
    expect(screen.getByText("target:true")).toBeInTheDocument();
    expect(screen.getByText(`measured:${NARROW_WIDTH_PX}/${NARROW_WIDTH_PX}`)).toBeInTheDocument();
    sizes.resize(screen.getByTestId("box"), WIDE_WIDTH_PX);
    expect(screen.getByText(`observed:${WIDE_WIDTH_PX}`)).toBeInTheDocument();
  });

  it("does not notify an observer of another element", async () => {
    const sizes = stubElementSizes();
    render(<WidthProbe />);
    await screen.findByText(`observed:${DEFAULT_ELEMENT_WIDTH_PX}`);
    const other = document.createElement("div");
    document.body.appendChild(other);
    sizes.resize(other, NARROW_WIDTH_PX);
    expect(screen.getByText(`observed:${DEFAULT_ELEMENT_WIDTH_PX}`)).toBeInTheDocument();
    expect(screen.getByText("reports:1")).toBeInTheDocument();
    // only that element has the new width; every other element keeps the default
    expect(other.offsetWidth).toBe(NARROW_WIDTH_PX);
    expect(screen.getByTestId("box").offsetWidth).toBe(DEFAULT_ELEMENT_WIDTH_PX);
    other.remove();
  });

  it("stops observing after unmount (disconnect removes the element)", () => {
    const sizes = stubElementSizes();
    const view = render(<WidthProbe />);
    expect(sizes.observedCount()).toBe(1);
    view.unmount();
    expect(sizes.observedCount()).toBe(0);
  });

  it("is gone in the next test: the shared setup's no-op observer and jsdom's zero widths are back", () => {
    const box = document.createElement("div");
    console.log(`[browser] offsetWidth/clientWidth at the start of the next test: ${box.offsetWidth}/${box.clientWidth}`);
    expect(box.offsetWidth).toBe(0);
    expect(box.clientWidth).toBe(0);
    expect(window.ResizeObserver).toBe(ORIGINAL_RESIZE_OBSERVER);
  });
});

describe("stubExecCommandCopy", () => {
  it("records the text the copy-to-clipboard library selects and copies", async () => {
    const copies = stubExecCommandCopy();
    const user = setupUser();
    render(<CopyButtons />);
    await user.click(screen.getByRole("button", { name: "library copy" }));
    expect(copies.copied()).toEqual([COPIED_TEXT]);
  });

  it("answers false for a command other than copy and records nothing", () => {
    const copies = stubExecCommandCopy();
    expect(document.execCommand("cut")).toBe(false);
    expect(copies.copied()).toEqual([]);
  });

  it("is gone in the next test: jsdom has no execCommand", () => {
    expect(document.execCommand).toBeUndefined();
  });
});

describe("stubClipboard composed with setupUser", () => {
  it("observes the text written through navigator.clipboard.writeText and reads it back", async () => {
    const user = setupUser();
    const clipboard = stubClipboard();
    render(<CopyButtons />);
    await user.click(screen.getByRole("button", { name: "api copy" }));
    expect(clipboard.writes()).toEqual([COPIED_TEXT]);
    expect(await clipboard.readText()).toBe(COPIED_TEXT);
  });

  it("starts the next test with the original clipboard descriptor (none), before any new setup", () => {
    console.log(`[browser] clipboard descriptor at the start of the second test: ${JSON.stringify(Object.getOwnPropertyDescriptor(navigator, "clipboard"))}`);
    expect(Object.getOwnPropertyDescriptor(navigator, "clipboard")).toBeUndefined();
  });

  it("installs a minimal clipboard when user-event is not used", async () => {
    const clipboard = stubClipboard();
    await navigator.clipboard.writeText(COPIED_TEXT);
    expect(clipboard.writes()).toEqual([COPIED_TEXT]);
    expect(await clipboard.readText()).toBe(COPIED_TEXT);
  });

  it("does not see the copy-to-clipboard library (a different boundary)", async () => {
    const user = setupUser();
    const clipboard = stubClipboard();
    const copies = stubExecCommandCopy();
    render(<CopyButtons />);
    await user.click(screen.getByRole("button", { name: "library copy" }));
    expect(clipboard.writes()).toEqual([]);
    expect(copies.copied()).toEqual([COPIED_TEXT]);
  });
});
