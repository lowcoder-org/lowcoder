import { fireEvent, screen, waitFor } from "@testing-library/react";
import { changeChildAction } from "lowcoder-core";
import { sectionNames } from "lowcoder-design";
import { trans } from "i18n";
import { SliderComp } from "comps/comps/numberInputComp/sliderComp";
import { RangeSliderComp } from "comps/comps/numberInputComp/rangeSliderComp";
import { registerRestorer } from "test/teardown.test.helpers";
import { mountComp, renderCompView, renderPropertyView } from "test/compHarness.test.helpers";
import { callMethod, installEventRecorder, scriptedEvents } from "test/inputComps/inputEvents.test.helpers";

const DEFAULT_SLIDER_VALUE = 60;
const DEFAULT_RANGE = { start: 10, end: 60 };
const SLIDER_MAX = 20;
const SLIDER_STEP = 5;
const ICON = "/icon:solid/AngleUp";

const handles = () => screen.getAllByRole("slider");
const KEY_LEFT = 37;
const KEY_RIGHT = 39;
/**
 * rc-slider reads `event.which || event.keyCode`, which user-event 14 does not populate for arrow keys (observed: a
 * `user.keyboard("{ArrowRight}")` on the focused handle changes nothing), so a key press is a `fireEvent.keyDown`.
 */
const press = (handle: HTMLElement, keyCode: number) => fireEvent.keyDown(handle, { key: keyCode === KEY_LEFT ? "ArrowLeft" : "ArrowRight", keyCode });

/** Links the `value`/`start`/`end` children to their defaults: see the note in numberInputComp.test.tsx. */
async function mountEvaluated(Comp: typeof SliderComp | typeof RangeSliderComp, value: Record<string, unknown>) {
  const mounted = await mountComp(Comp as any, value as any);
  mounted.dispatch(changeChildAction("tabIndex", 0, false));
  return mounted as any;
}

describe("SliderComp model", () => {
  it("defaults to 60 within 0..100 and exposes value, max and min", async () => {
    const mounted = await mountEvaluated(SliderComp, {});
    const values = mounted.comp().exposingValues;
    expect(values).toMatchObject({ value: DEFAULT_SLIDER_VALUE, max: 100, min: 0 });
  });

  it("setValue and clearValue change the exposed value", async () => {
    const mounted = await mountEvaluated(SliderComp, {});
    callMethod(mounted.dispatch, "setValue", 33);
    expect(mounted.comp().exposingValues.value).toBe(33);
    callMethod(mounted.dispatch, "clearValue");
    expect(mounted.comp().exposingValues.value).toBe(0);
  });
});

describe("SliderComp view", () => {
  it("renders the handle at the value with the configured range", async () => {
    await renderCompView(SliderComp, { value: "15", max: String(SLIDER_MAX), min: "5" });
    expect(handles()).toHaveLength(1);
    expect(handles()[0]).toHaveAttribute("aria-valuenow", "15");
    expect(handles()[0]).toHaveAttribute("aria-valuemax", String(SLIDER_MAX));
    expect(handles()[0]).toHaveAttribute("aria-valuemin", "5");
  });

  it("moves by the step on arrow keys, stops at max, exposes the new value and fires change", async () => {
    const fired = installEventRecorder();
    const rendered = await renderCompView(SliderComp, {
      value: "10",
      max: String(SLIDER_MAX),
      step: String(SLIDER_STEP),
      onEvent: scriptedEvents("change"),
    });
    press(handles()[0], KEY_RIGHT);
    await waitFor(() => expect((rendered.comp() as any).exposingValues.value).toBe(15));
    await rendered.settle();
    press(handles()[0], KEY_RIGHT);
    await rendered.settle();
    press(handles()[0], KEY_RIGHT);
    await rendered.settle();
    await waitFor(() => expect((rendered.comp() as any).exposingValues.value).toBe(SLIDER_MAX));
    press(handles()[0], KEY_LEFT);
    await rendered.settle();
    await waitFor(() => expect((rendered.comp() as any).exposingValues.value).toBe(15));
    await waitFor(() => expect(fired.filter((name) => name === "change")).toHaveLength(3));
  });

  it("does not change when disabled", async () => {
    const rendered = await renderCompView(SliderComp, { value: "10", disabled: "true" });
    press(handles()[0], KEY_RIGHT);
    await rendered.settle();
    expect((rendered.comp() as any).exposingValues.value).toBe(10);
    expect(document.querySelector(".ant-slider-disabled")).not.toBeNull();
  });

  it("stops a mouse down on the slider from reaching the surrounding drag handlers", async () => {
    let reached = false;
    const onBodyMouseDown = () => (reached = true);
    document.body.addEventListener("mousedown", onBodyMouseDown);
    registerRestorer(() => document.body.removeEventListener("mousedown", onBodyMouseDown));
    await renderCompView(SliderComp, {});
    fireEvent.mouseDown(document.querySelector(".ant-slider")!);
    expect(reached).toBe(false);
  });

  it("renders prefix and suffix icons only when set, and a vertical slider when asked", async () => {
    const plain = await renderCompView(SliderComp, {});
    expect(document.querySelector("[aria-label='icon'], .anticon, svg")).toBeNull();
    plain.unmount();
    document.body.innerHTML = "";
    await renderCompView(SliderComp, { prefixIcon: ICON, suffixIcon: ICON, vertical: true, tabIndex: 3 });
    expect(document.querySelectorAll("svg, .anticon").length).toBeGreaterThanOrEqual(2);
    expect(document.querySelector(".ant-slider-vertical")).not.toBeNull();
    expect(handles()[0]).toHaveAttribute("tabindex", "3");
  });
});

describe("RangeSliderComp", () => {
  it("defaults to 10..60 and exposes start, end, max and min; setStart/setEnd change them", async () => {
    const mounted = await mountEvaluated(RangeSliderComp, {});
    expect(mounted.comp().exposingValues).toMatchObject({ ...DEFAULT_RANGE, max: 100, min: 0 });
    callMethod(mounted.dispatch, "setStart", 20);
    callMethod(mounted.dispatch, "setEnd", 70);
    expect(mounted.comp().exposingValues).toMatchObject({ start: 20, end: 70 });
  });

  it("renders two handles at start and end", async () => {
    await renderCompView(RangeSliderComp, { start: "20", end: "40" });
    expect(handles().map((handle) => handle.getAttribute("aria-valuenow"))).toEqual(["20", "40"]);
  });

  it("moves each handle with the keyboard, keeps the other and fires change", async () => {
    const fired = installEventRecorder();
    const rendered = await renderCompView(RangeSliderComp, {
      start: "20",
      end: "40",
      onEvent: scriptedEvents("change"),
    });
    press(handles()[1], KEY_RIGHT);
    await waitFor(() => expect((rendered.comp() as any).exposingValues).toMatchObject({ start: 20, end: 41 }));
    // the view must have caught up with the model before the next key press, as it has between two human key presses
    await rendered.settle();
    press(handles()[0], KEY_LEFT);
    await waitFor(() => expect((rendered.comp() as any).exposingValues).toMatchObject({ start: 19, end: 41 }));
    expect(fired.filter((name) => name === "change")).toHaveLength(2);
  });

  it("renders icons and the vertical layout, and ignores changes after unmount", async () => {
    const rendered = await renderCompView(RangeSliderComp, { prefixIcon: ICON, suffixIcon: ICON, vertical: true, tabIndex: 2 });
    expect(document.querySelector(".ant-slider-vertical")).not.toBeNull();
    expect(document.querySelectorAll("svg, .anticon").length).toBeGreaterThanOrEqual(2);
    const handle = handles()[0];
    rendered.unmount();
    expect(() => fireEvent.keyDown(handle, { key: "ArrowRight" })).not.toThrow();
  });

  it("stops a mouse down on the range slider from reaching surrounding handlers", async () => {
    let reached = false;
    const onBodyMouseDown = () => (reached = true);
    document.body.addEventListener("mousedown", onBodyMouseDown);
    registerRestorer(() => document.body.removeEventListener("mousedown", onBodyMouseDown));
    await renderCompView(RangeSliderComp, {});
    fireEvent.mouseDown(document.querySelector(".ant-slider")!);
    expect(reached).toBe(false);
  });
});

describe("slider property views", () => {
  it.each([
    { mode: "logic" as const, present: [sectionNames.interaction], absent: [sectionNames.style, sectionNames.layout, sectionNames.labelStyle] },
    { mode: "layout" as const, present: [sectionNames.layout, sectionNames.style, sectionNames.labelStyle, sectionNames.inputFieldStyle], absent: [sectionNames.interaction] },
    { mode: "both" as const, present: [sectionNames.interaction, sectionNames.layout, sectionNames.style], absent: [] },
  ])("SliderComp shows the sections of the $mode editor mode", async ({ mode, present, absent }) => {
    await renderPropertyView(SliderComp, {}, { editorModeStatus: mode });
    expect(screen.getAllByText(trans("slider.vertical")).length).toBeGreaterThan(0);
    present.forEach((name) => expect(screen.getAllByText(name).length).toBeGreaterThan(0));
    absent.forEach((name) => expect(screen.queryByText(name)).toBeNull());
  });

  it.each([
    { mode: "logic" as const, present: [sectionNames.interaction], absent: [sectionNames.style] },
    { mode: "layout" as const, present: [sectionNames.style], absent: [sectionNames.interaction] },
  ])("RangeSliderComp shows the sections of the $mode editor mode", async ({ mode, present, absent }) => {
    await renderPropertyView(RangeSliderComp, {}, { editorModeStatus: mode });
    expect(screen.getAllByText(trans("rangeSlider.start")).length).toBeGreaterThan(0);
    present.forEach((name) => expect(screen.getAllByText(name).length).toBeGreaterThan(0));
    absent.forEach((name) => expect(screen.queryByText(name)).toBeNull());
  });
});
