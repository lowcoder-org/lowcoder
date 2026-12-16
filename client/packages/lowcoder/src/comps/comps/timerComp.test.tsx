import { act, screen } from "@testing-library/react";
import { sectionNames } from "lowcoder-design";
import { trans } from "i18n";
import { TimerComp } from "comps/comps/timerComp";
import { mountComp, renderCompView, renderPropertyView } from "test/compHarness.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { executeMethodAction, firedEvents, recordedEvents } from "test/displayComps/displayComps.test.helpers";

jest.mock("copy-to-clipboard");

// The view ticks every 18 ms; every advance below is a multiple of that so the displayed value is exact.
const TICK_MS = 18;
const FIFTY_TICKS_MS = 50 * TICK_MS; // 900 ms
const ALL_EVENTS = recordedEvents("start", "pause", "resume", "reset", "countdown");
const display = () => document.body.querySelector("div[class*='sc-']")!.firstChild!.textContent;
const buttonLabelled = (label: string) => screen.getByRole("button", { name: label });
// One act per tick, as in a browser where React renders between two timer callbacks (a single act would batch every tick's
// state update and run the handlers against stale state)
const advance = (ms: number) => {
  for (let elapsed = 0; elapsed < ms; elapsed += TICK_MS) {
    act(() => {
      jest.advanceTimersByTime(Math.min(TICK_MS, ms - elapsed));
    });
  }
};

beforeEach(() => {
  jest.useFakeTimers();
});
afterEach(() => {
  jest.useRealTimers();
});

async function renderTimer(value: object = {}) {
  const user = setupUser({ fakeTimers: true });
  const rendered = await renderCompView(TimerComp, { onEvent: ALL_EVENTS, ...value });
  return { user, rendered };
}

describe("TimerComp as a stopwatch", () => {
  it("shows zero and a Start button before it is started", async () => {
    await renderTimer();
    expect(display()).toBe("00:00:00:000");
    expect(buttonLabelled(trans("timer.start"))).toBeEnabled();
    expect(buttonLabelled(trans("timer.reset"))).toBeEnabled();
  });

  it("starts from the default value, shown as hours:minutes:seconds:milliseconds", async () => {
    await renderTimer({ defaultValue: { defaultValue: "01:02:03:045" } });
    expect(display()).toBe("01:02:03:045");
  });

  it("shows zero for a default value that is not a time", async () => {
    await renderTimer({ defaultValue: { defaultValue: "not a time" } });
    expect(display()).toBe("00:00:00:000");
  });

  it("counts up after Start, labels the button Pause and fires start", async () => {
    const { user } = await renderTimer();

    await user.click(buttonLabelled(trans("timer.start")));
    advance(FIFTY_TICKS_MS);

    expect(display()).toBe("00:00:00:900");
    expect(buttonLabelled(trans("timer.pause"))).toBeInTheDocument();
    expect(firedEvents()).toEqual(["start"]);
  });

  it("counts up from the default value", async () => {
    const { user } = await renderTimer({ defaultValue: { defaultValue: "00:00:10:000" } });

    await user.click(buttonLabelled(trans("timer.start")));
    advance(FIFTY_TICKS_MS);

    expect(display()).toBe("00:00:10:900");
  });

  it("freezes on Pause, labels the button Resume, and continues from where it stopped on Resume", async () => {
    const { user } = await renderTimer();
    await user.click(buttonLabelled(trans("timer.start")));
    advance(FIFTY_TICKS_MS);

    await user.click(buttonLabelled(trans("timer.pause")));
    advance(5000);
    expect(display()).toBe("00:00:00:900");
    expect(buttonLabelled(trans("timer.resume"))).toBeInTheDocument();

    await user.click(buttonLabelled(trans("timer.resume")));
    advance(FIFTY_TICKS_MS);

    expect(display()).toBe("00:00:01:800");
    expect(firedEvents()).toEqual(["start", "pause", "resume"]);
  });

  it("Reset stops the clock, returns to the default value and fires reset", async () => {
    const { user } = await renderTimer({ defaultValue: { defaultValue: "00:00:05:000" } });
    await user.click(buttonLabelled(trans("timer.start")));
    advance(FIFTY_TICKS_MS);

    await user.click(buttonLabelled(trans("timer.reset")));
    advance(5000);

    expect(display()).toBe("00:00:05:000");
    expect(buttonLabelled(trans("timer.start"))).toBeInTheDocument();
    expect(firedEvents()).toEqual(["start", "reset"]);
  });

  it("publishes the state and the elapsed milliseconds as exposed values", async () => {
    const { user, rendered } = await renderTimer();
    expect(rendered.comp().exposingValues.timerState).toBe("stoped");

    await user.click(buttonLabelled(trans("timer.start")));
    advance(FIFTY_TICKS_MS);
    await rendered.settle();

    expect(rendered.comp().exposingValues.timerState).toBe("started");
    expect(rendered.comp().exposingValues.elapsedTime).toBe(FIFTY_TICKS_MS);
  });

  it("hides the buttons when hideButton is on", async () => {
    await renderTimer({ hideButton: true });
    expect(screen.queryByRole("button", { name: trans("timer.start") })).toBeNull();
  });

  it("shows the new default value while it is stopped", async () => {
    const { rendered } = await renderTimer({ defaultValue: { defaultValue: "00:00:01:000" } });
    expect(display()).toBe("00:00:01:000");
    act(() => {
      rendered.comp().children.defaultValue.getView().onChange("00:00:02:000");
    });
    await rendered.settle();
    expect(display()).toBe("00:00:02:000");
  });
});

describe("TimerComp as a countdown", () => {
  const COUNTDOWN = { timerType: "countdown", defaultValue: { defaultValue: "00:00:01:000" } };

  it("counts down from the default value", async () => {
    const { user } = await renderTimer(COUNTDOWN);

    await user.click(buttonLabelled(trans("timer.start")));
    advance(FIFTY_TICKS_MS);

    expect(display()).toBe("00:00:00:100");
  });

  it("stops at zero, fires countdown once and disables Start until it is reset", async () => {
    const { user } = await renderTimer(COUNTDOWN);

    await user.click(buttonLabelled(trans("timer.start")));
    advance(2000);

    expect(display()).toBe("00:00:00:000");
    expect(firedEvents()).toEqual(["start", "countdown"]);
    expect(buttonLabelled(trans("timer.start"))).toBeDisabled();

    await user.click(buttonLabelled(trans("timer.reset")));
    expect(display()).toBe("00:00:01:000");
    expect(buttonLabelled(trans("timer.start"))).toBeEnabled();
  });

  it("resumes counting down from the remaining time", async () => {
    const { user } = await renderTimer(COUNTDOWN);
    await user.click(buttonLabelled(trans("timer.start")));
    advance(FIFTY_TICKS_MS);
    await user.click(buttonLabelled(trans("timer.pause")));
    expect(display()).toBe("00:00:00:100");
    advance(5000); // time passes while it is paused; the remaining time must not

    await user.click(buttonLabelled(trans("timer.resume")));
    advance(2 * TICK_MS);

    expect(display()).toBe("00:00:00:064");
  });
});

describe("TimerComp methods", () => {
  const run = async (rendered: Awaited<ReturnType<typeof renderTimer>>["rendered"], name: string) => {
    rendered.dispatch(executeMethodAction(name));
    await rendered.settle();
    advance(0);
  };
  const stateOf = (rendered: Awaited<ReturnType<typeof renderTimer>>["rendered"]) => rendered.comp().exposingValues.timerState;

  it("start begins only from the stopped state, pause only from started, resume only from paused", async () => {
    const { rendered } = await renderTimer();

    await run(rendered, "pause");
    expect(stateOf(rendered)).toBe("stoped");
    await run(rendered, "resume");
    expect(stateOf(rendered)).toBe("stoped");
    await run(rendered, "start");
    expect(stateOf(rendered)).toBe("started");
    await run(rendered, "start");
    expect(stateOf(rendered)).toBe("started");
    await run(rendered, "pause");
    expect(stateOf(rendered)).toBe("paused");
    await run(rendered, "pause");
    expect(stateOf(rendered)).toBe("paused");
    await run(rendered, "resume");
    expect(stateOf(rendered)).toBe("started");
  });

  it("start/pause toggles through stopped, started, paused and started again", async () => {
    const { rendered } = await renderTimer();

    await run(rendered, "start/pause");
    expect(stateOf(rendered)).toBe("started");
    await run(rendered, "start/pause");
    expect(stateOf(rendered)).toBe("paused");
    await run(rendered, "start/pause");
    expect(stateOf(rendered)).toBe("started");
  });

  it("reset returns a running timer to stopped at the default value", async () => {
    const { rendered } = await renderTimer({ defaultValue: { defaultValue: "00:00:03:000" } });
    await run(rendered, "start");
    advance(FIFTY_TICKS_MS);

    await run(rendered, "reset");

    expect(stateOf(rendered)).toBe("stoped");
    expect(display()).toBe("00:00:03:000");
    expect(firedEvents()).toEqual(["start", "reset"]);
  });
});

describe("TimerComp model and property view", () => {
  it("exposes its default value, elapsed time and state with their defaults", async () => {
    const mounted = await mountComp(TimerComp, {});
    const exposed = mounted.comp().exposingValues;
    expect(exposed.defaultValue).toBe("00:00:00:000");
    expect(exposed.elapsedTime).toBe(0);
    expect(exposed.timerState).toBe("stoped");
    expect((mounted.comp() as unknown as { getMethodConfig(): Array<{ name: string }> }).getMethodConfig().map((method: { name: string }) => method.name)).toEqual([
      "start/pause",
      "reset",
      "start",
      "pause",
      "resume",
    ]);
  });

  it.each([
    { mode: "logic" as const, shown: [sectionNames.basic, sectionNames.interaction], hidden: [sectionNames.style] },
    { mode: "layout" as const, shown: [sectionNames.style, sectionNames.startButtonStyle, sectionNames.resetButtonStyle], hidden: [sectionNames.basic] },
  ])("shows $shown in $mode mode", async ({ mode, shown, hidden }) => {
    jest.useRealTimers();
    await renderPropertyView(TimerComp, {}, { editorModeStatus: mode });
    shown.forEach((name) => expect(screen.getAllByText(name).length).toBeGreaterThan(0));
    hidden.forEach((name) => expect(screen.queryByText(name)).toBeNull());
  });
});
