import { act, screen } from "@testing-library/react";
import { renderPage } from "test/pageHarness.test.helpers";
import { registerRestorer, restoreProperty } from "test/teardown.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { AutomatorDemo } from "./AutomatorDemo";

const STEP_MS = 2800;
const BUILD_PROMPT = "Create a simple to-do app with a task table and an add button.";
const REFINE_PROMPT = "Add a status filter so I can focus on pending tasks.";
const PLACEHOLDER = "Your next app starts with an idea.";
const FILTER = "Status: Pending ▾";
const DENTIST = "Book dentist appointment";
const GROCERIES = "Buy groceries";

/** A `prefers-reduced-motion` media query that the test can flip, with the listeners the component registered. */
function stubReducedMotion(initial: boolean, options: { withListeners?: boolean } = {}) {
  const listeners = new Set<() => void>();
  const query: Record<string, unknown> = { matches: initial, media: "(prefers-reduced-motion: reduce)" };
  if (options.withListeners ?? true) {
    query.addEventListener = (_type: string, listener: () => void) => listeners.add(listener);
    query.removeEventListener = (_type: string, listener: () => void) => listeners.delete(listener);
  }
  restoreProperty(window, "matchMedia", Object.getOwnPropertyDescriptor(window, "matchMedia"));
  Object.defineProperty(window, "matchMedia", { configurable: true, writable: true, value: () => query });
  return {
    listenerCount: () => listeners.size,
    change: (matches: boolean) => {
      query.matches = matches;
      act(() => listeners.forEach((listener) => listener()));
    },
  };
}

function useFakeClock() {
  jest.useFakeTimers();
  registerRestorer(() => jest.useRealTimers());
  return (ms: number) => act(() => jest.advanceTimersByTime(ms));
}

const stepButton = (index: number) => screen.getAllByRole("button")[index];
const currentStep = () => screen.getAllByRole("button").findIndex((button) => button.getAttribute("aria-current") === "step");

describe("with the reduced-motion preference", () => {
  it("shows the finished, refined app at once and never plays", () => {
    stubReducedMotion(true);
    const advance = useFakeClock();
    renderPage(<AutomatorDemo />);
    expect(screen.getByText(REFINE_PROMPT)).toBeInTheDocument();
    expect(screen.getByText(FILTER)).toBeInTheDocument();
    expect(currentStep()).toBe(2);
    expect(screen.getByText("Replay")).toBeInTheDocument();
    advance(STEP_MS * 5);
    expect(currentStep()).toBe(2);
  });
});

describe("without the preference", () => {
  it("plays from the empty stage through the build to the refined app, then stops", () => {
    stubReducedMotion(false);
    const advance = useFakeClock();
    renderPage(<AutomatorDemo />);
    expect(screen.getByText(PLACEHOLDER)).toBeInTheDocument();
    expect(screen.getByText(BUILD_PROMPT)).toBeInTheDocument();
    expect(screen.queryByText(GROCERIES)).toBeNull();
    expect(currentStep()).toBe(0);
    expect(screen.getByText("Pause")).toBeInTheDocument();

    advance(STEP_MS - 1);
    expect(currentStep()).toBe(0);
    advance(1);
    expect(currentStep()).toBe(1);
    expect(screen.getByText(GROCERIES)).toBeInTheDocument();
    expect(screen.getByText(BUILD_PROMPT)).toBeInTheDocument();
    expect(screen.queryByText(FILTER)).toBeNull();

    advance(STEP_MS);
    expect(currentStep()).toBe(2);
    expect(screen.getByText(REFINE_PROMPT)).toBeInTheDocument();
    expect(screen.getByText(FILTER)).toBeInTheDocument();
    expect(screen.getByText("Pause")).toBeInTheDocument();

    advance(STEP_MS);
    expect(screen.getByText("Replay")).toBeInTheDocument();
    advance(STEP_MS * 3);
    expect(currentStep()).toBe(2);
  });

  it("labels the three steps and marks the current one", () => {
    stubReducedMotion(false);
    useFakeClock();
    renderPage(<AutomatorDemo />);
    expect(screen.getAllByRole("button").map((button) => button.textContent)).toEqual(["1. Describe", "2. Build", "3. Refine", "Pause"]);
    expect(stepButton(0)).toHaveAttribute("aria-current", "step");
    expect(stepButton(1)).not.toHaveAttribute("aria-current");
  });

  it("jumps to the step that is clicked and stops playing", async () => {
    stubReducedMotion(false);
    const advance = useFakeClock();
    const user = setupUser({ fakeTimers: true });
    renderPage(<AutomatorDemo />);
    await user.click(screen.getByText("3. Refine"));
    expect(currentStep()).toBe(2);
    expect(screen.getByText("Replay")).toBeInTheDocument();
    advance(STEP_MS * 3);
    expect(currentStep()).toBe(2);
    await user.click(screen.getByText("1. Describe"));
    expect(currentStep()).toBe(0);
    advance(STEP_MS * 3);
    expect(currentStep()).toBe(0);
  });

  it("pauses where it is and replays from the first step", async () => {
    stubReducedMotion(false);
    const advance = useFakeClock();
    const user = setupUser({ fakeTimers: true });
    renderPage(<AutomatorDemo />);
    advance(STEP_MS);
    expect(currentStep()).toBe(1);
    await user.click(screen.getByText("Pause"));
    advance(STEP_MS * 3);
    expect(currentStep()).toBe(1);
    expect(screen.getByText("Replay")).toBeInTheDocument();
    await user.click(screen.getByText("Replay"));
    expect(currentStep()).toBe(0);
    expect(screen.getByText("Pause")).toBeInTheDocument();
    advance(STEP_MS);
    expect(currentStep()).toBe(1);
  });

  it("stops playing and shows the refined app when the user turns reduced motion on", () => {
    const media = stubReducedMotion(false);
    const advance = useFakeClock();
    renderPage(<AutomatorDemo />);
    advance(STEP_MS);
    expect(currentStep()).toBe(1);
    media.change(true);
    expect(currentStep()).toBe(2);
    expect(screen.getByText("Replay")).toBeInTheDocument();
    advance(STEP_MS * 3);
    expect(currentStep()).toBe(2);
  });

  it("ignores a change of the preference that does not turn reduced motion on", () => {
    const media = stubReducedMotion(false);
    useFakeClock();
    renderPage(<AutomatorDemo />);
    media.change(false);
    expect(currentStep()).toBe(0);
    expect(screen.getByText("Pause")).toBeInTheDocument();
  });

  it("stops listening and stops its timer when it is removed", () => {
    const media = stubReducedMotion(false);
    const advance = useFakeClock();
    const view = renderPage(<AutomatorDemo />);
    expect(media.listenerCount()).toBe(1);
    expect(jest.getTimerCount()).toBeGreaterThan(0);
    view.unmount();
    expect(media.listenerCount()).toBe(0);
    expect(jest.getTimerCount()).toBe(0);
    expect(() => advance(STEP_MS * 3)).not.toThrow();
  });

  it("works in a browser whose media query cannot be listened to", () => {
    stubReducedMotion(false, { withListeners: false });
    useFakeClock();
    const view = renderPage(<AutomatorDemo />);
    expect(currentStep()).toBe(0);
    expect(() => view.unmount()).not.toThrow();
  });
});

describe("the compact variant", () => {
  it("shows one task row instead of two", () => {
    stubReducedMotion(true);
    useFakeClock();
    renderPage(<AutomatorDemo compact />);
    expect(screen.getByText(GROCERIES)).toBeInTheDocument();
    expect(screen.queryByText(DENTIST)).toBeNull();
  });

  it("shows both task rows by default", () => {
    stubReducedMotion(true);
    useFakeClock();
    renderPage(<AutomatorDemo />);
    expect(screen.getByText(GROCERIES)).toBeInTheDocument();
    expect(screen.getByText(DENTIST)).toBeInTheDocument();
  });

  it("is labelled as an illustration for assistive technology", () => {
    stubReducedMotion(true);
    useFakeClock();
    renderPage(<AutomatorDemo />);
    expect(screen.getByLabelText("Illustrated Automator demo: describe, build, refine")).toBeInTheDocument();
    expect(screen.getByText("Illustrative demo")).toBeInTheDocument();
  });
});
