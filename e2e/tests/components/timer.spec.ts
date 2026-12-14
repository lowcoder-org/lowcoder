import { appDsl, component, eventHandler, setTempState, stackItems, tempState, text } from "../../src/dsl/builders";
import { expect, test } from "../../src/fixtures";
import { openSeededApp } from "../../src/simple-components/seed";

/**
 * S14: `timer`. It runs on wall time, so the test asserts that the display and a text bound to `elapsedTime` change while
 * it runs and hold after Pause, and that the exposed `timerState` and the `start`, `pause` and `resume` events follow the
 * buttons; it asserts no digits.
 */
const TIMER_ID = "e2e-timer";
const STATE_ID = "e2e-state";
const ELAPSED_ID = "e2e-elapsed";
const PAUSED_READ_GAP_MS = 700;
const EVENTS = ["start", "pause", "resume"] as const;
/** What the timer exposes as `timerState`. */
const TIMER_STATE = { started: "started", paused: "paused" } as const;

test.describe("S14 timer", () => {
  test("bound values and events follow the timer while it runs and after Pause", async ({ page, apiUser }) => {
    const dsl = appDsl(
      stackItems([
        component("timer", {
          id: "t1",
          testId: TIMER_ID,
          onEvent: EVENTS.map((event) => eventHandler(event, setTempState("state1", event))),
        }),
        text({ id: "x1", name: "tState", testId: STATE_ID, text: "event={{state1.value}} state={{timer1.timerState}}" }),
        text({ id: "x2", name: "tElapsed", testId: ELAPSED_ID, text: "ms={{timer1.elapsedTime}}" }),
      ]),
      { tempStates: [tempState({ id: "s1", name: "state1", value: "null" })] },
    );
    const { view } = await openSeededApp(page, page.request, { orgId: apiUser.orgId, name: "e2e-s14-timer", dsl });
    const timer = view.byTestId(TIMER_ID);
    const state = view.byTestId(STATE_ID);
    const elapsed = view.byTestId(ELAPSED_ID);
    /** The display is the first line of the component's text (the buttons follow). */
    const display = async (): Promise<string> => ((await timer.innerText()).split("\n")[0] ?? "").trim();
    const expectRunning = async (event: (typeof EVENTS)[number]): Promise<void> => {
      await expect(state, `while it runs: the ${event} event and the state`).toHaveText(`event=${event} state=${TIMER_STATE.started}`);
      const firstDisplay = await display();
      const firstElapsed = await elapsed.innerText();
      await expect.poll(display, { message: "the display changes while the timer runs" }).not.toBe(firstDisplay);
      await expect(elapsed, "the bound elapsed time follows while the timer runs").not.toHaveText(firstElapsed);
    };

    await timer.getByRole("button", { name: "Start" }).click();
    await expectRunning("start");

    await timer.getByRole("button", { name: "Pause" }).click();
    await expect(timer.getByRole("button", { name: "Resume" }), "the Pause button became Resume").toBeVisible();
    await expect(state, "after Pause: the pause event and the state").toHaveText(`event=pause state=${TIMER_STATE.paused}`);
    const pausedRead = await display();
    const pausedElapsed = await elapsed.innerText();
    await page.waitForTimeout(PAUSED_READ_GAP_MS);
    expect(await display(), "the display holds between two reads after Pause").toBe(pausedRead);
    await expect(elapsed, "the bound elapsed time holds after Pause").toHaveText(pausedElapsed);

    await timer.getByRole("button", { name: "Resume" }).click();
    await expectRunning("resume");
  });
});
