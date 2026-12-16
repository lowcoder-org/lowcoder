import { screen } from "@testing-library/react";
import { sectionNames } from "lowcoder-design";
import { trans } from "i18n";
import { DateRangeComp, DatePickerComp, fixOldDateOrTimeRangeData } from "./dateComp";
import { buildComp, mountComp, renderPropertyView } from "test/compHarness.test.helpers";
import { callMethod, exposedValues, FIXED_NOW, fireMethod, setAppMaxWidth, useFixedClock } from "test/inputComps/dateComp.test.helpers";

const DAY = "2024-03-15";
const DAY_TIME = "2024-03-15 10:20:30";
const DAY_END = "2024-03-20";
const TOKYO = "Asia/Tokyo";
const NEW_YORK = "America/New_York";
const BERLIN = "Europe/Berlin";
const KOLKATA = "Asia/Kolkata";
const CUSTOM_RULE_MESSAGE = "custom rule failed";

/** A comp built from a value, with the default value linked into `value` (see `exposedValues`). */
const built = <T extends new (...args: any[]) => any>(Comp: T, value: Record<string, unknown>) =>
  exposedValues(buildComp(Comp as any, value as any));

describe("DatePickerComp exposed values", () => {
  it("exposes an empty picker as null / empty strings and is valid", () => {
    const exposed = built(DatePickerComp, {});
    console.log("[DatePickerComp] empty", exposed);
    expect(exposed.value).toBeNull();
    expect(exposed.formattedValue).toBe("");
    expect(exposed.timestamp).toBe("");
    expect(exposed.invalid).toBe(false);
  });

  it("exposes the default value as a date, or as a date-time when showTime is on", () => {
    expect(built(DatePickerComp, { defaultValue: DAY_TIME }).value).toBe("2024-03-15");
    expect(built(DatePickerComp, { defaultValue: DAY_TIME, showTime: true }).value).toBe(DAY_TIME);
    expect(built(DatePickerComp, { defaultValue: DAY, showTime: true }).value).toBe("2024-03-15 00:00:00");
  });

  it("exposes null for a value no parser accepts", () => {
    expect(built(DatePickerComp, { defaultValue: "not a date" }).value).toBeNull();
  });

  it("migrates an old value-only DSL into the default value", () => {
    expect(built(DatePickerComp, { value: DAY }).value).toBe(DAY);
  });

  it("exposes the timestamp in seconds of the local date, and an empty one for no date", () => {
    const expected = new Date(2024, 2, 15, 10, 20, 30).getTime() / 1000;
    expect(built(DatePickerComp, { defaultValue: DAY_TIME }).timestamp).toBe(expected);
    expect(built(DatePickerComp, { defaultValue: "garbage" }).timestamp).toBe("");
  });

  it.each([
    ["a custom format", { format: "DD.MM.YYYY HH:mm" }, "15.03.2024 10:20"],
    ["a format with a zone offset (Z)", { format: "YYYY-MM-DD HH:mm Z", timeZone: TOKYO }, "2024-03-15 10:20 +09:00"],
    ["a format with a zone name (z)", { format: "YYYY-MM-DD z", timeZone: NEW_YORK }, "2024-03-15 EDT"],
    ["no format: ISO with the zone offset", { format: "", timeZone: TOKYO }, "2024-03-15T10:20:30+09:00"],
    ["no format on a winter day in Berlin", { format: "", timeZone: BERLIN, defaultValue: "2024-01-15 10:20:30" }, "2024-01-15T10:20:30+01:00"],
    ["no format on a summer day in Berlin", { format: "", timeZone: BERLIN, defaultValue: "2024-07-15 10:20:30" }, "2024-07-15T10:20:30+02:00"],
    ["UserChoice, which takes the user's zone", { format: "", timeZone: "UserChoice", userTimeZone: KOLKATA }, "2024-03-15T10:20:30+05:30"],
  ])("formats the value with %s", (_name, extra, expected) => {
    const exposed = built(DatePickerComp, { defaultValue: DAY_TIME, showTime: true, ...extra });
    console.log("[DatePickerComp] formattedValue", extra, exposed.formattedValue);
    expect(exposed.formattedValue).toBe(expected);
  });

  it("formats an invalid value as an empty string", () => {
    expect(built(DatePickerComp, { defaultValue: "garbage", format: "YYYY" }).formattedValue).toBe("");
  });

  it.each([
    { name: "required and empty", value: { required: true }, invalid: true },
    { name: "required and filled", value: { required: true, defaultValue: DAY }, invalid: false },
    { name: "required and unparsable", value: { required: true, defaultValue: "garbage" }, invalid: true },
    { name: "not required and unparsable", value: { defaultValue: "garbage" }, invalid: false },
    { name: "a custom rule message", value: { customRule: CUSTOM_RULE_MESSAGE, defaultValue: DAY }, invalid: true },
    { name: "not required and empty", value: {}, invalid: false },
  ])("$name -> invalid=$invalid", ({ value, invalid }) => {
    expect(built(DatePickerComp, value).invalid).toBe(invalid);
  });

  it("exposes the zone with its offset and short name at the fixed clock, following DST", () => {
    useFixedClock(FIXED_NOW);
    expect(built(DatePickerComp, { timeZone: TOKYO }).timeZone).toEqual({ TimeZone: TOKYO, Offset: "+09:00", Name: "GMT+9" });
    // the offset follows the faked clock (June: daylight time); the short name comes from Intl, which reads the real clock
    expect(built(DatePickerComp, { timeZone: NEW_YORK }).timeZone).toMatchObject({ TimeZone: NEW_YORK, Offset: "-04:00" });
    expect(built(DatePickerComp, { timeZone: "UserChoice", userTimeZone: KOLKATA }).timeZone).toEqual({
      TimeZone: KOLKATA,
      Offset: "+05:30",
      Name: "GMT+5:30",
    });
  });

  it("exposes the comp name, hidden and disabled flags", () => {
    const exposed = built(DatePickerComp, { disabled: "true" });
    expect(exposed.disabled).toBe(true);
    expect(exposed.hidden).toBe(false);
  });
});

describe("DatePickerComp model", () => {
  it("setValue and clearValue change the value", async () => {
    const mounted = await mountComp(DatePickerComp, { defaultValue: DAY });
    await callMethod(mounted.dispatch, "setValue", "2025-01-01");
    mounted.flush();
    expect(exposedValues(mounted.comp()).value).toBe("2025-01-01");
    await callMethod(mounted.dispatch, "clearValue");
    mounted.flush();
    expect(exposedValues(mounted.comp()).value).toBeNull();
  });

  describe("after setValue and resetValue", () => {
    let valueBeforeReset: unknown;
    let valueAfterReset: unknown;
    // setup of COV-DEF-029: set a value that differs from the default, then reset
    beforeEach(async () => {
      const mounted = await mountComp(DatePickerComp, { defaultValue: DAY });
      await callMethod(mounted.dispatch, "setValue", "2025-01-01");
      mounted.flush();
      valueBeforeReset = exposedValues(mounted.comp()).value;
      await callMethod(mounted.dispatch, "resetValue");
      mounted.flush();
      valueAfterReset = exposedValues(mounted.comp()).value;
    });

    // precondition of COV-DEF-029 (holds with and without the defect): the value differed from the default before the reset
    it("the value before the reset differed from the default", () => {
      expect(valueBeforeReset).toBe("2025-01-01");
      expect(valueBeforeReset).not.toBe(DAY);
    });

    // COV-DEF-029: reset methods clear the value instead of restoring the default value (plans/coverage-defects.md)
    it.failing("COV-DEF-029 resetValue restores the default value", () => {
      console.log("[DatePickerComp] after resetValue", valueAfterReset);
      expect(valueAfterReset).toBe(DAY);
    });
  });

  it("exposes focus and blur methods that call the picker's own ref, and ignores them without a ref", async () => {
    const mounted = await mountComp(DatePickerComp, { defaultValue: DAY });
    const names = (mounted.comp() as any).getMethodConfig().map((m: { name: string }) => m.name);
    expect(names).toEqual(["focus", "blur"]);
    await expect(callMethod(mounted.dispatch, "focus")).resolves.toBeUndefined();
    const focus = jest.fn();
    const blur = jest.fn();
    const ref = (mounted.comp() as any).children.viewRef;
    ref.viewRef = { focus, blur };
    await callMethod(mounted.dispatch, "focus", { preventScroll: true });
    await callMethod(mounted.dispatch, "blur");
    expect(focus).toHaveBeenCalledWith({ preventScroll: true });
    expect(blur).toHaveBeenCalledTimes(1);
  });
});

describe("DateRangeComp exposed values", () => {
  const RANGE = { defaultStart: DAY_TIME, defaultEnd: "2024-03-20 18:00:00", showTime: true };

  it("exposes an empty range as null / empty strings and is valid", () => {
    const exposed = built(DateRangeComp, {});
    expect(exposed.start).toBeNull();
    expect(exposed.end).toBeNull();
    expect(exposed.startTimestamp).toBe("");
    expect(exposed.endTimestamp).toBe("");
    expect(exposed.formattedValue).toBe("");
    expect(exposed.invalid).toBe(false);
  });

  it("exposes start and end with or without the time, and as timestamps", () => {
    const withTime = built(DateRangeComp, RANGE);
    expect(withTime.start).toBe(DAY_TIME);
    expect(withTime.end).toBe("2024-03-20 18:00:00");
    expect(withTime.startTimestamp).toBe(new Date(2024, 2, 15, 10, 20, 30).getTime() / 1000);
    expect(withTime.endTimestamp).toBe(new Date(2024, 2, 20, 18, 0, 0).getTime() / 1000);
    const dateOnly = built(DateRangeComp, { ...RANGE, showTime: false });
    expect(dateOnly.start).toBe(DAY);
    expect(dateOnly.end).toBe(DAY_END);
  });

  it("exposes null for an unparsable bound and keeps the other", () => {
    const exposed = built(DateRangeComp, { defaultStart: "garbage", defaultEnd: DAY_END });
    expect(exposed.start).toBeNull();
    expect(exposed.end).toBe(DAY_END);
    expect(exposed.startTimestamp).toBe("");
  });

  it.each([
    ["a custom format", { format: "DD.MM.YYYY" }, "15.03.2024 - 20.03.2024", "15.03.2024", "20.03.2024"],
    ["a zone offset format", { format: "YYYY-MM-DD Z", timeZone: TOKYO }, "2024-03-15 +09:00 - 2024-03-20 +09:00", "2024-03-15 +09:00", "2024-03-20 +09:00"],
    ["no format", { format: "", timeZone: TOKYO }, "2024-03-15T00:00:00+09:00 - 2024-03-20T00:00:00+09:00", "2024-03-15T00:00:00+09:00", "2024-03-20T00:00:00+09:00"],
    ["UserChoice", { format: "Z", timeZone: "UserChoice", userRangeTimeZone: KOLKATA }, "+05:30 - +05:30", "+05:30", "+05:30"],
  ])("formats the range with %s", (_name, extra, joined, start, end) => {
    const exposed = built(DateRangeComp, { defaultStart: DAY, defaultEnd: DAY_END, ...extra });
    console.log("[DateRangeComp] formatted", extra, exposed.formattedValue, exposed.formattedStartValue, exposed.formattedEndValue);
    expect(exposed.formattedValue).toBe(joined);
    expect(exposed.formattedStartValue).toBe(start);
    expect(exposed.formattedEndValue).toBe(end);
  });

  it("joins only the bounds that exist", () => {
    const onlyEnd = built(DateRangeComp, { defaultEnd: DAY_END, format: "DD.MM.YYYY" });
    expect(onlyEnd.formattedValue).toBe("20.03.2024");
    expect(onlyEnd.formattedStartValue).toBeUndefined();
  });

  it("is invalid when either bound fails: required, unparsable, or a custom rule", () => {
    expect(built(DateRangeComp, { required: true, defaultStart: DAY }).invalid).toBe(true);
    expect(built(DateRangeComp, { required: true, defaultEnd: DAY }).invalid).toBe(true);
    expect(built(DateRangeComp, { required: true, defaultStart: DAY, defaultEnd: DAY_END }).invalid).toBe(false);
    expect(built(DateRangeComp, { defaultStart: DAY, customRule: CUSTOM_RULE_MESSAGE }).invalid).toBe(true);
    expect(built(DateRangeComp, { required: true, defaultStart: "garbage", defaultEnd: DAY_END }).invalid).toBe(true);
  });

  it("exposes the zone, taking the user's range zone for UserChoice", () => {
    useFixedClock(FIXED_NOW);
    expect(built(DateRangeComp, { timeZone: NEW_YORK }).timeZone).toMatchObject({ TimeZone: NEW_YORK, Offset: "-04:00" });
    expect(built(DateRangeComp, { timeZone: "UserChoice", userRangeTimeZone: TOKYO }).timeZone.TimeZone).toBe(TOKYO);
  });
});

describe("fixOldDateOrTimeRangeData", () => {
  it.each([[undefined], [null], [""], [0]])("returns the falsy value %p as it is", (input) => {
    expect(fixOldDateOrTimeRangeData(input)).toBe(input);
  });

  it("moves the old start and end into the defaults and empties the state", () => {
    expect(fixOldDateOrTimeRangeData({ start: DAY, end: DAY_END, showTime: true })).toEqual({
      start: "",
      end: "",
      defaultStart: DAY,
      defaultEnd: DAY_END,
      showTime: true,
    });
  });

  it("keeps an existing default over the old value", () => {
    const result = fixOldDateOrTimeRangeData({ start: "2000-01-01", end: "2000-01-02", defaultStart: DAY, defaultEnd: DAY_END });
    expect(result.defaultStart).toBe(DAY);
    expect(result.defaultEnd).toBe(DAY_END);
    expect(result.start).toBe("");
    expect(result.end).toBe("");
  });

  it("migrates only the side that has an old value", () => {
    const result = fixOldDateOrTimeRangeData({ start: DAY });
    expect(result.defaultStart).toBe(DAY);
    expect(result.defaultEnd).toBeUndefined();
  });

  it("is applied when a range comp is built from old data", () => {
    const exposed = built(DateRangeComp, { start: DAY, end: DAY_END });
    expect(exposed.start).toBe(DAY);
    expect(exposed.end).toBe(DAY_END);
  });
});

describe("DateRangeComp methods", () => {
  const mountRange = () => mountComp(DateRangeComp, { defaultStart: DAY, defaultEnd: DAY_END });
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

  it("setRange sets both bounds", async () => {
    const mounted = await mountRange();
    await callMethod(mounted.dispatch, "setRange", { start: "2025-01-01", end: "2025-01-31" });
    expect(bounds(mounted)).toEqual(["2025-01-01", "2025-01-31"]);
  });

  it("clearAll empties both bounds", async () => {
    const mounted = await mountRange();
    expect(bounds(mounted)).toEqual([DAY, DAY_END]);
    fireMethod(mounted.dispatch, "clearAll");
    expect(bounds(mounted)).toEqual([null, null]);
  });

  describe("after setRange and resetAll", () => {
    let boundsBeforeReset: unknown[];
    let boundsAfterReset: unknown[];
    // setup of COV-DEF-029: set a range that differs from the defaults, then reset
    beforeEach(async () => {
      const mounted = await mountRange();
      await callMethod(mounted.dispatch, "setRange", { start: "2025-01-01", end: "2025-01-31" });
      boundsBeforeReset = bounds(mounted);
      fireMethod(mounted.dispatch, "resetAll");
      boundsAfterReset = bounds(mounted);
    });

    // precondition of COV-DEF-029 (holds with and without the defect): the bounds differed from the defaults before the reset
    it("the bounds before the reset differed from the defaults", () => {
      expect(boundsBeforeReset).toEqual(["2025-01-01", "2025-01-31"]);
    });

    // COV-DEF-029: reset methods clear the value instead of restoring the default value (plans/coverage-defects.md)
    it.failing("COV-DEF-029 resetAll restores the default start and end", () => {
      console.log("[DateRangeComp] after resetAll", boundsAfterReset);
      expect(boundsAfterReset).toEqual([DAY, DAY_END]);
    });
  });

  it.each([
    ["no argument", [], "formComp.valuesLengthError"],
    ["two arguments", [{ start: DAY, end: DAY }, 1], "formComp.valuesLengthError"],
    ["a string", ["2025-01-01"], "formComp.valueTypeError"],
    ["null", [null], "formComp.valueTypeError"],
    ["an array", [[DAY, DAY_END]], "formComp.valueTypeError"],
    ["an object without end", [{ start: DAY }], "formComp.valueTypeError"],
    ["an object without start", [{ end: DAY }], "formComp.valueTypeError"],
  ])("setRange rejects %s with the matching error and changes nothing", async (_name, params, messageKey) => {
    const mounted = await mountRange();
    await expect(callMethod(mounted.dispatch, "setRange", ...params)).rejects.toBe(trans(messageKey as any));
    expect(bounds(mounted)).toEqual([DAY, DAY_END]);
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

describe("date comps property view", () => {
  const MODES = [
    { mode: "logic" as const, present: [sectionNames.validation, sectionNames.interaction, sectionNames.advanced], absent: [sectionNames.style, sectionNames.labelStyle, sectionNames.layout] },
    { mode: "layout" as const, present: [sectionNames.layout, sectionNames.style, sectionNames.labelStyle, sectionNames.inputFieldStyle, sectionNames.childrenInputFieldStyle], absent: [sectionNames.validation, sectionNames.interaction, sectionNames.advanced] },
    { mode: "both" as const, present: [sectionNames.validation, sectionNames.interaction, sectionNames.advanced, sectionNames.layout, sectionNames.style], absent: [] },
  ];

  describe.each([
    ["DatePickerComp", DatePickerComp, "prop.defaultValue"],
    ["DateRangeComp", DateRangeComp, "date.start"],
  ])("%s", (_name, Comp, firstLabel) => {
    it.each(MODES)("shows the sections of the $mode editor mode", async ({ mode, present, absent }) => {
      await renderPropertyView(Comp as any, {}, { editorModeStatus: mode });
      expect(screen.getAllByText(sectionNames.basic).length).toBeGreaterThan(0);
      expect(screen.getAllByText(trans(firstLabel as any)).length).toBeGreaterThan(0);
      expect(screen.getAllByText(trans("prop.pickerMode")).length).toBeGreaterThan(0);
      expect(screen.getAllByText(trans("prop.timeZone")).length).toBeGreaterThan(0);
      present.forEach((name) => expect(screen.getAllByText(name).length).toBeGreaterThan(0));
      absent.forEach((name) => expect(screen.queryByText(name)).toBeNull());
    });

    it("offers the step settings of the advanced section only while the time is shown", async () => {
      await renderPropertyView(Comp as any, { showTime: false }, { editorModeStatus: "logic" });
      expect(screen.queryByText(trans("prop.hourStep"))).toBeNull();
    });

    it("offers the hour, minute and second steps once the time is shown", async () => {
      await renderPropertyView(Comp as any, { showTime: true }, { editorModeStatus: "logic" });
      expect(screen.getAllByText(trans("prop.hourStep")).length).toBeGreaterThan(0);
      expect(screen.getAllByText(trans("prop.minuteStep")).length).toBeGreaterThan(0);
      expect(screen.getAllByText(trans("prop.secondStep")).length).toBeGreaterThan(0);
    });

    it("offers the 12-hour switch on a desktop-sized app", async () => {
      await renderPropertyView(Comp as any, {}, { editorModeStatus: "logic" });
      expect(screen.getAllByText(trans("prop.use12Hours")).length).toBeGreaterThan(0);
    });

    it("hides the 12-hour switch on a mobile-sized app", async () => {
      const { app } = await renderPropertyView(Comp as any, { showTime: true }, { editorModeStatus: "logic" });
      setAppMaxWidth(app, 400);
      expect(screen.queryByText(trans("prop.use12Hours"))).toBeNull();
      expect(screen.getAllByText(trans("date.showTime")).length).toBeGreaterThan(0);
    });
  });

  it("DatePickerComp validation section lists the date bounds, and the time bounds with showTime", async () => {
    await renderPropertyView(DatePickerComp, {}, { editorModeStatus: "logic" });
    expect(screen.getAllByText(trans("prop.minDate")).length).toBeGreaterThan(0);
    expect(screen.getAllByText(trans("prop.maxDate")).length).toBeGreaterThan(0);
    expect(screen.queryByText(trans("prop.minTime"))).toBeNull();
  });

  it("DatePickerComp shows the time bounds once showTime is on", async () => {
    await renderPropertyView(DatePickerComp, { showTime: true }, { editorModeStatus: "logic" });
    expect(screen.getAllByText(trans("prop.minTime")).length).toBeGreaterThan(0);
    expect(screen.getAllByText(trans("prop.maxTime")).length).toBeGreaterThan(0);
  });
});
