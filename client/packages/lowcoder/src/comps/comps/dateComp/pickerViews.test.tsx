import { render, screen } from "@testing-library/react";
import { DateUIView } from "./dateUIView";
import { DateRangeUIView } from "./dateRangeUIView";
import { TimeUIView } from "./timeUIView";
import { TimeRangeUIView } from "./timeRangeUIView";

// The four picker views rendered on their own, with the placeholder shapes their props type allows (a string, a pair,
// nothing). The comps always hand over a pair, so the other shapes are only reachable here.

const PLACEHOLDER = "Pick one";
const PAIR: [string, string] = ["From here", "Until there"];
const DEFAULT_START_PLACEHOLDER = "Start Date";
const DEFAULT_END_PLACEHOLDER = "End Date";

const baseProps = {
  $style: {},
  $childrenInputFieldStyle: {},
  disabledTime: () => ({ disabledHours: () => [], disabledMinutes: () => [], disabledSeconds: () => [] }),
  onFocus: jest.fn(),
  onBlur: jest.fn(),
  onChange: jest.fn(),
  timeZone: "Asia/Tokyo",
  minDate: "",
  maxDate: "",
  inputFormat: "YYYY-MM-DD",
  pickerMode: "date",
  suffixIcon: <span />,
} as any;

const placeholders = () => (screen.getAllByRole("textbox") as HTMLInputElement[]).map((input) => input.getAttribute("placeholder"));

describe("DateUIView placeholder", () => {
  it.each([
    ["a string", PLACEHOLDER, PLACEHOLDER],
    ["a pair, of which the first is used", PAIR, PAIR[0]],
    ["nothing, which leaves antd\'s own placeholder", undefined, "Select date"],
  ])("takes %s", (_name, placeholder, expected) => {
    render(<DateUIView {...baseProps} onClickDateTimeZone={jest.fn()} value={null} placeholder={placeholder as any} />);
    expect(placeholders()).toEqual([expected]);
  });
});

describe("DateRangeUIView placeholder", () => {
  const props = { ...baseProps, start: null, end: null, onPanelChange: jest.fn(), onClickDateRangeTimeZone: jest.fn() };

  it.each([
    ["a string for both inputs", PLACEHOLDER, [PLACEHOLDER, PLACEHOLDER]],
    ["a pair", PAIR, PAIR],
    ["nothing, which falls back to the start and end defaults", undefined, [DEFAULT_START_PLACEHOLDER, DEFAULT_END_PLACEHOLDER]],
  ])("takes %s", (_name, placeholder, expected) => {
    render(<DateRangeUIView {...props} placeholder={placeholder as any} />);
    expect(placeholders()).toEqual(expected);
  });
});

describe("TimeUIView placeholder", () => {
  const props = { ...baseProps, inputFormat: "HH:mm:ss", handleTimeZoneChange: jest.fn() };

  it.each([
    ["a string", PLACEHOLDER, PLACEHOLDER],
    ["a pair, of which the first is used", PAIR, PAIR[0]],
    ["nothing, which leaves antd\'s own placeholder", undefined, "Select time"],
  ])("takes %s", (_name, placeholder, expected) => {
    render(<TimeUIView {...props} value={null} placeholder={placeholder as any} />);
    expect(placeholders()).toEqual([expected]);
  });
});

describe("TimeRangeUIView placeholder", () => {
  const props = { ...baseProps, inputFormat: "HH:mm:ss", start: null, end: null, handleTimeRangeZoneChange: jest.fn() };

  it.each([
    ["a string for both inputs", PLACEHOLDER, [PLACEHOLDER, PLACEHOLDER]],
    ["a pair", PAIR, PAIR],
    ["nothing, which falls back to the start and end defaults", undefined, [DEFAULT_START_PLACEHOLDER, DEFAULT_END_PLACEHOLDER]],
  ])("takes %s", (_name, placeholder, expected) => {
    render(<TimeRangeUIView {...props} placeholder={placeholder as any} />);
    expect(placeholders()).toEqual(expected);
  });
});
