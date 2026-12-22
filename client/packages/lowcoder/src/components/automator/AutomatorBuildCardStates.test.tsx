import { act, render, screen, within } from "@testing-library/react";
import { trans } from "i18n";
import { registerRestorer, restoreProperty } from "test/teardown.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { automatorActionLabel, AutomatorBuildCard } from "./AutomatorBuildCard";
import { AutomatorStudio } from "./AutomatorStudio.styles";
import { AutomatorTheme } from "./AutomatorTheme";
import type { AutomatorBuildState, AutomatorBuildStep } from "./buildState";
import { renderPage } from "test/pageHarness.test.helpers";

const SECOND_MS = 1000;
const HINT_PERIOD_S = 10;
const BRAND_COLOR = "#c2185b";

function stubFakeClock() {
  jest.useFakeTimers();
  registerRestorer(() => jest.useRealTimers());
}

function buildState(overrides: Partial<AutomatorBuildState> = {}): AutomatorBuildState {
  return { phase: "complete", startedAt: Date.now() - 5 * SECOND_MS, finishedAt: Date.now(), recipe: [], steps: [], ...overrides };
}

const done = (action: string, name?: string): AutomatorBuildStep => ({ action, name, status: "done" });
const failed = (action: string, error: string, name?: string): AutomatorBuildStep => ({ action, name, status: "error", error });

function renderCard(build: AutomatorBuildState, props: { autoScroll?: boolean } = {}) {
  const onPreview = jest.fn();
  const onRecipe = jest.fn();
  const view = render(<AutomatorBuildCard build={build} onPreview={onPreview} onRecipe={onRecipe} autoScroll={false} {...props} />);
  return { onPreview, onRecipe, ...view };
}

const stepTexts = () => Array.from(document.querySelectorAll(".build-steps li")).map((item) => item.textContent);

describe("automatorActionLabel", () => {
  it.each([
    ["place_component", "place"],
    ["nest_component", "nest"],
    ["move_component", "move"],
    ["resize_component", "resize"],
    ["delete_component", "remove"],
    ["delete_query", "removeQuery"],
    ["rename_component", "rename"],
    ["set_properties", "properties"],
    ["set_style", "style"],
    ["set_theme", "theme"],
    ["set_app_metadata", "metadata"],
    ["set_canvas_setting", "canvas"],
    ["set_global_css", "css"],
    ["set_global_javascript", "javascript"],
    ["add_event_handler", "event"],
    ["publish_app", "publish"],
    ["align_component", "align"],
  ])("labels %s with its own wording", (action, key) => {
    const label = automatorActionLabel(action);
    expect(label).toBe(trans(`automator.build.actions.${key}` as any));
    expect(label).not.toBe(trans("automator.build.actions.change"));
  });

  it("gives every known action a different label", () => {
    const actions = ["place_component", "nest_component", "move_component", "resize_component", "delete_component", "delete_query",
      "rename_component", "set_properties", "set_style", "set_theme", "set_app_metadata", "set_canvas_setting", "set_global_css",
      "set_global_javascript", "add_event_handler", "publish_app", "align_component"];
    expect(new Set(actions.map(automatorActionLabel)).size).toBe(actions.length);
  });

  it.each(["", "explode", "PLACE_COMPONENT"])("falls back to the generic wording for %p", (action) => {
    expect(automatorActionLabel(action)).toBe(trans("automator.build.actions.change"));
  });
});

describe("while the build is planning", () => {
  it.each([
    [0, "planningHint"],
    [HINT_PERIOD_S - 1, "planningHint"],
    [HINT_PERIOD_S, "recipeHint"],
    [2 * HINT_PERIOD_S, "javascriptHint"],
    [3 * HINT_PERIOD_S, "planningHint"],
  ])("after %i seconds it shows %s", (seconds, hint) => {
    stubFakeClock();
    renderCard(buildState({ phase: "planning", finishedAt: undefined, startedAt: Date.now() - seconds * SECOND_MS }));
    expect(screen.getByText(trans(`automator.build.${hint}` as any))).toBeInTheDocument();
    expect(screen.getByText(trans("automator.build.elapsed", { seconds }))).toBeInTheDocument();
  });

  it("announces itself as busy and keeps the clock running", () => {
    stubFakeClock();
    renderCard(buildState({ phase: "planning", finishedAt: undefined, startedAt: Date.now() }));
    expect(screen.getByLabelText(trans("automator.build.planningTitle"))).toHaveAttribute("aria-busy", "true");
    expect(screen.getByText(trans("automator.build.elapsed", { seconds: 0 }))).toBeInTheDocument();
    act(() => { jest.advanceTimersByTime(3 * SECOND_MS); });
    expect(screen.getByText(trans("automator.build.elapsed", { seconds: 3 }))).toBeInTheDocument();
    expect(screen.getByText(trans("automator.build.liveNote"))).toBeInTheDocument();
  });

  it("stops the clock when the card goes away", () => {
    stubFakeClock();
    const { unmount } = renderCard(buildState({ phase: "planning", finishedAt: undefined }));
    expect(jest.getTimerCount()).toBeGreaterThan(0);
    unmount();
    expect(jest.getTimerCount()).toBe(0);
  });
});

describe("while changes are applied", () => {
  const recipe = [{ action: "place_component" }, { action: "set_properties" }, { action: "set_style" }];
  const applying = (overrides: Partial<AutomatorBuildState> = {}) =>
    buildState({ phase: "applying", finishedAt: undefined, recipe, ...overrides });

  it("names the current action with its component", () => {
    renderCard(applying({ current: { action: "place_component", component_name: "title1" } }));
    expect(screen.getByText(`${trans("automator.build.actions.place")} · title1`)).toBeInTheDocument();
  });

  it("names the current action alone when it has no component", () => {
    renderCard(applying({ current: { action: "set_theme" } }));
    expect(screen.getByText(trans("automator.build.actions.theme"))).toBeInTheDocument();
  });

  it("says the canvas is updating when nothing is running at the moment", () => {
    renderCard(applying({ current: undefined }));
    expect(screen.getByText(trans("automator.build.settling"))).toBeInTheDocument();
  });

  it.each([
    [1, "33"],
    [2, "67"],
  ])("reports %i of 3 processed actions as the rounded percentage %s", (processed, percent) => {
    renderCard(applying({ steps: recipe.slice(0, processed).map(({ action }) => done(action)) }));
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", percent);
    expect(screen.getByText(trans("automator.build.progress", { done: processed, total: 3 }))).toBeInTheDocument();
  });

  it("shows no progress for an empty recipe instead of dividing by zero", () => {
    renderCard(applying({ recipe: [], steps: [] }));
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "0");
  });

  it("lists only the last three processed steps, and no finish buttons", () => {
    renderCard(applying({ recipe: [...recipe, { action: "move_component" }], steps: [done("place_component", "a"), done("set_properties", "b"), done("set_style", "c"), failed("move_component", "boom", "d")] }));
    expect(stepTexts()).toEqual([
      `${trans("automator.build.actions.properties")} · b`,
      `${trans("automator.build.actions.style")} · c`,
      `${trans("automator.build.actions.move")} · d — boom`,
    ]);
    expect(screen.queryByRole("button")).toBeNull();
  });
});

describe("when the build has finished", () => {
  it.each([
    ["complete", "automator.build.completeDescription", { succeeded: 2, failed: 0, total: 2 }],
    ["partial", "automator.build.partialDescription", { succeeded: 1, failed: 1, total: 2 }],
    ["failed", "automator.build.failedDescription", { succeeded: 0, failed: 2, total: 2 }],
  ] as const)("describes a %s build with the real counts", (phase, key, counts) => {
    const steps = [
      counts.succeeded >= 1 ? done("place_component") : failed("place_component", "x"),
      counts.succeeded === 2 ? done("set_properties") : failed("set_properties", "y"),
    ];
    renderCard(buildState({ phase, steps, recipe: [{ action: "place_component" }, { action: "set_properties" }] }));
    expect(screen.getByText(trans(key as any, counts))).toBeInTheDocument();
    expect(screen.getByLabelText(trans(`automator.build.${phase}Title` as any))).toHaveAttribute("aria-busy", "false");
  });

  it("lists every error before the last three successes, with name and message", () => {
    const steps = [
      done("place_component", "a"), done("set_properties", "b"), failed("set_style", "bad style", "c"),
      done("move_component", "d"), done("resize_component", "e"), failed("delete_query", "no such query"),
    ];
    renderCard(buildState({ phase: "partial", steps, recipe: steps.map(({ action }) => ({ action })) }));
    expect(stepTexts()).toEqual([
      `${trans("automator.build.actions.style")} · c — bad style`,
      `${trans("automator.build.actions.removeQuery")} — no such query`,
      `${trans("automator.build.actions.properties")} · b`,
      `${trans("automator.build.actions.move")} · d`,
      `${trans("automator.build.actions.resize")} · e`,
    ]);
  });

  it("marks failed steps and leaves successful ones unmarked", () => {
    renderCard(buildState({ phase: "partial", steps: [done("place_component", "a"), failed("set_style", "bad")], recipe: [{ action: "x" }, { action: "y" }] }));
    const items = Array.from(document.querySelectorAll(".build-steps li"));
    expect(items.map((item) => item.classList.contains("build-error"))).toEqual([true, false]);
  });

  it("shows no step list when nothing was processed", () => {
    renderCard(buildState({ phase: "failed", steps: [], recipe: [{ action: "place_component" }] }));
    expect(document.querySelector(".build-steps")).toBeNull();
  });

  it("offers the preview only after at least one action succeeded", () => {
    const { rerender, onPreview } = renderCard(buildState({ phase: "failed", steps: [failed("place_component", "x")], recipe: [{ action: "place_component" }] }));
    expect(screen.queryByRole("button", { name: trans("automator.build.preview") })).toBeNull();
    rerender(<AutomatorBuildCard build={buildState({ phase: "partial", steps: [done("place_component"), failed("set_style", "x")], recipe: [{ action: "a" }, { action: "b" }] })} onPreview={onPreview} onRecipe={jest.fn()} autoScroll={false} />);
    expect(screen.getByRole("button", { name: trans("automator.build.preview") })).toBeInTheDocument();
  });

  it("offers the recipe only when there is one", async () => {
    const user = setupUser();
    const { onRecipe, rerender } = renderCard(buildState({ steps: [done("place_component")], recipe: [] }));
    expect(screen.queryByRole("button", { name: trans("automator.build.recipe") })).toBeNull();
    rerender(<AutomatorBuildCard build={buildState({ steps: [done("place_component")], recipe: [{ action: "place_component" }] })} onPreview={jest.fn()} onRecipe={onRecipe} autoScroll={false} />);
    await user.click(screen.getByRole("button", { name: trans("automator.build.recipe") }));
    expect(onRecipe).toHaveBeenCalledTimes(1);
  });

  it("freezes the elapsed time at the finish", () => {
    stubFakeClock();
    renderCard(buildState({ startedAt: Date.now() - 42 * SECOND_MS, finishedAt: Date.now() - 12 * SECOND_MS }));
    expect(screen.getByText(trans("automator.build.elapsed", { seconds: 30 }))).toBeInTheDocument();
    expect(jest.getTimerCount()).toBe(0);
  });

  it("never shows a negative elapsed time when the clocks disagree", () => {
    renderCard(buildState({ startedAt: Date.now() + 60 * SECOND_MS, finishedAt: Date.now() }));
    expect(screen.getByText(trans("automator.build.elapsed", { seconds: 0 }))).toBeInTheDocument();
  });
});

describe("scrolling the card into view", () => {
  function stubScrollIntoView() {
    const scroll = jest.fn();
    restoreProperty(Element.prototype, "scrollIntoView", Object.getOwnPropertyDescriptor(Element.prototype, "scrollIntoView"));
    Object.defineProperty(Element.prototype, "scrollIntoView", { configurable: true, writable: true, value: scroll });
    return scroll;
  }

  /** A frame queue the test controls: frames run only on `flush`, and a cancelled frame never runs. */
  function stubAnimationFrames() {
    const queue = new Map<number, FrameRequestCallback>();
    const cancelled: number[] = [];
    let nextId = 1;
    restoreProperty(window, "requestAnimationFrame", Object.getOwnPropertyDescriptor(window, "requestAnimationFrame"));
    restoreProperty(window, "cancelAnimationFrame", Object.getOwnPropertyDescriptor(window, "cancelAnimationFrame"));
    Object.defineProperty(window, "requestAnimationFrame", {
      configurable: true, writable: true,
      value: (callback: FrameRequestCallback) => { queue.set(nextId, callback); return nextId++; },
    });
    Object.defineProperty(window, "cancelAnimationFrame", {
      configurable: true, writable: true,
      value: (id: number) => { cancelled.push(id); queue.delete(id); },
    });
    return {
      pending: () => queue.size,
      cancelled: () => [...cancelled],
      flush: () => act(() => { const due = [...queue.values()]; queue.clear(); due.forEach((callback) => callback(0)); }),
    };
  }

  it("asks for a frame on the first render and scrolls to the nearest edge when it runs", () => {
    const scroll = stubScrollIntoView();
    const frames = stubAnimationFrames();
    renderCard(buildState({ phase: "planning", finishedAt: undefined }), { autoScroll: true });
    expect(frames.pending()).toBe(1);
    expect(scroll).not.toHaveBeenCalled();
    frames.flush();
    expect(scroll).toHaveBeenCalledTimes(1);
    expect(scroll).toHaveBeenCalledWith({ block: "nearest" });
  });

  it("scrolls again only when the phase changes", () => {
    const scroll = stubScrollIntoView();
    const frames = stubAnimationFrames();
    const { rerender, onPreview } = renderCard(buildState({ phase: "planning", finishedAt: undefined }), { autoScroll: true });
    frames.flush();
    rerender(<AutomatorBuildCard build={buildState({ phase: "planning", finishedAt: undefined })} onPreview={onPreview} onRecipe={jest.fn()} />);
    expect(frames.pending()).toBe(0);
    rerender(<AutomatorBuildCard build={buildState({ phase: "applying", finishedAt: undefined })} onPreview={onPreview} onRecipe={jest.fn()} />);
    expect(frames.pending()).toBe(1);
    frames.flush();
    expect(scroll).toHaveBeenCalledTimes(2);
  });

  it("does not ask for a frame when told not to scroll", () => {
    const scroll = stubScrollIntoView();
    const frames = stubAnimationFrames();
    renderCard(buildState({ phase: "planning", finishedAt: undefined }), { autoScroll: false });
    expect(frames.pending()).toBe(0);
    frames.flush();
    expect(scroll).not.toHaveBeenCalled();
  });

  it("cancels the pending frame when the card goes away first", () => {
    const scroll = stubScrollIntoView();
    const frames = stubAnimationFrames();
    const { unmount } = renderCard(buildState({ phase: "planning", finishedAt: undefined }), { autoScroll: true });
    expect(frames.pending()).toBe(1);
    unmount();
    expect(frames.cancelled()).toHaveLength(1);
    expect(frames.pending()).toBe(0);
    frames.flush();
    expect(scroll).not.toHaveBeenCalled();
  });

  it("copes with a browser without scrollIntoView", () => {
    restoreProperty(Element.prototype, "scrollIntoView", Object.getOwnPropertyDescriptor(Element.prototype, "scrollIntoView"));
    Object.defineProperty(Element.prototype, "scrollIntoView", { configurable: true, writable: true, value: undefined });
    const frames = stubAnimationFrames();
    renderCard(buildState({ phase: "planning", finishedAt: undefined }), { autoScroll: true });
    expect(frames.pending()).toBe(1);
    frames.flush();
    expect(screen.getByLabelText(trans("automator.build.planningTitle"))).toBeInTheDocument();
  });
});

describe("AutomatorStudio styles", () => {
  it("renders its content and takes the accent colour from the Automator theme", () => {
    renderPage(
      <AutomatorTheme>
        <AutomatorStudio><span>studio content</span></AutomatorStudio>
      </AutomatorTheme>,
      { preloadedState: { ui: { enterprise: { globalBranding: { config_set: { mainBrandingColor: BRAND_COLOR } } } } } as any }
    );
    const studio = screen.getByText("studio content").parentElement as HTMLElement;
    const rules = Array.from(document.querySelectorAll("style")).map((style) => style.textContent ?? "").join("\n").toLowerCase();
    const generatedClass = studio.className.split(" ").pop()!;
    expect(within(studio).getByText("studio content")).toBeInTheDocument();
    // the rule of THIS studio's class carries the branding colour
    expect(rules).toContain(`.${generatedClass.toLowerCase()} .studio-new-build{color:${BRAND_COLOR}`);
  });
});
