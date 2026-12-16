import { act, screen, waitFor, within } from "@testing-library/react";
import { customAction, routeByNameAction } from "lowcoder-core";
import { SelectComp } from "./selectComp";
import { MultiSelectComp } from "./multiSelectComp";
import { mountComp, renderCompView } from "test/compHarness.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { createEventRecorder, manualOptions, primeExposing } from "test/inputComps/selectInput.test.helpers";

const RECORDER = "__selectCompTestRecord";
const OPTIONS = manualOptions([
  { label: "Alpha", value: "a" },
  { label: "Beta", value: "b" },
  { label: "Gamma", value: "c", disabled: "true" },
  { label: "Hidden", value: "h", hidden: "true" },
]);

const open = async (user: ReturnType<typeof setupUser>) => {
  await user.click(document.querySelector(".ant-select-selector") as HTMLElement);
};
const optionNode = (label: string) =>
  Array.from(document.querySelectorAll(".ant-select-item-option")).find((o) => o.textContent === label) as HTMLElement;
const listed = () => Array.from(document.querySelectorAll(".ant-select-item-option")).map((o) => o.textContent);
const execute = (methodName: string, ...params: any[]) =>
  customAction({ type: "execute", methodName, params }, false);

describe("SelectComp model", () => {
  it("exposes value, selectedIndex, selectedLabel and invalid for a default value", async () => {
    const mounted = await mountComp(SelectComp, { defaultValue: "b", options: OPTIONS });
    primeExposing(mounted);
    const exposed = mounted.comp().exposingValues as any;
    console.log("[SelectComp] exposed", exposed.value, exposed.selectedIndex, exposed.selectedLabel);
    expect(exposed.value).toBe("b");
    expect(exposed.selectedIndex).toBe(1);
    expect(exposed.selectedLabel).toBe("Beta");
    expect(exposed.invalid).toBe(false);
    expect(exposed.inputValue).toBe("");
  });

  it("selectedIndex is -1 and selectedLabel undefined for a value that is no option", async () => {
    const mounted = await mountComp(SelectComp, { defaultValue: "zzz", options: OPTIONS });
    primeExposing(mounted);
    const exposed = mounted.comp().exposingValues as any;
    expect(exposed.selectedIndex).toBe(-1);
    expect(exposed.selectedLabel).toBeUndefined();
  });

  it("is invalid when required and empty, or when a custom rule is set", async () => {
    const required = await mountComp(SelectComp, { defaultValue: "", required: true, options: OPTIONS });
    primeExposing(required);
    expect((required.comp().exposingValues as any).invalid).toBe(true);
    const filled = await mountComp(SelectComp, { defaultValue: "a", required: true, options: OPTIONS });
    primeExposing(filled);
    expect((filled.comp().exposingValues as any).invalid).toBe(false);
    const rule = await mountComp(SelectComp, { defaultValue: "a", customRule: "{{'bad'}}", options: OPTIONS });
    primeExposing(rule);
    expect((rule.comp().exposingValues as any).invalid).toBe(true);
  });

  it("setValue and clearValue change the value", async () => {
    const mounted = await mountComp(SelectComp, { defaultValue: "a", options: OPTIONS });
    primeExposing(mounted);
    const valueOf = () => (mounted.comp().exposingValues as any).value;
    await act(async () => {
      mounted.dispatch(execute("setValue", "b") as any);
    });
    expect(valueOf()).toBe("b");
    await act(async () => {
      mounted.dispatch(execute("clearValue") as any);
    });
    expect(valueOf()).toBe("");
  });

  it("multi select exposes its default array and the invalid flag for an empty required value", async () => {
    const mounted = await mountComp(MultiSelectComp, { defaultValue: "{{['a','b']}}", options: OPTIONS });
    primeExposing(mounted);
    expect((mounted.comp().exposingValues as any).value).toEqual(["a", "b"]);
    const empty = await mountComp(MultiSelectComp, { defaultValue: "{{[]}}", required: true, options: OPTIONS });
    primeExposing(empty);
    expect((empty.comp().exposingValues as any).invalid).toBe(true);
  });
});

describe("SelectComp resetValue method", () => {
  let mounted: Awaited<ReturnType<typeof mountComp<typeof SelectComp>>>;
  const valueOf = () => (mounted.comp().exposingValues as any).value;

  beforeEach(async () => {
    mounted = await mountComp(SelectComp, { defaultValue: "a", options: OPTIONS });
    primeExposing(mounted);
    await act(async () => {
      mounted.dispatch(execute("setValue", "b") as any);
    });
    await act(async () => {
      mounted.dispatch(execute("resetValue") as any);
    });
    console.log("[SelectComp] value after resetValue", JSON.stringify(valueOf()));
  });

  it("replaces the value that was set", () => {
    expect(valueOf()).not.toBe("b");
  });

  // COV-DEF-040: resetValue sets a linked-default component to "" instead of its default value (plans/coverage-defects.md)
  it.failing("COV-DEF-040 resetValue sets the value back to the default value", () => {
    expect(valueOf()).toBe("a");
  });
});

describe("SelectComp view", () => {
  it("lists visible options, chooses one with the user and records the change event", async () => {
    const user = setupUser();
    let rendered: Awaited<ReturnType<typeof renderCompView<typeof SelectComp>>>;
    const recorder = createEventRecorder<string>(RECORDER, () => (rendered.comp().exposingValues as any).value);
    rendered = await renderCompView(SelectComp, { defaultValue: "", options: OPTIONS, onEvent: recorder.dsl("change") });

    await open(user);
    expect(listed()).toEqual(["Alpha", "Beta", "Gamma"]);
    await user.click(optionNode("Beta"));
    await rendered.settle();

    await waitFor(() => expect(recorder.names()).toEqual(["change"]));
    expect((rendered.comp().exposingValues as any).value).toBe("b");
    expect(document.querySelector(".ant-select-selection-item")?.textContent).toBe("Beta");
  });

  it("does not choose a disabled option", async () => {
    const user = setupUser();
    const recorder = createEventRecorder(RECORDER);
    const rendered = await renderCompView(SelectComp, { defaultValue: "a", options: OPTIONS, onEvent: recorder.dsl("change") });
    primeExposing(rendered);
    await open(user);
    await user.click(optionNode("Gamma"));
    await rendered.settle();
    expect((rendered.comp().exposingValues as any).value).toBe("a");
    expect(recorder.names()).toEqual([]);
  });

  it("records focus and blur", async () => {
    const user = setupUser();
    const recorder = createEventRecorder(RECORDER);
    await renderCompView(SelectComp, { options: OPTIONS, onEvent: recorder.dsl("focus", "blur") });
    await user.click(document.querySelector(".ant-select-selector") as HTMLElement);
    await user.tab();
    await waitFor(() => expect(recorder.names()).toEqual(["focus", "blur"]));
  });

  it("with custom tags a typed text becomes the value", async () => {
    const user = setupUser();
    const rendered = await renderCompView(SelectComp, { defaultValue: "", allowCustomTags: true, options: OPTIONS });
    await open(user);
    await user.keyboard("mine");
    await rendered.settle();
    await waitFor(() => expect((rendered.comp().exposingValues as any).inputValue).toBe("mine"));
    await user.click(optionNode("mine"));
    await rendered.settle();
    expect((rendered.comp().exposingValues as any).value).toBe("mine");
  });

  it("focus and blur methods act on the rendered input", async () => {
    const rendered = await renderCompView(SelectComp, { options: OPTIONS });
    const input = document.querySelector("input") as HTMLInputElement;
    await act(async () => {
      rendered.dispatch(execute("focus") as any);
    });
    expect(document.activeElement).toBe(input);
    await act(async () => {
      rendered.dispatch(execute("blur") as any);
    });
    expect(document.activeElement).not.toBe(input);
  });

  it("is disabled when the disabled expression is true", async () => {
    await renderCompView(SelectComp, { options: OPTIONS, disabled: "true" });
    expect(document.querySelector(".ant-select")).toHaveClass("ant-select-disabled");
  });
});

describe("SelectComp clear icon", () => {
  let rendered: Awaited<ReturnType<typeof renderCompView<typeof SelectComp>>>;
  const exposed = () => rendered.comp().exposingValues as any;

  beforeEach(async () => {
    const user = setupUser();
    rendered = await renderCompView(SelectComp, { defaultValue: "a", required: true, allowClear: true, options: OPTIONS });
    primeExposing(rendered);
    await user.hover(document.querySelector(".ant-select") as HTMLElement);
    await user.click(document.querySelector(".ant-select-clear") as HTMLElement);
    await rendered.settle();
    await waitFor(() => expect(exposed().selectedIndex).toBe(-1));
  });

  it("empties the value and marks a required select invalid", () => {
    console.log("[SelectComp] value after the clear icon", JSON.stringify(exposed().value), typeof exposed().value);
    expect(exposed().value).toBeFalsy();
    expect(exposed().invalid).toBe(true);
    expect(document.querySelector(".ant-select-selection-item")).toBeNull();
  });

  // COV-DEF-039: clearing a select with the clear icon exposes undefined instead of the empty string (plans/coverage-defects.md)
  it.failing("COV-DEF-039 exposes the empty string after the clear icon, as the clearValue method does", () => {
    expect(exposed().value).toBe("");
  });
});

describe("MultiSelectComp view", () => {
  it("chooses several options and drops default entries that are no option", async () => {
    const user = setupUser();
    const recorder = createEventRecorder(RECORDER);
    const rendered = await renderCompView(MultiSelectComp, {
      defaultValue: "{{['a','nope']}}",
      options: OPTIONS,
      onEvent: recorder.dsl("change"),
    });
    const tags = () => Array.from(document.querySelectorAll(".ant-select-selection-item-content")).map((t) => t.textContent);
    expect(tags()).toEqual(["Alpha"]);

    await open(user);
    await user.click(optionNode("Beta"));
    await rendered.settle();
    await waitFor(() => expect((rendered.comp().exposingValues as any).value).toEqual(["a", "b"]));
    expect(recorder.names()).toEqual(["change"]);
  });

  it("with custom tags it shows entries that are no option", async () => {
    await renderCompView(MultiSelectComp, { defaultValue: "{{['a','mine']}}", allowCustomTags: true, options: OPTIONS });
    const tags = Array.from(document.querySelectorAll(".ant-select-selection-item-content")).map((t) => t.textContent);
    expect(tags).toEqual(["Alpha", "mine"]);
  });
});
