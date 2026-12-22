import { cancelIdleCallback, requestIdleCallback } from "util/scheduleUtils";
import { restoreProperty } from "test/teardown.test.helpers";

const FALLBACK_DELAY_MS = 1;
const IDLE_BUDGET_MS = 50;

function setWindowMember(name: "requestIdleCallback" | "cancelIdleCallback", value: unknown) {
  restoreProperty(window, name, Object.getOwnPropertyDescriptor(window, name));
  Object.defineProperty(window, name, { configurable: true, writable: true, value });
}

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

describe("without the browser's idle callback API (jsdom has none)", () => {
  it("runs the handler on a timer, after 1 ms by default", () => {
    const handler = jest.fn();
    requestIdleCallback(handler);
    expect(handler).not.toHaveBeenCalled();
    jest.advanceTimersByTime(FALLBACK_DELAY_MS);
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it("uses the timeout option as the delay", () => {
    const handler = jest.fn();
    requestIdleCallback(handler, { timeout: 300 });
    jest.advanceTimersByTime(299);
    expect(handler).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1);
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it("falls back to 1 ms for a zero timeout", () => {
    const handler = jest.fn();
    requestIdleCallback(handler, { timeout: 0 });
    jest.advanceTimersByTime(FALLBACK_DELAY_MS);
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it("hands over a deadline that did not time out and shrinks from 50 ms to 0 as time passes", () => {
    let deadline: IdleDeadline | undefined;
    requestIdleCallback((d) => {
      deadline = d;
    }, { timeout: 10 });
    jest.advanceTimersByTime(10);
    expect(deadline?.didTimeout).toBe(false);
    // `performance.now` is faked together with the timers: 10 ms passed since the request
    expect(deadline?.timeRemaining()).toBeCloseTo(IDLE_BUDGET_MS - 10, 5);
    jest.advanceTimersByTime(IDLE_BUDGET_MS * 2);
    expect(deadline?.timeRemaining()).toBe(0);
  });

  it("returns a handle that cancelIdleCallback uses to cancel the run", () => {
    const handler = jest.fn();
    const handle = requestIdleCallback(handler, { timeout: 100 });
    cancelIdleCallback(handle);
    jest.advanceTimersByTime(1000);
    expect(handler).not.toHaveBeenCalled();
  });
});

describe("with the browser's idle callback API", () => {
  it("delegates request and cancel, passing the options through", () => {
    const request = jest.fn(() => 42);
    const cancel = jest.fn();
    setWindowMember("requestIdleCallback", request);
    setWindowMember("cancelIdleCallback", cancel);
    const handler = jest.fn();
    const options = { timeout: 5 };
    expect(requestIdleCallback(handler, options)).toBe(42);
    expect(request).toHaveBeenCalledWith(handler, options);
    cancelIdleCallback(42);
    expect(cancel).toHaveBeenCalledWith(42);
    jest.advanceTimersByTime(1000);
    expect(handler).not.toHaveBeenCalled(); // no timer was involved
  });
});
