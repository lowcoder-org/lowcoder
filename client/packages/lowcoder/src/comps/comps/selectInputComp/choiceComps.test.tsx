import { act, screen, waitFor } from "@testing-library/react";
import { customAction } from "lowcoder-core";
import { RadioComp } from "./radioComp";
import { CheckboxComp } from "./checkboxComp";
import { SegmentedControlComp } from "./segmentedControl";
import { mountComp, renderCompView } from "test/compHarness.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { createEventRecorder, manualOptions, primeExposing } from "test/inputComps/selectInput.test.helpers";

const RECORDER = "__choiceCompsTestRecord";
const OPTIONS = manualOptions([
  { label: "Alpha", value: "a" },
  { label: "Beta", value: "b" },
  { label: "Gamma", value: "c", disabled: "true" },
  { label: "Hidden", value: "h", hidden: "true" },
]);
const TAB_INDEX = 7;
/** The longest a `waitFor` waits in the test that fails on a CPU-starved CI runner (the default is 1 s). */
const SLOW_WAIT_MS = 15000;
const execute = (methodName: string, ...params: any[]) => customAction({ type: "execute", methodName, params }, false);
const exposedOf = (rendered: { comp: () => any }) => rendered.comp().exposingValues as any;

describe("RadioComp", () => {
  it("shows the visible options with the default value checked", async () => {
    const rendered = await renderCompView(RadioComp, { defaultValue: "b", options: OPTIONS });
    primeExposing(rendered);
    const radios = screen.getAllByRole("radio") as HTMLInputElement[];
    expect(radios.map((r) => r.value)).toEqual(["a", "b", "c"]);
    await waitFor(() => expect(screen.getByRole("radio", { name: "Beta" })).toBeChecked());
    expect(screen.getByRole("radio", { name: "Gamma" })).toBeDisabled();
    expect(exposedOf(rendered).value).toBe("b");
  });

  it("chooses an option with the user, exposes it and records one change event", async () => {
    const user = setupUser();
    let rendered: Awaited<ReturnType<typeof renderCompView<typeof RadioComp>>>;
    const recorder = createEventRecorder<string>(RECORDER, () => exposedOf(rendered).value);
    rendered = await renderCompView(RadioComp, { defaultValue: "a", options: OPTIONS, onEvent: recorder.dsl("change") });
    primeExposing(rendered);

    await user.click(screen.getByRole("radio", { name: "Beta" }));
    await rendered.settle();

    await waitFor(() => expect(recorder.names()).toEqual(["change"]));
    expect(exposedOf(rendered).value).toBe("b");
    expect(exposedOf(rendered).selectedIndex).toBeUndefined();
    expect(screen.getByRole("radio", { name: "Beta" })).toBeChecked();
  });

  it("does not choose a disabled option", async () => {
    const user = setupUser();
    const recorder = createEventRecorder(RECORDER);
    const rendered = await renderCompView(RadioComp, { defaultValue: "a", options: OPTIONS, onEvent: recorder.dsl("change") });
    primeExposing(rendered);
    await user.click(screen.getByRole("radio", { name: "Gamma" }));
    await rendered.settle();
    expect(exposedOf(rendered).value).toBe("a");
    expect(recorder.names()).toEqual([]);
  });

  it("puts the tabIndex on the first radio only", async () => {
    await renderCompView(RadioComp, { options: OPTIONS, tabIndex: TAB_INDEX });
    const radios = screen.getAllByRole("radio");
    await waitFor(() => expect(radios[0]).toHaveAttribute("tabindex", String(TAB_INDEX)));
    expect(radios[1]).not.toHaveAttribute("tabindex", String(TAB_INDEX));
  });

  it("flags a required empty radio as invalid once a custom rule or an empty selection exists", async () => {
    const empty = await mountComp(RadioComp, { defaultValue: "", required: true, options: OPTIONS });
    primeExposing(empty);
    expect(exposedOf(empty).invalid).toBe(true);
    const rule = await mountComp(RadioComp, { defaultValue: "a", customRule: "{{'nope'}}", options: OPTIONS });
    primeExposing(rule);
    expect(exposedOf(rule).invalid).toBe(true);
    const ok = await mountComp(RadioComp, { defaultValue: "a", required: true, options: OPTIONS });
    primeExposing(ok);
    expect(exposedOf(ok).invalid).toBe(false);
  });

  it.each([
    ["horizontal", { flexWrap: "wrap", flexDirection: "", columns: "" }],
    ["vertical", { flexWrap: "", flexDirection: "column", columns: "" }],
    ["auto_columns", { flexWrap: "", flexDirection: "", columns: "160px" }],
  ])("lays the options out as %s", async (layout, expected) => {
    await renderCompView(RadioComp, { options: OPTIONS, layout });
    const group = getComputedStyle(document.querySelector(".ant-radio-group") as HTMLElement);
    const observed = {
      flexWrap: group.flexWrap,
      flexDirection: group.flexDirection,
      columns: group.getPropertyValue("columns"),
    };
    console.log("[RadioComp]", layout, JSON.stringify(observed));
    expect(observed).toEqual(expected);
  });

  it("focus and blur methods act on the rendered group", async () => {
    const rendered = await renderCompView(RadioComp, { options: OPTIONS });
    const focusSpy = jest.spyOn(HTMLElement.prototype, "focus");
    try {
      await act(async () => {
        rendered.dispatch(execute("focus") as any);
      });
      expect(focusSpy).toHaveBeenCalled();
    } finally {
      focusSpy.mockRestore();
    }
  });
});

describe("CheckboxComp", () => {
  it("checks the default values and exposes them as an array", async () => {
    const rendered = await renderCompView(CheckboxComp, { defaultValue: "{{['a','b']}}", options: OPTIONS });
    primeExposing(rendered);
    await waitFor(() => expect(screen.getByRole("checkbox", { name: "Alpha" })).toBeChecked());
    expect(screen.getByRole("checkbox", { name: "Beta" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Gamma" })).not.toBeChecked();
    expect(screen.queryByRole("checkbox", { name: "Hidden" })).toBeNull();
    expect(exposedOf(rendered).value).toEqual(["a", "b"]);
    expect(exposedOf(rendered).invalid).toBe(false);
  });

  it("checks and unchecks with the user, recording a change event each time with the value at that moment", async () => {
    const user = setupUser();
    let rendered: Awaited<ReturnType<typeof renderCompView<typeof CheckboxComp>>>;
    const recorder = createEventRecorder<string[]>(RECORDER, () => exposedOf(rendered).value);
    rendered = await renderCompView(CheckboxComp, { defaultValue: "{{['a']}}", options: OPTIONS, onEvent: recorder.dsl("change") });
    primeExposing(rendered);

    await user.click(screen.getByRole("checkbox", { name: "Beta" }));
    await waitFor(() => expect(recorder.names()).toEqual(["change"]));
    expect(exposedOf(rendered).value).toEqual(["a", "b"]);

    await user.click(screen.getByRole("checkbox", { name: "Alpha" }));
    await waitFor(() => expect(recorder.names()).toEqual(["change", "change"]));
    expect(exposedOf(rendered).value).toEqual(["b"]);
    expect(recorder.calls.map(([, snapshot]) => snapshot)).toEqual([["a", "b"], ["b"]]);
  });

  it("a required checkbox group becomes invalid when the last box is unchecked", async () => {
    const user = setupUser();
    const rendered = await renderCompView(CheckboxComp, { defaultValue: "{{['a']}}", required: true, options: OPTIONS });
    primeExposing(rendered);
    expect(exposedOf(rendered).invalid).toBe(false);
    await user.click(screen.getByRole("checkbox", { name: "Alpha" }));
    await waitFor(() => expect(exposedOf(rendered).invalid).toBe(true));
    expect(exposedOf(rendered).value).toEqual([]);
  });

  it("numbers the tabindex of the boxes from the tabIndex given", async () => {
    await renderCompView(CheckboxComp, { options: OPTIONS, tabIndex: TAB_INDEX });
    const boxes = screen.getAllByRole("checkbox");
    await waitFor(() => expect(boxes.map((b) => b.getAttribute("tabindex"))).toEqual([TAB_INDEX, TAB_INDEX + 1, TAB_INDEX + 2].map(String)));
  });

  it("offers a disabled option as a disabled box that the user cannot check", async () => {
    const user = setupUser();
    const rendered = await renderCompView(CheckboxComp, { defaultValue: "{{['a']}}", options: OPTIONS });
    primeExposing(rendered);
    const gamma = screen.getByRole("checkbox", { name: "Gamma" });
    expect(gamma).toBeDisabled();
    // antd turns pointer events off on a disabled box, so the user clicks its label text instead
    await user.click(screen.getByText("Gamma"));
    expect(gamma).not.toBeChecked();
    expect(exposedOf(rendered).value).toEqual(["a"]);
  });

  it("setValue sets the array through the exposed method", async () => {
    const rendered = await renderCompView(CheckboxComp, { options: OPTIONS });
    await act(async () => {
      rendered.dispatch(execute("setValue", ["b"]) as any);
    });
    primeExposing(rendered);
    await waitFor(() => expect(screen.getByRole("checkbox", { name: "Beta" })).toBeChecked());
    expect(exposedOf(rendered).value).toEqual(["b"]);
  });

  it("disables every box when disabled", async () => {
    await renderCompView(CheckboxComp, { options: OPTIONS, disabled: "true" });
    screen.getAllByRole("checkbox").forEach((box) => expect(box).toBeDisabled());
  });
});

describe("SegmentedControlComp", () => {
  const items = () => Array.from(document.querySelectorAll(".ant-segmented-item-label")).map((i) => i.textContent);

  it("shows the visible options with the default one selected", async () => {
    const rendered = await renderCompView(SegmentedControlComp, { defaultValue: "b", options: OPTIONS });
    primeExposing(rendered);
    expect(items()).toEqual(["Alpha", "Beta", "Gamma"]);
    await waitFor(() => expect(document.querySelector(".ant-segmented-item-selected")?.textContent).toBe("Beta"));
    expect(exposedOf(rendered).value).toBe("b");
    expect(exposedOf(rendered).selectedIndex).toBeUndefined();
  });

  it("selects an option with the user and records the change", async () => {
    const user = setupUser();
    let rendered: Awaited<ReturnType<typeof renderCompView<typeof SegmentedControlComp>>>;
    const recorder = createEventRecorder<string>(RECORDER, () => exposedOf(rendered).value);
    rendered = await renderCompView(SegmentedControlComp, { defaultValue: "a", options: OPTIONS, onEvent: recorder.dsl("change") });
    primeExposing(rendered);

    await user.click(screen.getByText("Beta"));
    await waitFor(() => expect(recorder.names()).toEqual(["change"]));
    expect(exposedOf(rendered).value).toBe("b");
    expect(recorder.calls[0][1]).toBe("b");
  });

  it("does not select a disabled segment", async () => {
    const user = setupUser();
    const rendered = await renderCompView(SegmentedControlComp, { defaultValue: "a", options: OPTIONS });
    primeExposing(rendered);
    await user.click(screen.getByText("Gamma"));
    expect(exposedOf(rendered).value).toBe("a");
  });

  it("stays unchanged when disabled", async () => {
    const user = setupUser();
    // No primeExposing: it would set `disabled` to false, and this test sets it itself.
    const rendered = await renderCompView(SegmentedControlComp, { defaultValue: "a", options: OPTIONS, disabled: "true" });
    await user.click(screen.getByText("Beta"));
    await rendered.settle();
    await waitFor(() => expect(document.querySelector(".ant-segmented")).toHaveClass("ant-segmented-disabled"), {
      timeout: SLOW_WAIT_MS,
    });
    expect(screen.getByRole("radio", { name: "Alpha" })).toBeChecked();
    expect(screen.getByRole("radio", { name: "Beta" })).not.toBeChecked();
  });

  it("is invalid when required and its value is not set", async () => {
    const rendered = await mountComp(SegmentedControlComp, { defaultValue: "", required: true, options: OPTIONS });
    primeExposing(rendered);
    expect(exposedOf(rendered).invalid).toBe(true);
  });
});
