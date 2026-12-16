import userEvent from "@testing-library/user-event";
import { restoreProperty } from "./teardown.test.helpers";

type SetupUserOptions = {
  /** Set when the test uses `jest.useFakeTimers()`: user-event then advances the fake clock between its steps. */
  fakeTimers?: boolean;
};

/**
 * `userEvent.setup()` for a test (P0c §3). With fake timers the clock is wired through `advanceTimers`: without it
 * user-event waits on a clock that never moves (P0b §6; with real timers it needs no such wiring).
 *
 * user-event attaches its own clipboard stub to `navigator` in `setup()` and detaches it only in its `afterAll`. The
 * descriptor of `navigator.clipboard` before the setup (or its absence) is captured here and put back after each test,
 * so every test starts with the original boundary and the next `setupUser()` attaches a fresh stub.
 *
 * Call it before `stubClipboard()` (browser.test.helpers): that helper observes the clipboard that is active then.
 */
export function setupUser(options: SetupUserOptions = {}) {
  restoreProperty(navigator, "clipboard", Object.getOwnPropertyDescriptor(navigator, "clipboard"));
  return userEvent.setup(options.fakeTimers ? { advanceTimers: jest.advanceTimersByTime } : {});
}
