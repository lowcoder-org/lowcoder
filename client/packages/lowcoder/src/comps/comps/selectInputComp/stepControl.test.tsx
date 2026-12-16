import { act, waitFor } from "@testing-library/react";
import { customAction } from "lowcoder-core";
import { StepComp } from "./stepControl";
import { evalAndReduceWithExposing } from "comps/utils";
import { mountComp, renderCompView } from "test/compHarness.test.helpers";
import { stubElementSizes, stubMatchMedia } from "test/browser.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { createEventRecorder, manualOptions } from "test/inputComps/selectInput.test.helpers";

const RECORDER = "__stepControlTestRecord";
const STEPS = manualOptions([
  { value: "1", label: "Plan", subTitle: "first", description: "make a plan" },
  { value: "2", label: "Build", subTitle: "second", description: "build it" },
  { value: "3", label: "Ship", subTitle: "third", description: "ship it", disabled: "true" },
  { value: "4", label: "Secret", hidden: "true" },
]);
const PERCENT = 40;
const execute = (methodName: string, ...params: any[]) => customAction({ type: "execute", methodName, params }, false);
const exposedOf = (rendered: { comp: () => any }) => rendered.comp().exposingValues as any;

const titles = () => Array.from(document.querySelectorAll(".ant-steps-item-title")).map((t) => t.firstChild?.textContent);
const currentTitle = () => document.querySelector(".ant-steps-item-process .ant-steps-item-title")?.firstChild?.textContent;
const stepNode = (title: string) =>
  Array.from(document.querySelectorAll(".ant-steps-item")).find((item) => item.querySelector(".ant-steps-item-title")?.firstChild?.textContent === title)!;
const clickStep = async (user: ReturnType<typeof setupUser>, title: string) =>
  user.click(stepNode(title).querySelector(".ant-steps-item-container") as HTMLElement);

beforeEach(() => {
  // the scroll area of the steps measures its content
  stubElementSizes();
  stubMatchMedia(false);
});

describe("StepComp current step", () => {
  it("lists the visible options and marks the one whose value matches as current", async () => {
    await renderCompView(StepComp, { options: STEPS, value: "2" });
    expect(titles()).toEqual(["Plan", "Build", "Ship"]);
    expect(currentTitle()).toBe("Build");
  });

  it("falls back to the offset from the initial value when no option carries a numeric value", async () => {
    await renderCompView(StepComp, {
      options: manualOptions([{ value: "x", label: "One" }, { value: "y", label: "Two" }, { value: "z", label: "Three" }]),
      value: "3",
    });
    expect(currentTitle()).toBe("Three");
  });

  it.each([
    ["a value beyond the last step", "99"],
    ["a value below the first step", "-3"],
    ["a value that is no number", "abc"],
    ["an empty value", ""],
  ])("shows the first step for %s", async (_name, value) => {
    await renderCompView(StepComp, { options: STEPS, value });
    expect(currentTitle()).toBe("Plan");
  });

  it("shows no current step when there are no options", async () => {
    await renderCompView(StepComp, { options: manualOptions([]), value: "2" });
    expect(titles()).toEqual([]);
  });
});

describe("StepComp selection", () => {
  it("does nothing when the steps are not selectable", async () => {
    const user = setupUser();
    const recorder = createEventRecorder(RECORDER);
    await renderCompView(StepComp, { options: STEPS, value: "1", onEvent: recorder.dsl("change") });
    await clickStep(user, "Build");
    expect(currentTitle()).toBe("Plan");
    expect(recorder.names()).toEqual([]);
  });

  it("moves to the clicked step, exposes its value and records the change", async () => {
    const user = setupUser();
    let rendered: Awaited<ReturnType<typeof renderCompView<typeof StepComp>>>;
    const recorder = createEventRecorder<string>(RECORDER, () => exposedOf(rendered).value);
    rendered = await renderCompView(StepComp, { options: STEPS, value: "1", selectable: true, onEvent: recorder.dsl("change") });

    await clickStep(user, "Build");
    await rendered.settle();

    await waitFor(() => expect(recorder.names()).toEqual(["change"]));
    expect(exposedOf(rendered).value).toBe("2");
    await waitFor(() => expect(currentTitle()).toBe("Build"));
  });

  it("an option whose value is not a number counts as 0 and is chosen as such", async () => {
    const user = setupUser();
    const rendered = await renderCompView(StepComp, {
      options: manualOptions([{ value: "x", label: "One" }, { value: "y", label: "Two" }]),
      value: "1",
      selectable: true,
    });
    await clickStep(user, "Two");
    await rendered.settle();
    await waitFor(() => expect(exposedOf(rendered).value).toBe("0"));
  });

  it("does not move to a disabled step", async () => {
    const user = setupUser();
    const recorder = createEventRecorder(RECORDER);
    const rendered = await renderCompView(StepComp, { options: STEPS, value: "1", selectable: true, onEvent: recorder.dsl("change") });
    await clickStep(user, "Ship");
    await rendered.settle();
    expect(currentTitle()).toBe("Plan");
    expect(recorder.names()).toEqual([]);
  });

  it("does not move when the whole control is disabled", async () => {
    const user = setupUser();
    const recorder = createEventRecorder(RECORDER);
    const rendered = await renderCompView(StepComp, {
      options: STEPS,
      value: "1",
      selectable: true,
      disabled: "true",
      onEvent: recorder.dsl("change"),
    });
    await clickStep(user, "Build");
    await rendered.settle();
    expect(currentTitle()).toBe("Plan");
    expect(recorder.names()).toEqual([]);
    expect(document.querySelector("[aria-disabled='true']")).not.toBeNull();
  });
});

describe("StepComp with a start number above 1", () => {
  const NUMBERED = manualOptions([
    { value: "10", label: "Ten" },
    { value: "11", label: "Eleven" },
    { value: "12", label: "Twelve" },
  ]);
  const START = "10";
  let rendered: Awaited<ReturnType<typeof renderCompView<typeof StepComp>>>;
  let user: ReturnType<typeof setupUser>;

  beforeEach(async () => {
    user = setupUser();
    rendered = await renderCompView(StepComp, { options: NUMBERED, initialValue: START, value: "11", selectable: true });
  });

  it("numbers the steps from the start number", () => {
    const numbers = Array.from(document.querySelectorAll(".ant-steps-icon")).map((i) => i.textContent);
    console.log("[StepComp] step numbers", JSON.stringify(numbers), "current", currentTitle());
    expect(numbers).toEqual(["10", "11", "12"]);
  });

  // COV-DEF-041: the steps get antd's `initial` offset but a 0-based `current`, so no step is current when the start number is not 1 (plans/coverage-defects.md)
  it.failing("COV-DEF-041 marks the step whose value is the control's value as current", () => {
    expect(currentTitle()).toBe("Eleven");
  });

  describe("after a click on the last step", () => {
    beforeEach(async () => {
      await clickStep(user, "Twelve");
      await rendered.settle();
    });

    it("keeps the control usable", () => {
      expect(document.querySelectorAll(".ant-steps-item")).toHaveLength(3);
    });

    // COV-DEF-041 (second symptom): antd reports the offset step number to onChange, which is read as an index
    it.failing("COV-DEF-041 moves to the clicked step and exposes its value", () => {
      expect(exposedOf(rendered).value).toBe("12");
    });
  });
});

describe("StepComp appearance", () => {
  it("shows the subtitle and description of each step", async () => {
    await renderCompView(StepComp, { options: STEPS, value: "1" });
    expect(document.body.textContent).toContain("first");
    expect(document.body.textContent).toContain("make a plan");
  });

  it("leaves the subtitle out of the inline type", async () => {
    await renderCompView(StepComp, { options: STEPS, value: "1", displayType: "inline" });
    expect(titles()).toEqual(["Plan", "Build", "Ship"]);
    expect(document.body.textContent).not.toContain("first");
  });

  it("shows the percent progress on the current step only for the default type in process", async () => {
    await renderCompView(StepComp, { options: STEPS, value: "2", stepPercent: String(PERCENT) });
    expect(document.querySelector(".ant-steps-item-process .ant-progress")).not.toBeNull();
  });

  it.each([
    ["with dots", { showDots: true }],
    ["with icons", { showIcons: true }],
    ["in the navigation type", { displayType: "navigation" }],
    ["when the step is finished", { stepStatus: "finish" }],
  ])("shows no percent progress %s", async (_name, extra) => {
    await renderCompView(StepComp, { options: STEPS, value: "2", stepPercent: String(PERCENT), ...extra });
    expect(document.querySelector(".ant-steps .ant-progress")).toBeNull();
  });

  it("takes the status of an option and ignores an unknown one", async () => {
    await renderCompView(StepComp, {
      options: manualOptions([
        { value: "1", label: "Good", status: "finish" },
        { value: "2", label: "Bad", status: "error" },
        { value: "3", label: "Odd", status: "nonsense" },
      ]),
      value: "1",
    });
    expect(stepNode("Good")).toHaveClass("ant-steps-item-finish");
    expect(stepNode("Bad")).toHaveClass("ant-steps-item-error");
    expect(stepNode("Odd")).toHaveClass("ant-steps-item-wait");
  });

  it("falls back to process for an unknown control status", async () => {
    await renderCompView(StepComp, { options: STEPS, value: "1", stepStatus: "nonsense" });
    expect(currentTitle()).toBe("Plan");
  });

  it("lays the steps out vertically", async () => {
    await renderCompView(StepComp, { options: STEPS, value: "1", direction: "vertical" });
    expect(document.querySelector(".ant-steps")).toHaveClass("ant-steps-vertical");
  });
});

describe("StepComp model", () => {
  it("exposes value, status and percent and changes them through the exposed methods", async () => {
    const mounted = await mountComp(StepComp, { options: STEPS, value: "2", stepStatus: "error", stepPercent: String(PERCENT) });
    await act(async () => {
      mounted.dispatch(execute("setValue", "3") as any);
    });
    const comp = mounted.comp() as any;
    expect(comp.children.value.getView().value).toBe("3");
    expect(comp.children.stepStatus.getView().value).toBe("error");
    expect(comp.children.stepPercent.getView().value).toBe(PERCENT);
  });

  it("reports autoHeight from its control", async () => {
    const auto = (await mountComp(StepComp, { options: STEPS, autoHeight: "auto" })).comp() as any;
    const fixed = (await mountComp(StepComp, { options: STEPS, autoHeight: "fixed" })).comp() as any;
    expect(auto.autoHeight()).toBe(true);
    expect(fixed.autoHeight()).toBe(false);
  });
});

describe("StepComp defaults of a new comp", () => {
  const DEFAULT_STATUS = "process";
  const DEFAULT_PERCENT = 60;
  const DEFAULT_START = 1;
  let comp: any;

  beforeEach(() => {
    // `withDefault`-style creation: a comp made without any data, as when it is dragged onto the canvas
    comp = evalAndReduceWithExposing(new StepComp({ dispatch: () => {} }));
  });

  it("renders as a process step with the first step current", async () => {
    await renderCompView(StepComp, { options: STEPS });
    expect(currentTitle()).toBe("Plan");
  });

  // COV-DEF-042: the defaults are passed as the exposed property's name, so the new comp's status, percent and start are empty (plans/coverage-defects.md)
  it.failing("COV-DEF-042 exposes the status process, the percent 60 and the start number 1", () => {
    console.log("[StepComp] new comp defaults", comp.children.stepStatus.getView().value, comp.children.stepPercent.getView().value, comp.children.initialValue.getView().value);
    expect({
      status: comp.children.stepStatus.getView().value,
      percent: comp.children.stepPercent.getView().value,
      start: comp.children.initialValue.getView().value,
    }).toEqual({ status: DEFAULT_STATUS, percent: DEFAULT_PERCENT, start: DEFAULT_START });
  });
});
