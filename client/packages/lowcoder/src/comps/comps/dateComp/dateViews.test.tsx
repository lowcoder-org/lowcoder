import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { trans } from "i18n";
import { DateRangeComp, DatePickerComp } from "./dateComp";
import { renderCompView } from "test/compHarness.test.helpers";
import { setupUser } from "test/user.test.helpers";
import {
  editorWithMaxWidth,
  exposedValues,
  FIXED_NOW,
  installEventRecorder,
  MOBILE_APP_WIDTH,
  scriptedEvents,
  useFixedClock,
} from "test/inputComps/dateComp.test.helpers";

const DAY = "2024-03-15";
const NEXT_DAY = "2024-03-20";
const TYPED_DAY = "2024-04-02";
const DAY_TIME = "2024-03-15 10:20:30";
const MIN_DAY = "2024-03-10";
const MAX_DAY = "2024-03-25";
const TIME_ZONE_OPTION_INDEX = 5;
const DROPDOWN_OPTION = ".ant-select-item-option";
const FOOTER_SELECT = ".ant-picker-footer .ant-select-selector";

const textbox = () => screen.getByRole("textbox") as HTMLInputElement;
const textboxes = () => screen.getAllByRole("textbox") as HTMLInputElement[];
const cell = (title: string) => document.querySelector(`td[title="${title}"]`) as HTMLElement;
const open = (user: ReturnType<typeof setupUser>, index = 0) => user.click(screen.getAllByRole("textbox")[index]);

/** Picks the option of the time-zone select in the footer whose text is `label` (first entries only: the list is virtual). */
function chooseTimeZoneByLabel(label: string) {
  fireEvent.mouseDown(document.querySelector(FOOTER_SELECT) as HTMLElement);
  const option = Array.from(document.querySelectorAll(DROPDOWN_OPTION)).find((node) => node.textContent === label);
  fireEvent.click(option as HTMLElement);
}

/** Picks an option of the time-zone select in the picker footer (events fired directly: see the comment below). */
function chooseTimeZone(index: number) {
  // The footer select lives in a popup that closes on a real mousedown outside of it, and the select's own dropdown is
  // a separate portal, so user-event's pointer sequence closes the footer first. fireEvent drives the select alone.
  fireEvent.mouseDown(document.querySelector(FOOTER_SELECT) as HTMLElement);
  fireEvent.click(document.querySelectorAll(DROPDOWN_OPTION)[index] as HTMLElement);
}

describe("DatePickerComp view", () => {
  it("shows the default value in the input", async () => {
    await renderCompView(DatePickerComp, { defaultValue: DAY });
    expect(textbox()).toHaveValue(DAY);
  });

  it("shows the placeholder text of an empty picker", async () => {
    await renderCompView(DatePickerComp, { placeholder: "Pick a day" });
    expect(textbox()).toHaveValue("");
    expect(textbox()).toHaveAttribute("placeholder", "Pick a day");
  });

  it("falls back to the translated placeholder", async () => {
    await renderCompView(DatePickerComp, {});
    expect(textbox()).toHaveAttribute("placeholder", trans("date.placeholder"));
  });

  it("shows nothing for an unparsable default value", async () => {
    await renderCompView(DatePickerComp, { defaultValue: "garbage" });
    expect(textbox()).toHaveValue("");
  });

  it("sets the value and fires change, focus and blur when the user types a date", async () => {
    const fired = installEventRecorder();
    const user = setupUser();
    const rendered = await renderCompView(DatePickerComp, {
      defaultValue: DAY,
      onEvent: scriptedEvents("change", "focus", "blur"),
    });
    await open(user);
    await user.clear(textbox());
    await user.type(textbox(), `${TYPED_DAY}{Enter}`);
    await waitFor(() => expect(exposedValues(rendered.comp()).value).toBe(TYPED_DAY));
    await user.tab();
    await waitFor(() => expect(fired).toEqual(expect.arrayContaining(["focus", "change", "blur"])));
    console.log("[DatePickerComp] events", fired);
    expect(textbox()).toHaveValue(TYPED_DAY);
  });

  it("sets the value when the user picks a day in the panel", async () => {
    const user = setupUser();
    const rendered = await renderCompView(DatePickerComp, { defaultValue: DAY });
    await open(user);
    await user.click(cell(NEXT_DAY));
    await waitFor(() => expect(exposedValues(rendered.comp()).value).toBe(NEXT_DAY));
    expect(textbox()).toHaveValue(NEXT_DAY);
  });

  it("clears the value and fires change when the user clears the input", async () => {
    const fired = installEventRecorder();
    const user = setupUser();
    const rendered = await renderCompView(DatePickerComp, { defaultValue: DAY, onEvent: scriptedEvents("change") });
    await user.hover(textbox());
    await user.click(document.querySelector(".ant-picker-clear") as HTMLElement);
    await waitFor(() => expect(exposedValues(rendered.comp()).value).toBeNull());
    expect(textbox()).toHaveValue("");
    expect(fired).toContain("change");
  });

  it("does not accept input when disabled", async () => {
    await renderCompView(DatePickerComp, { defaultValue: DAY, disabled: "true" });
    expect(textbox()).toBeDisabled();
  });

  it("passes the tab index to the input only when it is a number", async () => {
    await renderCompView(DatePickerComp, { defaultValue: DAY, tabIndex: "3" });
    expect(textbox()).toHaveAttribute("tabindex", "3");
  });

  it("disables the days outside the minimum and maximum, and a click on one changes nothing", async () => {
    const user = setupUser();
    const rendered = await renderCompView(DatePickerComp, { defaultValue: DAY, minDate: MIN_DAY, maxDate: MAX_DAY });
    await open(user);
    expect(cell("2024-03-09")).toHaveClass("ant-picker-cell-disabled");
    expect(cell(MIN_DAY)).not.toHaveClass("ant-picker-cell-disabled");
    expect(cell(MAX_DAY)).not.toHaveClass("ant-picker-cell-disabled");
    expect(cell("2024-03-26")).toHaveClass("ant-picker-cell-disabled");
    await user.click(cell("2024-03-26"));
    expect(exposedValues(rendered.comp()).value).toBe(DAY);
  });

  it("with showTime and a date-time input format, keeps the time of a typed value", async () => {
    const user = setupUser();
    const rendered = await renderCompView(DatePickerComp, {
      defaultValue: DAY_TIME,
      showTime: true,
      inputFormat: "YYYY-MM-DD HH:mm:ss",
    });
    expect(textbox()).toHaveValue(DAY_TIME);
    await open(user);
    await user.clear(textbox());
    await user.type(textbox(), "2024-03-20 11:12:13{Enter}");
    await waitFor(() => expect(exposedValues(rendered.comp()).value).toBe("2024-03-20 11:12:13"));
  });

  it("accepts every format of a comma-separated input format, showing the first", async () => {
    const user = setupUser();
    const rendered = await renderCompView(DatePickerComp, { defaultValue: DAY, inputFormat: "DD.MM.YYYY, YYYY/MM/DD" });
    expect(textbox()).toHaveValue("15.03.2024");
    await open(user);
    await user.clear(textbox());
    await user.type(textbox(), "2024/04/02{Enter}");
    await waitFor(() => expect(exposedValues(rendered.comp()).value).toBe(TYPED_DAY));
    expect(textbox()).toHaveValue("02.04.2024");
  });

  it("picks the first day of the chosen month in the month mode", async () => {
    const user = setupUser();
    const rendered = await renderCompView(DatePickerComp, { defaultValue: DAY, pickerMode: "month" });
    await open(user);
    await user.click(cell("2024-07"));
    await waitFor(() => expect(exposedValues(rendered.comp()).value).toBe("2024-07-01"));
  });

  it("picks the first month of the chosen quarter in the quarter mode", async () => {
    const user = setupUser();
    const rendered = await renderCompView(DatePickerComp, { defaultValue: DAY, pickerMode: "quarter" });
    await open(user);
    await user.click(cell("2024-Q3"));
    await waitFor(() => expect(exposedValues(rendered.comp()).value).toBe("2024-07-01"));
  });

  it("picks the Sunday of the chosen week in the week mode", async () => {
    const user = setupUser();
    const rendered = await renderCompView(DatePickerComp, { defaultValue: DAY, pickerMode: "week" });
    await open(user);
    await user.click(cell(NEXT_DAY));
    await waitFor(() => expect(exposedValues(rendered.comp()).value).toBe("2024-03-17"));
  });

  describe("choosing 2026 in the year mode", () => {
    let rendered: Awaited<ReturnType<typeof renderCompView<typeof DatePickerComp>>>;
    // setup of COV-DEF-027: open the year panel and choose 2026
    beforeEach(async () => {
      const user = setupUser();
      rendered = await renderCompView(DatePickerComp, { defaultValue: DAY, pickerMode: "year" });
      await open(user);
      await user.click(cell("2026"));
      await waitFor(() => expect(exposedValues(rendered.comp()).value).toMatch(/^2026-/));
    });

    // precondition of COV-DEF-027 (holds with and without the defect): the chosen year is set
    it("sets the chosen year", () => {
      expect(exposedValues(rendered.comp()).value).toMatch(/^2026-/);
    });

    // COV-DEF-027: the year picker mode selects February 1st instead of January 1st (plans/coverage-defects.md)
    it.failing("COV-DEF-027 picks the first day of the chosen year", () => {
      const value = exposedValues(rendered.comp()).value;
      console.log("[DatePickerComp] year mode value", value);
      expect(value).toBe("2026-01-01");
    });
  });

  it("selects today at the fixed clock with the Today button of the panel", async () => {
    useFixedClock(FIXED_NOW);
    const user = setupUser({ fakeTimers: true });
    const rendered = await renderCompView(DatePickerComp, {});
    await open(user);
    await user.click(screen.getByText("Today"));
    await waitFor(() => expect(exposedValues(rendered.comp()).value).toBe("2024-06-15"));
  });

  it("shows the time-zone select in the footer only for UserChoice", async () => {
    const user = setupUser();
    await renderCompView(DatePickerComp, { defaultValue: DAY, timeZone: "Asia/Tokyo" });
    await open(user);
    expect(document.querySelector(FOOTER_SELECT)).toBeNull();
  });

  it("applies the time zone chosen in the footer select for UserChoice", async () => {
    const user = setupUser();
    const rendered = await renderCompView(DatePickerComp, { defaultValue: DAY, timeZone: "UserChoice" });
    await open(user);
    expect(document.querySelector(FOOTER_SELECT)).not.toBeNull();
    chooseTimeZone(TIME_ZONE_OPTION_INDEX);
    await waitFor(() => expect(exposedValues(rendered.comp()).timeZone.TimeZone).toBe("America/Los_Angeles"));
  });

  describe("after choosing the UTC-12:00 option in the footer select", () => {
    let rendered: Awaited<ReturnType<typeof renderCompView>>;
    const label = trans("timeZone.UTC-12:00");
    // setup of COV-DEF-028: open the picker and choose the UTC-12:00 option by its label
    beforeEach(async () => {
      const user = setupUser();
      rendered = await renderCompView(DatePickerComp, { defaultValue: DAY, timeZone: "UserChoice" });
      await open(user);
      chooseTimeZoneByLabel(label);
      await rendered.settle();
    });

    // precondition of COV-DEF-028 (holds with and without the defect): the select shows the chosen option
    it("the footer select shows the chosen option", () => {
      expect(document.querySelector(".ant-picker-footer .ant-select-selection-item")).toHaveTextContent(label);
    });

    // COV-DEF-028: the UTC-12:00 time-zone option is not an IANA zone (plans/coverage-defects.md)
    it.failing("COV-DEF-028 applies the UTC-12:00 option: the exposed zone has a -12:00 offset", () => {
      const info = exposedValues(rendered.comp()).timeZone;
      console.log("[DatePickerComp] exposed zone after choosing UTC-12:00", info);
      expect(info.Offset).toBe("-12:00");
    });
  });

  it("shows the required message of an empty required picker only when asked to", async () => {
    await renderCompView(DatePickerComp, { required: true });
    expect(screen.queryByText(trans("prop.required"))).toBeNull();
  });

  it("shows the required message with showValidationWhenEmpty", async () => {
    await renderCompView(DatePickerComp, { required: true, showValidationWhenEmpty: true });
    expect(screen.getByText(trans("prop.required"))).toBeInTheDocument();
  });

  it("shows a custom rule message", async () => {
    await renderCompView(DatePickerComp, { defaultValue: DAY, customRule: "Not on holidays" });
    expect(screen.getByText("Not on holidays")).toBeInTheDocument();
  });
});

describe("DateRangeComp view", () => {
  it("shows the default start and end", async () => {
    await renderCompView(DateRangeComp, { defaultStart: DAY, defaultEnd: NEXT_DAY });
    expect(textboxes().map((input) => input.value)).toEqual([DAY, NEXT_DAY]);
  });

  it("shows the placeholder in both inputs of an empty range", async () => {
    await renderCompView(DateRangeComp, { placeholder: "Pick" });
    expect(textboxes().map((input) => input.getAttribute("placeholder"))).toEqual(["Pick", "Pick"]);
  });

  it("sets start and end from two days picked in the panel and fires change", async () => {
    const fired = installEventRecorder();
    const user = setupUser();
    const rendered = await renderCompView(DateRangeComp, {
      defaultStart: DAY,
      defaultEnd: NEXT_DAY,
      onEvent: scriptedEvents("change"),
    });
    await open(user, 0);
    await user.click(cell("2024-03-12"));
    await user.click(cell("2024-03-22"));
    await waitFor(() => {
      const exposed = exposedValues(rendered.comp());
      expect([exposed.start, exposed.end]).toEqual(["2024-03-12", "2024-03-22"]);
    });
    expect(fired).toContain("change");
    expect(textboxes().map((input) => input.value)).toEqual(["2024-03-12", "2024-03-22"]);
  });

  it("disables the days outside the minimum and maximum", async () => {
    const user = setupUser();
    await renderCompView(DateRangeComp, { defaultStart: DAY, defaultEnd: NEXT_DAY, minDate: MIN_DAY, maxDate: MAX_DAY });
    await open(user, 0);
    expect(cell("2024-03-09")).toHaveClass("ant-picker-cell-disabled");
    expect(cell("2024-03-26")).toHaveClass("ant-picker-cell-disabled");
    expect(cell(DAY)).not.toHaveClass("ant-picker-cell-disabled");
  });

  it("cannot be edited when disabled", async () => {
    await renderCompView(DateRangeComp, { defaultStart: DAY, defaultEnd: NEXT_DAY, disabled: "true" });
    textboxes().forEach((input) => expect(input).toBeDisabled());
  });

  it("applies the time zone chosen in the footer select for UserChoice", async () => {
    const user = setupUser();
    const rendered = await renderCompView(DateRangeComp, {
      defaultStart: DAY,
      defaultEnd: NEXT_DAY,
      timeZone: "UserChoice",
    });
    await open(user, 0);
    chooseTimeZone(TIME_ZONE_OPTION_INDEX);
    await waitFor(() => expect(exposedValues(rendered.comp()).timeZone.TimeZone).toBe("America/Los_Angeles"));
  });

  it("shows no time-zone select for a fixed zone", async () => {
    const user = setupUser();
    await renderCompView(DateRangeComp, { defaultStart: DAY, defaultEnd: NEXT_DAY, timeZone: "Asia/Tokyo" });
    await open(user, 0);
    expect(document.querySelector(FOOTER_SELECT)).toBeNull();
  });

  it("clears both bounds and fires change when the user clears the range", async () => {
    const fired = installEventRecorder();
    const user = setupUser();
    const rendered = await renderCompView(DateRangeComp, {
      defaultStart: DAY,
      defaultEnd: NEXT_DAY,
      onEvent: scriptedEvents("change"),
    });
    await user.hover(textboxes()[0]);
    await user.click(document.querySelector(".ant-picker-clear") as HTMLElement);
    await waitFor(() => {
      const exposed = exposedValues(rendered.comp());
      expect([exposed.start, exposed.end]).toEqual([null, null]);
    });
    expect(fired).toContain("change");
  });

  it("keeps the end bound when the user opens the month panel from the calendar header", async () => {
    const user = setupUser();
    const rendered = await renderCompView(DateRangeComp, { defaultStart: DAY, defaultEnd: NEXT_DAY });
    await open(user, 0);
    await user.click(document.querySelector(".ant-picker-month-btn") as HTMLElement);
    await rendered.settle();
    expect(exposedValues(rendered.comp()).end).toBe(NEXT_DAY);
    expect(document.querySelector(".ant-picker-month-panel")).not.toBeNull();
  });

  it("shows the required message when only the start bound is missing", async () => {
    await renderCompView(DateRangeComp, { required: true, defaultEnd: DAY, showValidationWhenEmpty: true });
    expect(screen.getByText(trans("prop.required"))).toBeInTheDocument();
  });

  it("shows the required message when only the end bound is missing", async () => {
    await renderCompView(DateRangeComp, { required: true, defaultStart: DAY, showValidationWhenEmpty: true });
    expect(screen.getByText(trans("prop.required"))).toBeInTheDocument();
  });
});

describe("date comps on a mobile-sized app", () => {
  const mobile = () => ({ editor: editorWithMaxWidth(MOBILE_APP_WIDTH) });

  it("DatePickerComp shows the date as text, or the placeholder, instead of an input", async () => {
    await renderCompView(DatePickerComp, { defaultValue: DAY }, mobile());
    expect(await screen.findByText(DAY)).toBeInTheDocument();
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("DatePickerComp shows the translated placeholder when empty", async () => {
    await renderCompView(DatePickerComp, {}, mobile());
    expect(await screen.findByText(trans("date.placeholder"))).toBeInTheDocument();
  });

  it("DatePickerComp shows the time too with showTime", async () => {
    await renderCompView(DatePickerComp, { defaultValue: DAY_TIME, showTime: true }, mobile());
    expect(await screen.findByText(DAY_TIME)).toBeInTheDocument();
  });

  it("DatePickerComp shows the value in the format property", async () => {
    await renderCompView(DatePickerComp, { defaultValue: DAY, format: "DD.MM.YYYY" }, mobile());
    expect(await screen.findByText("15.03.2024")).toBeInTheDocument();
  });

  it("DateRangeComp shows both bounds as text", async () => {
    await renderCompView(DateRangeComp, { defaultStart: DAY, defaultEnd: NEXT_DAY }, mobile());
    expect(await screen.findByText(DAY)).toBeInTheDocument();
    expect(screen.getByText(NEXT_DAY)).toBeInTheDocument();
  });

  it("DateRangeComp shows the start and end placeholders for an empty range", async () => {
    await renderCompView(DateRangeComp, {}, mobile());
    expect(await screen.findByText(trans("date.startDate"))).toBeInTheDocument();
    expect(screen.getByText(trans("date.endDate"))).toBeInTheDocument();
  });
});
