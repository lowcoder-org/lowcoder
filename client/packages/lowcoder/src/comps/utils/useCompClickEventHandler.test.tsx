import { act, fireEvent, render, screen } from "@testing-library/react";
import { ClickEventType, useCompClickEventHandler } from "./useCompClickEventHandler";

const DOUBLE_CLICK_THRESHOLD_MS = 300;

function Target({ onEvent }: { onEvent: (event: ClickEventType) => void }) {
  const handleClick = useCompClickEventHandler({ onEvent });
  return <button onClick={handleClick}>target</button>;
}

describe("useCompClickEventHandler", () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  const click = () => fireEvent.click(screen.getByText("target"));
  const wait = (ms: number) =>
    act(() => {
      jest.advanceTimersByTime(ms);
    });

  it("reports a single click once the double click window has passed", () => {
    const onEvent = jest.fn();
    render(<Target onEvent={onEvent} />);

    click();
    wait(DOUBLE_CLICK_THRESHOLD_MS - 1);
    expect(onEvent).not.toHaveBeenCalled();
    wait(1);

    expect(onEvent).toHaveBeenCalledTimes(1);
    expect(onEvent).toHaveBeenCalledWith(ClickEventType.CLICK);
  });

  it("reports a second click inside the window as a double click and drops the pending single click", () => {
    const onEvent = jest.fn();
    render(<Target onEvent={onEvent} />);

    click();
    wait(100);
    click();
    wait(DOUBLE_CLICK_THRESHOLD_MS * 2);

    expect(onEvent).toHaveBeenCalledTimes(1);
    expect(onEvent).toHaveBeenCalledWith(ClickEventType.DOUBLE_CLICK);
  });

  it("two clicks exactly one window apart are two single clicks (the window is exclusive)", () => {
    const onEvent = jest.fn();
    render(<Target onEvent={onEvent} />);

    click();
    wait(DOUBLE_CLICK_THRESHOLD_MS);
    click();
    wait(DOUBLE_CLICK_THRESHOLD_MS);

    expect(onEvent.mock.calls).toEqual([[ClickEventType.CLICK], [ClickEventType.CLICK]]);
  });

  it("does not report a pending click after the component went away", () => {
    const onEvent = jest.fn();
    const { unmount } = render(<Target onEvent={onEvent} />);

    click();
    unmount();
    wait(DOUBLE_CLICK_THRESHOLD_MS * 2);

    expect(onEvent).not.toHaveBeenCalled();
  });

  it("reports to the newest handler", () => {
    const first = jest.fn();
    const second = jest.fn();
    const { rerender } = render(<Target onEvent={first} />);

    rerender(<Target onEvent={second} />);
    click();
    wait(DOUBLE_CLICK_THRESHOLD_MS);

    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledWith(ClickEventType.CLICK);
  });

  it("goes away cleanly when it was never clicked", () => {
    const onEvent = jest.fn();
    const { unmount } = render(<Target onEvent={onEvent} />);

    expect(() => unmount()).not.toThrow();
    wait(DOUBLE_CLICK_THRESHOLD_MS * 2);

    expect(onEvent).not.toHaveBeenCalled();
  });
});
