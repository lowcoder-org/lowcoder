import { screen } from "@testing-library/react";
import { sectionNames } from "lowcoder-design";
import { trans } from "i18n";
import { TimePickerComp, TimeRangeComp } from "./timeComp";
import { buildComp, mountComp, renderPropertyView } from "test/compHarness.test.helpers";
import { callMethod, exposedValues, FIXED_NOW, fireMethod, useFixedClock } from "test/inputComps/dateComp.test.helpers";

const TIME = "10:20:30";
const TIME_END = "18:45:00";
const TOKYO = "Asia/Tokyo";
const BERLIN = "Europe/Berlin";
const KOLKATA = "Asia/Kolkata";
const CUSTOM_RULE_MESSAGE = "custom rule failed";

/** A comp built from a value, with the default value linked into `value` (see `exposedValues`). */
const built = (Comp: any, value: Record<string, unknown>) => exposedValues(buildComp(Comp, value as any));

beforeEach(() => {
  // parsing a time of day uses today's date, so the clock is fixed for every test of this file
  useFixedClock(FIXED_NOW);
});

describe("TimePickerComp exposed values", () => {
  it("exposes an empty picker as an empty value and is valid", () => {
    const exposed = built(TimePickerComp, {});
    console.log("[TimePickerComp] empty", exposed);
    expect(exposed.value).toBe("");
    expect(exposed.formattedValue).toBe("");
    expect(exposed.invalid).toBe(false);
  });

  it("exposes the default value as it is written", () => {
    expect(built(TimePickerComp, { defaultValue: TIME }).value).toBe(TIME);
  });

  it("migrates an old value-only DSL into the default value", () => {
    expect(built(TimePickerComp, { value: TIME }).value).toBe(TIME);
  });

  it.each([
    ["a custom format", { format: "HH:mm" }, "10:20"],
    ["a 12-hour format", { format: "hh:mm A" }, "10:20 AM"],
    ["a zone offset format", { format: "HH:mm Z", timeZone: TOKYO }, "10:20 +09:00"],
    ["a zone name format", { format: "HH:mm z", timeZone: TOKYO }, "10:20 GMT+9"],
    ["no format: ISO with today's date and the zone offset", { format: "", timeZone: TOKYO }, "2024-06-15T10:20:30+09:00"],
    ["no format in Berlin in summer", { format: "", timeZone: BERLIN }, "2024-06-15T10:20:30+02:00"],
    ["UserChoice, which takes the user's zone", { format: "Z", timeZone: "UserChoice", userTimeZone: KOLKATA }, "+05:30"],
  ])("formats the value with %s", (_name, extra, expected) => {
    const exposed = built(TimePickerComp, { defaultValue: TIME, ...extra });
    console.log("[TimePickerComp] formattedValue", extra, exposed.formattedValue);
    expect(exposed.formattedValue).toBe(expected);
  });

  it("formats an unparsable value as an empty string", () => {
    expect(built(TimePickerComp, { defaultValue: "garbage", format: "HH:mm" }).formattedValue).toBe("");
  });

  it.each([
    { name: "required and empty", value: { required: true }, invalid: true },
    { name: "required and filled", value: { required: true, defaultValue: TIME }, invalid: false },
    { name: "required and unparsable", value: { required: true, defaultValue: "garbage" }, invalid: true },
    { name: "not required and empty", value: {}, invalid: false },
    { name: "a custom rule message", value: { customRule: CUSTOM_RULE_MESSAGE, defaultValue: TIME }, invalid: true },
  ])("$name -> invalid=$invalid", ({ value, invalid }) => {
    expect(built(TimePickerComp, value).invalid).toBe(invalid);
  });

  it("exposes the zone with its offset at the fixed clock, taking the user's zone for UserChoice", () => {
    expect(built(TimePickerComp, { timeZone: TOKYO }).timeZone).toEqual({ TimeZone: TOKYO, Offset: "+09:00", Name: "GMT+9" });
    expect(built(TimePickerComp, { timeZone: BERLIN }).timeZone).toMatchObject({ TimeZone: BERLIN, Offset: "+02:00" });
    expect(built(TimePickerComp, { timeZone: "UserChoice", userTimeZone: KOLKATA }).timeZone).toMatchObject({
      TimeZone: KOLKATA,
      Offset: "+05:30",
    });
  });
});

describe("TimePickerComp methods", () => {
  it("setValue and clearValue change the value", async () => {
    const mounted = await mountComp(TimePickerComp, { defaultValue: TIME });
    await callMethod(mounted.dispatch, "setValue", "11:00:00");
    mounted.flush();
    expect(exposedValues(mounted.comp()).value).toBe("11:00:00");
    await callMethod(mounted.dispatch, "clearValue");
    mounted.flush();
    expect(exposedValues(mounted.comp()).value).toBe("");
  });

  describe("after setValue and resetValue", () => {
    let valueBeforeReset: unknown;
    let valueAfterReset: unknown;
    // setup of COV-DEF-029: set a value that differs from the default, then reset
    beforeEach(async () => {
      const mounted = await mountComp(TimePickerComp, { defaultValue: TIME });
      await callMethod(mounted.dispatch, "setValue", "11:00:00");
      mounted.flush();
      valueBeforeReset = exposedValues(mounted.comp()).value;
      await callMethod(mounted.dispatch, "resetValue");
      mounted.flush();
      valueAfterReset = exposedValues(mounted.comp()).value;
    });

    // precondition of COV-DEF-029 (holds with and without the defect): the value differed from the default before the reset
    it("the value before the reset differed from the default", () => {
      expect(valueBeforeReset).toBe("11:00:00");
      expect(valueBeforeReset).not.toBe(TIME);
    });

    // COV-DEF-029: reset methods clear the value instead of restoring the default value (plans/coverage-defects.md)
    it.failing("COV-DEF-029 resetValue restores the default value", () => {
      console.log("[TimePickerComp] after resetValue", valueAfterReset);
      expect(valueAfterReset).toBe(TIME);
    });
  });

  it("forwards focus and blur to the picker ref", async () => {
    const mounted = await mountComp(TimePickerComp, { defaultValue: TIME });
    const names = (mounted.comp() as any).getMethodConfig().map((m: { name: string }) => m.name);
    expect(names).toEqual(["focus", "blur"]);
    const focus = jest.fn();
    const blur = jest.fn();
    (mounted.comp() as any).children.viewRef.viewRef = { focus, blur };
    await callMethod(mounted.dispatch, "focus");
    await callMethod(mounted.dispatch, "blur");
    expect(focus).toHaveBeenCalledTimes(1);
    expect(blur).toHaveBeenCalledTimes(1);
  });
});

describe("TimeRangeComp exposed values", () => {
  const RANGE = { defaultStart: TIME, defaultEnd: TIME_END };

  it("exposes an empty range as empty values and is valid", () => {
    const exposed = built(TimeRangeComp, {});
    expect(exposed.start).toBe("");
    expect(exposed.end).toBe("");
    expect(exposed.formattedValue).toBe("");
    expect(exposed.invalid).toBe(false);
  });

  it("exposes the default start and end, also from an old start/end-only DSL", () => {
    const fromDefaults = built(TimeRangeComp, RANGE);
    expect([fromDefaults.start, fromDefaults.end]).toEqual([TIME, TIME_END]);
    const fromOld = built(TimeRangeComp, { start: TIME, end: TIME_END });
    expect([fromOld.start, fromOld.end]).toEqual([TIME, TIME_END]);
  });

  it.each([
    ["a custom format", { format: "HH:mm" }, "10:20 - 18:45", "10:20", "18:45"],
    ["a zone offset format", { format: "HH:mm Z", timeZone: TOKYO }, "10:20 +09:00 - 18:45 +09:00", "10:20 +09:00", "18:45 +09:00"],
    ["no format", { format: "", timeZone: TOKYO }, "2024-06-15T10:20:30+09:00 - 2024-06-15T18:45:00+09:00", "2024-06-15T10:20:30+09:00", "2024-06-15T18:45:00+09:00"],
    ["UserChoice", { format: "Z", timeZone: "UserChoice", userRangeTimeZone: KOLKATA }, "+05:30 - +05:30", "+05:30", "+05:30"],
  ])("formats the range with %s", (_name, extra, joined, start, end) => {
    const exposed = built(TimeRangeComp, { ...RANGE, ...extra });
    console.log("[TimeRangeComp] formatted", extra, exposed.formattedValue);
    expect(exposed.formattedValue).toBe(joined);
    expect(exposed.formattedStartValue).toBe(start);
    expect(exposed.formattedEndValue).toBe(end);
  });

  it("joins only the bounds that exist", () => {
    const exposed = built(TimeRangeComp, { defaultEnd: TIME_END, format: "HH:mm" });
    expect(exposed.formattedValue).toBe("18:45");
    expect(exposed.formattedStartValue).toBeUndefined();
  });

  it("is invalid when either bound fails: required, unparsable, or a custom rule", () => {
    expect(built(TimeRangeComp, { required: true, defaultStart: TIME }).invalid).toBe(true);
    expect(built(TimeRangeComp, { required: true, defaultEnd: TIME }).invalid).toBe(true);
    expect(built(TimeRangeComp, { required: true, ...RANGE }).invalid).toBe(false);
    expect(built(TimeRangeComp, { ...RANGE, customRule: CUSTOM_RULE_MESSAGE }).invalid).toBe(true);
    expect(built(TimeRangeComp, { required: true, defaultStart: "garbage", defaultEnd: TIME }).invalid).toBe(true);
  });

  it("exposes the zone, taking the user's range zone for UserChoice", () => {
    expect(built(TimeRangeComp, { timeZone: TOKYO }).timeZone).toEqual({ TimeZone: TOKYO, Offset: "+09:00", Name: "GMT+9" });
    expect(built(TimeRangeComp, { timeZone: "UserChoice", userRangeTimeZone: KOLKATA }).timeZone.TimeZone).toBe(KOLKATA);
  });
});

describe("TimeRangeComp methods", () => {
  const mountRange = () => mountComp(TimeRangeComp, { defaultStart: TIME, defaultEnd: TIME_END });
  const bounds = (mounted: Awaited<ReturnType<typeof mountRange>>) => {
    mounted.flush();
    const exposed = exposedValues(mounted.comp());
    return [exposed.start, exposed.end];
  };

  it("lists focus, blur, clearAll, resetAll and setRange", async () => {
    const mounted = await mountRange();
    const names = (mounted.comp() as any).getMethodConfig().map((m: { name: string }) => m.name);
    expect(names).toEqual(["focus", "blur", "clearAll", "resetAll", "setRange"]);
  });

  it("setRange sets both bounds and clearAll empties them", async () => {
    const mounted = await mountRange();
    await callMethod(mounted.dispatch, "setRange", { start: "01:02:03", end: "04:05:06" });
    expect(bounds(mounted)).toEqual(["01:02:03", "04:05:06"]);
    fireMethod(mounted.dispatch, "clearAll");
    expect(bounds(mounted)).toEqual(["", ""]);
  });

  describe("after setRange and resetAll", () => {
    let boundsBeforeReset: unknown[];
    let boundsAfterReset: unknown[];
    // setup of COV-DEF-029: set a range that differs from the defaults, then reset
    beforeEach(async () => {
      const mounted = await mountRange();
      await callMethod(mounted.dispatch, "setRange", { start: "01:02:03", end: "04:05:06" });
      boundsBeforeReset = bounds(mounted);
      fireMethod(mounted.dispatch, "resetAll");
      boundsAfterReset = bounds(mounted);
    });

    // precondition of COV-DEF-029 (holds with and without the defect): the bounds differed from the defaults before the reset
    it("the bounds before the reset differed from the defaults", () => {
      expect(boundsBeforeReset).toEqual(["01:02:03", "04:05:06"]);
    });

    // COV-DEF-029: reset methods clear the value instead of restoring the default value (plans/coverage-defects.md)
    it.failing("COV-DEF-029 resetAll restores the default start and end", () => {
      console.log("[TimeRangeComp] after resetAll", boundsAfterReset);
      expect(boundsAfterReset).toEqual([TIME, TIME_END]);
    });
  });

  it.each([
    ["no argument", [], "formComp.valuesLengthError"],
    ["two arguments", [{ start: TIME, end: TIME }, 1], "formComp.valuesLengthError"],
    ["a string", ["01:02:03"], "formComp.valueTypeError"],
    ["null", [null], "formComp.valueTypeError"],
    ["an array", [[TIME, TIME_END]], "formComp.valueTypeError"],
    ["an object without end", [{ start: TIME }], "formComp.valueTypeError"],
    ["an object without start", [{ end: TIME }], "formComp.valueTypeError"],
  ])("setRange rejects %s with the matching error and changes nothing", async (_name, params, messageKey) => {
    const mounted = await mountRange();
    await expect(callMethod(mounted.dispatch, "setRange", ...params)).rejects.toBe(trans(messageKey as any));
    expect(bounds(mounted)).toEqual([TIME, TIME_END]);
  });

  it("forwards focus and blur to the picker ref", async () => {
    const mounted = await mountRange();
    const focus = jest.fn();
    const blur = jest.fn();
    (mounted.comp() as any).children.viewRef.viewRef = { focus, blur };
    await callMethod(mounted.dispatch, "focus");
    await callMethod(mounted.dispatch, "blur");
    expect(focus).toHaveBeenCalledTimes(1);
    expect(blur).toHaveBeenCalledTimes(1);
  });
});

describe("time comps property view", () => {
  const MODES = [
    { mode: "logic" as const, present: [sectionNames.validation, sectionNames.interaction, sectionNames.advanced], absent: [sectionNames.style, sectionNames.labelStyle, sectionNames.layout] },
    { mode: "layout" as const, present: [sectionNames.layout, sectionNames.style, sectionNames.labelStyle, sectionNames.inputFieldStyle, sectionNames.childrenInputFieldStyle], absent: [sectionNames.validation, sectionNames.interaction, sectionNames.advanced] },
    { mode: "both" as const, present: [sectionNames.validation, sectionNames.interaction, sectionNames.advanced, sectionNames.layout, sectionNames.style], absent: [] },
  ];

  describe.each([
    ["TimePickerComp", TimePickerComp, "prop.defaultValue"],
    ["TimeRangeComp", TimeRangeComp, "time.start"],
  ])("%s", (_name, Comp, firstLabel) => {
    it.each(MODES)("shows the sections of the $mode editor mode", async ({ mode, present, absent }) => {
      await renderPropertyView(Comp as any, {}, { editorModeStatus: mode });
      expect(screen.getAllByText(sectionNames.basic).length).toBeGreaterThan(0);
      expect(screen.getAllByText(trans(firstLabel as any)).length).toBeGreaterThan(0);
      expect(screen.getAllByText(trans("prop.timeZone")).length).toBeGreaterThan(0);
      present.forEach((name) => expect(screen.getAllByText(name).length).toBeGreaterThan(0));
      absent.forEach((name) => expect(screen.queryByText(name)).toBeNull());
    });

    it("lists the time bounds, the steps and the 12-hour switch in the logic mode", async () => {
      await renderPropertyView(Comp as any, {}, { editorModeStatus: "logic" });
      [
        "prop.minTime",
        "prop.maxTime",
        "prop.hourStep",
        "prop.minuteStep",
        "prop.secondStep",
        "prop.use12Hours",
      ].forEach((key) => expect(screen.getAllByText(trans(key as any)).length).toBeGreaterThan(0));
    });
  });
});
