import dayjs from "dayjs";
import { render } from "@testing-library/react";
import "util/dateTimeUtils";
import {
  dateRefMethods,
  disabledDate,
  disabledTime,
  getMobileStyle,
  getStyle,
  handleDateChange,
  parseInputFormats,
  StyledPickerPanel,
} from "./dateCompUtil";

const MIN_DATE = "2024-01-10";
const MAX_DATE = "2024-01-20";
const DAY_BEFORE_MIN = "2024-01-09";
const DAY_AFTER_MAX = "2024-01-21";
const MIN_TIME = "09:30:15";
const MAX_TIME = "17:45:50";
const ALL_HOURS = 24;
const ALL_MINUTES = 60;

const range = (from: number, to: number) => Array.from({ length: to - from }, (_, i) => from + i);

const flatten = (css: unknown) => (css as unknown[]).flat(Infinity).join("");

const STYLE = {
  radius: "7px",
  padding: "3px",
  border: "#111111",
  background: "#fafafa",
  borderWidth: "2px",
  borderStyle: "dashed",
  text: "#223344",
  placeholder: "#778899",
  accent: "#ff0000",
} as any;

describe("handleDateChange", () => {
  it("passes the time to onChange and raises the change event once onChange has resolved", async () => {
    const order: string[] = [];
    let resolveChange: () => void = () => {};
    const onChange = jest.fn((time: string) => {
      order.push(`onChange:${time}`);
      return new Promise<void>((resolve) => {
        resolveChange = resolve;
      });
    });
    const onEvent = jest.fn((event: string) => order.push(`event:${event}`));

    handleDateChange(MIN_DATE, onChange, onEvent);
    expect(onChange).toHaveBeenCalledWith(MIN_DATE);
    expect(onEvent).not.toHaveBeenCalled();

    resolveChange();
    await Promise.resolve();
    await Promise.resolve();
    console.log("[dateCompUtil] handleDateChange order", order);
    expect(order).toEqual([`onChange:${MIN_DATE}`, "event:change"]);
  });
});

describe("disabledDate", () => {
  it.each([
    [DAY_BEFORE_MIN, true],
    [MIN_DATE, false],
    ["2024-01-15", false],
    [MAX_DATE, false],
    [DAY_AFTER_MAX, true],
  ])("with the bounds %s..%s a day %s is disabled: %s", (day, expected) => {
    const result = disabledDate(dayjs(day), MIN_DATE, MAX_DATE);
    console.log("[dateCompUtil] disabledDate", day, result);
    expect(result).toBe(expected);
  });

  it("compares by date, so a time of day on the boundary days stays enabled", () => {
    expect(disabledDate(dayjs("2024-01-20 23:59:59"), MIN_DATE, MAX_DATE)).toBe(false);
    expect(disabledDate(dayjs("2024-01-10 00:00:00"), MIN_DATE, MAX_DATE)).toBe(false);
  });

  it("treats empty bounds as unbounded", () => {
    expect(disabledDate(dayjs("1999-12-31"), "", "")).toBe(false);
    expect(disabledDate(dayjs("2999-12-31"), "", "")).toBe(false);
  });

  it("applies only the bound that is set", () => {
    expect(disabledDate(dayjs(DAY_BEFORE_MIN), MIN_DATE, "")).toBe(true);
    expect(disabledDate(dayjs("2999-01-01"), MIN_DATE, "")).toBe(false);
    expect(disabledDate(dayjs(DAY_AFTER_MAX), "", MAX_DATE)).toBe(true);
    expect(disabledDate(dayjs("1999-01-01"), "", MAX_DATE)).toBe(false);
  });

  it("ignores an unparsable bound", () => {
    expect(disabledDate(dayjs("2024-01-15"), "not a date", "also not")).toBe(false);
  });

  it("returns a falsy result for an invalid current day, and for none", () => {
    expect(disabledDate(dayjs("garbage"), MIN_DATE, MAX_DATE)).toBe(false);
    expect(disabledDate(undefined as any, MIN_DATE, MAX_DATE)).toBeFalsy();
  });

  it("accepts every date format of the parser as a bound", () => {
    expect(disabledDate(dayjs("2024-01-09"), "01/10/2024", "")).toBe(true);
    expect(disabledDate(dayjs("2024-01-10"), "1/10/2024", "")).toBe(false);
    expect(disabledDate(dayjs("2024-01-21"), "", "2024-01-20 10:00:00")).toBe(true);
  });
});

describe("disabledTime", () => {
  const bounded = disabledTime(MIN_TIME, MAX_TIME);

  it("disables the hours before the minimum and after the maximum", () => {
    const hours = bounded.disabledHours();
    console.log("[dateCompUtil] disabled hours", hours);
    expect(hours).toEqual([...range(0, 9), ...range(18, ALL_HOURS)]);
  });

  it("disables nothing without bounds", () => {
    const unbounded = disabledTime("", "");
    expect(unbounded.disabledHours()).toEqual([]);
    expect(unbounded.disabledMinutes(12)).toEqual([]);
    expect(unbounded.disabledSeconds(12, 30)).toEqual([]);
  });

  it("uses only the bound that is set", () => {
    expect(disabledTime(MIN_TIME, "").disabledHours()).toEqual(range(0, 9));
    expect(disabledTime("", MAX_TIME).disabledHours()).toEqual(range(18, ALL_HOURS));
  });

  it("restricts the minutes only inside the boundary hours", () => {
    expect(bounded.disabledMinutes(9)).toEqual(range(0, 30));
    expect(bounded.disabledMinutes(17)).toEqual(range(46, ALL_MINUTES));
    expect(bounded.disabledMinutes(12)).toEqual([]);
  });

  it("restricts the seconds only inside the boundary minute of the boundary hour", () => {
    expect(bounded.disabledSeconds(9, 30)).toEqual(range(0, 15));
    expect(bounded.disabledSeconds(17, 45)).toEqual(range(51, 60));
    expect(bounded.disabledSeconds(9, 31)).toEqual([]);
    expect(bounded.disabledSeconds(10, 30)).toEqual([]);
    expect(bounded.disabledSeconds(17, 44)).toEqual([]);
  });

  it("applies the maximum when only a maximum is set", () => {
    const maxOnly = disabledTime("", MAX_TIME);
    expect(maxOnly.disabledMinutes(17)).toEqual(range(46, ALL_MINUTES));
    expect(maxOnly.disabledSeconds(17, 45)).toEqual(range(51, 60));
  });

  it("ignores unparsable bounds", () => {
    const broken = disabledTime("later", "sooner");
    expect(broken.disabledHours()).toEqual([]);
    expect(broken.disabledMinutes(5)).toEqual([]);
  });

  describe("minimum and maximum in the same hour and minute", () => {
    // setup of COV-DEF-026: the calculated lists
    const sameHourMinutes = disabledTime("10:20:00", "10:40:00").disabledMinutes(10);
    const sameMinuteSeconds = disabledTime("10:20:10", "10:20:40").disabledSeconds(10, 20);

    // precondition of COV-DEF-026 (holds with and without the defect): the minimum's side is restricted
    it("disables the minutes before the minimum and the seconds before the minimum", () => {
      expect(sameHourMinutes).toEqual(expect.arrayContaining(range(0, 20)));
      expect(sameMinuteSeconds).toEqual(expect.arrayContaining(range(0, 10)));
    });

    // COV-DEF-026: disabledMinutes/disabledSeconds return only the minimum's side when minimum and maximum share the hour (minute) (plans/coverage-defects.md)
    it.failing("COV-DEF-026 disables the minutes after the maximum too when minimum and maximum share the hour", () => {
      console.log("[dateCompUtil] same-hour minutes", sameHourMinutes);
      expect(sameHourMinutes).toEqual([...range(0, 20), ...range(41, ALL_MINUTES)]);
    });

    it.failing("COV-DEF-026 disables the seconds after the maximum too when minimum and maximum share the minute", () => {
      console.log("[dateCompUtil] same-minute seconds", sameMinuteSeconds);
      expect(sameMinuteSeconds).toEqual([...range(0, 10), ...range(41, 60)]);
    });
  });
});

describe("styles", () => {
  it("getStyle writes every style value into the css", () => {
    const text = flatten(getStyle(STYLE));
    expect(text).toContain("border-radius: 7px");
    expect(text).toContain("padding: 3px");
    expect(text).toContain("border-color: #111111");
    expect(text).toContain("background-color: #fafafa");
    expect(text).toContain("border-width: 2px");
    expect(text).toContain("border-style: dashed");
    expect(text).toContain("color: #778899");
    expect(text).toContain("border-color: #ff0000");
    expect(text).toContain("background-color: #ff0000");
  });

  it("getStyle keeps the default text colour's icons at the fixed grey", () => {
    const text = flatten(getStyle({ ...STYLE, text: "#222222" }));
    expect(text).toMatch(/ant-picker-separator \{\s*background-color: #fafafa;\s*color: #8B8FA3;/);
      });

  it("getStyle lightens a dark custom text colour for the icons and keeps a light one", () => {
    const dark = flatten(getStyle({ ...STYLE, text: "#000000" }));
    const light = flatten(getStyle({ ...STYLE, text: "#eeeeee" }));
    console.log("[dateCompUtil] dark icon css", dark.match(/ant-picker-suffix[\s\S]{0,200}/)?.[0]);
    // dark: the icon colour differs from the text colour; light: it is the text colour itself
    expect(dark).toMatch(/ant-picker-separator \{\s*background-color: #fafafa;\s*color: #333333;/);
    expect(light).toMatch(/ant-picker-separator \{[^}]*color: #eeeeee;/);
  });

  it("getMobileStyle uses the text, background, radius, border and placeholder values", () => {
    const text = flatten(getMobileStyle(STYLE));
    expect(text).toContain("color: #223344");
    expect(text).toContain("background-color: #fafafa");
    expect(text).toContain("border-radius: 7px");
    expect(text).toContain("border-color: #111111");
    expect(text).toContain("color: #778899");
  });

  it("StyledPickerPanel renders its children with the panel style", () => {
    const { getByText } = render(
      <StyledPickerPanel $style={{ background: "#abcdef", radius: "9px", padding: "4px" } as any}>
        <span>panel body</span>
      </StyledPickerPanel>
    );
    const panel = getByText("panel body").parentElement as HTMLElement;
    expect(panel).toHaveStyle({ background: "#abcdef", "border-radius": "9px", padding: "4px" });
  });
});

describe("parseInputFormats", () => {
  it.each([
    ["YYYY-MM-DD", "YYYY-MM-DD"],
    ["YYYY-MM-DD, DD/MM/YYYY ,MM/DD/YYYY", ["YYYY-MM-DD", "DD/MM/YYYY", "MM/DD/YYYY"]],
    ["", ""],
    [undefined, ""],
  ])("turns %p into %p", (input, expected) => {
    expect(parseInputFormats(input as any)).toEqual(expected);
  });
});

describe("dateRefMethods", () => {
  it("exposes focus and blur and forwards them to the picker ref", () => {
    const focus = jest.fn();
    const blur = jest.fn();
    expect(dateRefMethods.map((m) => m.method.name)).toEqual(["focus", "blur"]);
    const comp = { children: { viewRef: { viewRef: { focus, blur } } } } as any;
    dateRefMethods[0].execute(comp, [{ preventScroll: true }]);
    dateRefMethods[1].execute(comp, []);
    expect(focus).toHaveBeenCalledWith({ preventScroll: true });
    expect(blur).toHaveBeenCalledTimes(1);
  });

  it("does nothing when the picker has no ref yet", () => {
    const comp = { children: { viewRef: { viewRef: null } } } as any;
    expect(() => dateRefMethods[0].execute(comp, [])).not.toThrow();
  });
});
