import { applyAutomatorRecipe, AutomatorBuildState, AutomatorBuildStep } from "./buildState";
import { readAutomatorBuildReport, readAutomatorBuildResult, withAutomatorBuildResult } from "./buildMessage";
import type { ChatMessage } from "comps/comps/chatComp/types/chatTypes";
import { registerRestorer } from "test/teardown.test.helpers";

const APP_ID = "app-1";
const OTHER_APP_ID = "app-2";
const TOOL_NAME = "execute_automator_actions";
const SETTLE_DEFAULT_MS = 500;
const STARTED = 1000;
const FINISHED = 2000;

const noGuard = () => {};
const noProgress = jest.fn();

function toolMessage(parts: ChatMessage["content"], role: ChatMessage["role"] = "assistant"): ChatMessage {
  return { id: "m1", role, content: parts, createdAt: new Date(0) };
}

function toolCall(toolCallId: string, toolName: string, args: unknown, result?: unknown) {
  return { type: "tool-call" as const, toolCallId, toolName, args: args as any, ...(result !== undefined && { result }) };
}

function report(overrides: Record<string, unknown> = {}) {
  return { automatorBuild: { version: 1, applicationId: APP_ID, phase: "complete", startedAt: STARTED, finishedAt: FINISHED, steps: [], ...overrides } };
}

describe("applyAutomatorRecipe", () => {
  beforeEach(() => noProgress.mockClear());

  it("waits the default settle time between steps only, so editor changes reach the next snapshot", async () => {
    jest.useFakeTimers();
    registerRestorer(() => jest.useRealTimers());
    const execute = jest.fn().mockResolvedValue(undefined);
    const run = applyAutomatorRecipe([{ action: "a" }, { action: "b" }], execute, noGuard, noProgress);
    await jest.advanceTimersByTimeAsync(0);
    expect(execute).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(SETTLE_DEFAULT_MS - 1);
    expect(execute).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(1);
    expect(execute).toHaveBeenCalledTimes(2);
    const steps = await run;
    expect(steps.map(step => step.status)).toEqual(["done", "done"]);
  });

  it("does not settle after the last step", async () => {
    const settle = jest.fn().mockResolvedValue(undefined);
    await applyAutomatorRecipe([{ action: "only" }], jest.fn().mockResolvedValue(undefined), noGuard, noProgress, settle);
    expect(settle).not.toHaveBeenCalled();
  });

  it("returns no steps and never guards for an empty recipe", async () => {
    const guard = jest.fn();
    const steps = await applyAutomatorRecipe([], jest.fn(), guard, noProgress, jest.fn());
    expect(steps).toEqual([]);
    expect(guard).not.toHaveBeenCalled();
    expect(noProgress).not.toHaveBeenCalled();
  });

  it("treats a falsy recipe item as an empty action and records it as a step without name", async () => {
    const execute = jest.fn().mockResolvedValue(undefined);
    const steps = await applyAutomatorRecipe([null as any], execute, noGuard, noProgress, jest.fn());
    expect(execute).toHaveBeenCalledWith({}, expect.any(Function));
    expect(steps).toEqual([{ action: undefined, name: undefined, status: "done" }]);
  });

  it("names a step after the component, or after the query when there is no component", async () => {
    const steps = await applyAutomatorRecipe(
      [{ action: "set_properties", component_name: "title1", query_name: "ignored" }, { action: "delete_query", query_name: "query1" }],
      jest.fn().mockResolvedValue(undefined), noGuard, noProgress, jest.fn().mockResolvedValue(undefined),
    );
    expect(steps.map(step => step.name)).toEqual(["title1", "query1"]);
  });

  it.each([
    ["a thrown string", "plain failure", "plain failure"],
    ["a thrown Error", new Error("error message"), "error message"],
    ["a thrown Error without a message", new Error(""), "Error"],
    ["a thrown null", null, "null"],
    ["a thrown number", 7, "7"],
  ])("records %s as the step error", async (_label, thrown, expected) => {
    const steps = await applyAutomatorRecipe([{ action: "x" }], async () => { throw thrown; }, noGuard, noProgress, jest.fn());
    expect(steps).toEqual([{ action: "x", name: undefined, status: "error", error: expected }]);
  });

  it("keeps an empty reported error as an error", async () => {
    const steps = await applyAutomatorRecipe([{ action: "x" }], async (_action, fail) => { fail(""); }, noGuard, noProgress, jest.fn());
    expect(steps[0]).toMatchObject({ status: "error", error: "" });
  });

  it("uses the last reported error when an executor reports more than once", async () => {
    const steps = await applyAutomatorRecipe([{ action: "x" }], async (_action, fail) => { fail("first"); fail("second"); }, noGuard, noProgress, jest.fn());
    expect(steps[0].error).toBe("second");
  });

  it("continues with the next action after a failure", async () => {
    const execute = jest.fn(async (action: any) => { if (action.action === "bad") throw new Error("nope"); });
    const steps = await applyAutomatorRecipe([{ action: "bad" }, { action: "good" }], execute, noGuard, noProgress, jest.fn().mockResolvedValue(undefined));
    expect(execute).toHaveBeenCalledTimes(2);
    expect(steps.map(step => step.status)).toEqual(["error", "done"]);
  });

  it("hands progress listeners a copy, so later steps do not change what they already received", async () => {
    const received: AutomatorBuildStep[][] = [];
    await applyAutomatorRecipe([{ action: "a" }, { action: "b" }], jest.fn().mockResolvedValue(undefined), noGuard,
      steps => { received.push(steps); }, jest.fn().mockResolvedValue(undefined));
    expect(received.map(steps => steps.map(step => step.action))).toEqual([[], ["a"], ["a"], ["a", "b"]]);
    expect(new Set(received).size).toBe(received.length);
  });

  it("does not run the action when the guard throws, and propagates the guard error", async () => {
    const execute = jest.fn();
    await expect(applyAutomatorRecipe([{ action: "a" }], execute, () => { throw new Error("access lost"); }, noProgress, jest.fn()))
      .rejects.toThrow("access lost");
    expect(execute).not.toHaveBeenCalled();
  });
});

describe("withAutomatorBuildResult", () => {
  const build: AutomatorBuildState = {
    phase: "complete", startedAt: STARTED, finishedAt: FINISHED,
    recipe: [{ action: "a" }], steps: [{ action: "a", status: "done" }], current: { action: "a" },
  };

  it("attaches the report, without recipe and current, to the first automator tool call only", () => {
    const message = toolMessage([
      { type: "text", text: "hello" },
      toolCall("t0", "other_tool", {}),
      toolCall("t1", TOOL_NAME, { actions: [] }),
      toolCall("t2", TOOL_NAME, { actions: [] }),
    ]);
    const stored = withAutomatorBuildResult(message, build, APP_ID);
    expect(stored.content[0]).toEqual({ type: "text", text: "hello" });
    expect((stored.content[1] as any).result).toBeUndefined();
    expect((stored.content[2] as any).result).toEqual({
      automatorBuild: { version: 1, applicationId: APP_ID, phase: "complete", startedAt: STARTED, finishedAt: FINISHED, steps: build.steps },
    });
    expect((stored.content[3] as any).result).toBeUndefined();
    expect(message.content[2]).not.toHaveProperty("result");
    expect(message.content).toHaveLength(4);
  });

  it("leaves a message without an automator tool call as it was", () => {
    const message = toolMessage([{ type: "text", text: "no tools" }]);
    const baseline = JSON.parse(JSON.stringify(message.content));
    expect(withAutomatorBuildResult(message, build, APP_ID).content).toEqual(baseline);
    expect(message.content).toEqual(baseline);
  });
});

describe("readAutomatorBuildResult", () => {
  const recipe = [{ action: "place_component", component_name: "t" }];

  it("returns nothing without a message or for a user message", () => {
    expect(readAutomatorBuildResult(undefined, APP_ID)).toBeUndefined();
    expect(readAutomatorBuildResult(toolMessage([toolCall("t", TOOL_NAME, { actions: recipe }, report())], "user"), APP_ID)).toBeUndefined();
  });

  it("returns nothing for an assistant message without the automator tool call", () => {
    expect(readAutomatorBuildResult(toolMessage([{ type: "text", text: "x" }, toolCall("t", "other", {}, report())]), APP_ID)).toBeUndefined();
  });

  it("restores the stored report together with the recipe taken from the tool call arguments", () => {
    const message = toolMessage([toolCall("t", TOOL_NAME, { actions: recipe }, report({ steps: [{ action: "place_component", status: "done" }] }))]);
    expect(readAutomatorBuildResult(message, APP_ID)).toEqual({
      phase: "complete", startedAt: STARTED, finishedAt: FINISHED, steps: [{ action: "place_component", status: "done" }], recipe,
    });
  });

  it("uses an empty recipe when the arguments have no actions array", () => {
    const message = toolMessage([toolCall("t", TOOL_NAME, { actions: "nope" }, report())]);
    expect(readAutomatorBuildResult(message, APP_ID)?.recipe).toEqual([]);
  });

  it("round-trips through withAutomatorBuildResult", () => {
    const message = toolMessage([toolCall("t", TOOL_NAME, { actions: recipe })]);
    const build: AutomatorBuildState = { phase: "partial", startedAt: STARTED, finishedAt: FINISHED, recipe, steps: [{ action: "place_component", status: "error", error: "bad" }] };
    expect(readAutomatorBuildResult(withAutomatorBuildResult(message, build, APP_ID), APP_ID)).toEqual(build);
  });
});

describe("readAutomatorBuildReport", () => {
  it.each([
    ["no result", undefined],
    ["a result without a report", {}],
    ["another version", report({ version: 2 })],
    ["a report of another app", report({ applicationId: OTHER_APP_ID })],
    ["steps that are not a list", report({ steps: {} })],
    ["an unknown phase", report({ phase: "applying" })],
    ["a missing start time", report({ startedAt: undefined })],
    ["a non-finite start time", report({ startedAt: Infinity })],
    ["a missing finish time", report({ finishedAt: undefined })],
    ["a non-finite finish time", report({ finishedAt: NaN })],
  ])("rejects %s", (_label, result) => {
    expect(readAutomatorBuildReport(result, [], APP_ID)).toBeUndefined();
  });

  it.each(["complete", "partial", "failed"])("accepts the %s phase", phase => {
    expect(readAutomatorBuildReport(report({ phase }), [], APP_ID)?.phase).toBe(phase);
  });

  it("accepts a start time of zero", () => {
    expect(readAutomatorBuildReport(report({ startedAt: 0 }), [], APP_ID)?.startedAt).toBe(0);
  });
});
