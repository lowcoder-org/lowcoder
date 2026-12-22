import { fireEvent, screen, waitFor } from "@testing-library/react";
import { trans } from "i18n";
import { TimePickerComp, TimeRangeComp } from "./timeComp";
import { renderCompView } from "test/compHarness.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { exposedValues, installEventRecorder, scriptedEvents } from "test/inputComps/dateComp.test.helpers";

const TIME = "10:20:30";
const TIME_END = "18:45:00";
const TYPED_TIME = "07:08:09";
const MIN_TIME = "09:30:15";
const MAX_TIME = "17:45:50";
const TIME_ZONE_OPTION_INDEX = 5;
const DROPDOWN_OPTION = ".ant-select-item-option";
const FOOTER_SELECT = ".ant-picker-footer .ant-select-selector";

const textbox = () => screen.getByRole("textbox") as HTMLInputElement;
const textboxes = () => screen.getAllByRole("textbox") as HTMLInputElement[];
const open = (user: ReturnType<typeof setupUser>, index = 0) => user.click(screen.getAllByRole("textbox")[index]);
/** The numbers of one column of the open time panel (0 hours, 1 minutes, 2 seconds). */
const column = (index: number) =>
  Array.from(document.querySelectorAll(".ant-picker-time-panel-column")[index].querySelectorAll("li")).map((li) => li.textContent);

/** Picks the option of the time-zone select in the footer whose text is `label` (first entries only: the list is virtual). */
function chooseTimeZoneByLabel(label: string) {
  fireEvent.mouseDown(document.querySelector(FOOTER_SELECT) as HTMLElement);
  const option = Array.from(document.querySelectorAll(DROPDOWN_OPTION)).find((node) => node.textContent === label);
  fireEvent.click(option as HTMLElement);
}

/** The footer select lives in a popup that closes on a real mousedown outside of it; fireEvent drives the select alone. */
function chooseTimeZone(index: number) {
  fireEvent.mouseDown(document.querySelector(FOOTER_SELECT) as HTMLElement);
  fireEvent.click(document.querySelectorAll(DROPDOWN_OPTION)[index] as HTMLElement);
}

describe("TimePickerComp view", () => {
  it("shows the default time", async () => {
    await renderCompView(TimePickerComp, { defaultValue: TIME });
    expect(textbox()).toHaveValue(TIME);
  });

  it("shows the placeholder of an empty picker", async () => {
    await renderCompView(TimePickerComp, {});
    expect(textbox()).toHaveValue("");
    expect(textbox()).toHaveAttribute("placeholder", trans("time.placeholder"));
  });

  it("shows nothing for an unparsable default time", async () => {
    await renderCompView(TimePickerComp, { defaultValue: "garbage" });
    expect(textbox()).toHaveValue("");
  });

  it("shows the time in the input format", async () => {
    await renderCompView(TimePickerComp, { defaultValue: TIME, inputFormat: "HH:mm" });
    expect(textbox()).toHaveValue("10:20");
  });

  it("sets the value and fires change, focus and blur when the user types a time", async () => {
    const fired = installEventRecorder();
    const user = setupUser();
    const rendered = await renderCompView(TimePickerComp, {
      defaultValue: TIME,
      onEvent: scriptedEvents("change", "focus", "blur"),
    });
    await open(user);
    await user.clear(textbox());
    await user.type(textbox(), `${TYPED_TIME}{Enter}`);
    await waitFor(() => expect(exposedValues(rendered.comp()).value).toBe(TYPED_TIME));
    await user.tab();
    await waitFor(() => expect(fired).toEqual(expect.arrayContaining(["focus", "change", "blur"])));
    console.log("[TimePickerComp] events", fired);
  });

  it("sets the value when the user picks the hour, minute and second in the panel", async () => {
    const user = setupUser();
    const rendered = await renderCompView(TimePickerComp, { defaultValue: TIME });
    await open(user);
    const cellOf = (columnIndex: number, text: string) =>
      Array.from(document.querySelectorAll(".ant-picker-time-panel-column")[columnIndex].querySelectorAll("li")).find(
        (li) => li.textContent === text
      ) as HTMLElement;
    await user.click(cellOf(0, "13"));
    await user.click(cellOf(1, "05"));
    await user.click(cellOf(2, "07"));
    await user.click(screen.getByText(trans("ok")));
    await waitFor(() => expect(exposedValues(rendered.comp()).value).toBe("13:05:07"));
  });

  it("clears the value and fires change when the user clears the input", async () => {
    const fired = installEventRecorder();
    const user = setupUser();
    const rendered = await renderCompView(TimePickerComp, { defaultValue: TIME, onEvent: scriptedEvents("change") });
    await user.hover(textbox());
    await user.click(document.querySelector(".ant-picker-clear") as HTMLElement);
    await waitFor(() => expect(exposedValues(rendered.comp()).value).toBe(""));
    expect(fired).toContain("change");
  });

  it("hides the hours, minutes and seconds outside the minimum and maximum time", async () => {
    const user = setupUser();
    await renderCompView(TimePickerComp, { defaultValue: "09:30:15", minTime: MIN_TIME, maxTime: MAX_TIME });
    await open(user);
    expect(column(0)[0]).toBe("09");
    expect(column(0)[column(0).length - 1]).toBe("17");
    expect(column(1)[0]).toBe("30");
    expect(column(2)[0]).toBe("15");
  });

  it("applies the minute step of the picker", async () => {
    const user = setupUser();
    await renderCompView(TimePickerComp, { defaultValue: "10:15:00", minuteStep: 15 });
    await open(user);
    expect(column(1)).toEqual(["00", "15", "30", "45"]);
  });

  it("cannot be edited when disabled", async () => {
    await renderCompView(TimePickerComp, { defaultValue: TIME, disabled: "true" });
    expect(textbox()).toBeDisabled();
  });

  it("passes a numeric tab index to the input", async () => {
    await renderCompView(TimePickerComp, { defaultValue: TIME, tabIndex: "2" });
    expect(textbox()).toHaveAttribute("tabindex", "2");
  });

  it("shows the time-zone select in the footer only for UserChoice", async () => {
    const user = setupUser();
    await renderCompView(TimePickerComp, { defaultValue: TIME, timeZone: "Asia/Tokyo" });
    await open(user);
    expect(document.querySelector(FOOTER_SELECT)).toBeNull();
  });

  it("applies the time zone chosen in the footer select for UserChoice", async () => {
    const user = setupUser();
    const rendered = await renderCompView(TimePickerComp, { defaultValue: TIME, timeZone: "UserChoice" });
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
      rendered = await renderCompView(TimePickerComp, { defaultValue: TIME, timeZone: "UserChoice" });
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
      console.log("[TimePickerComp] exposed zone after choosing UTC-12:00", info);
      expect(info.Offset).toBe("-12:00");
    });
  });

  it("shows the required message with showValidationWhenEmpty", async () => {
    await renderCompView(TimePickerComp, { required: true, showValidationWhenEmpty: true });
    expect(screen.getByText(trans("prop.required"))).toBeInTheDocument();
  });

  it("shows a custom rule message", async () => {
    await renderCompView(TimePickerComp, { defaultValue: TIME, customRule: "Not at night" });
    expect(screen.getByText("Not at night")).toBeInTheDocument();
  });
});

describe("TimeRangeComp view", () => {
  it("shows the default start and end", async () => {
    await renderCompView(TimeRangeComp, { defaultStart: TIME, defaultEnd: TIME_END });
    expect(textboxes().map((input) => input.value)).toEqual([TIME, TIME_END]);
  });

  it("shows the placeholder in both inputs of an empty range", async () => {
    await renderCompView(TimeRangeComp, { placeholder: "Pick" });
    expect(textboxes().map((input) => input.getAttribute("placeholder"))).toEqual(["Pick", "Pick"]);
  });

  it("sets start and end from typed times and fires change", async () => {
    const fired = installEventRecorder();
    const user = setupUser();
    const rendered = await renderCompView(TimeRangeComp, {
      defaultStart: TIME,
      defaultEnd: TIME_END,
      onEvent: scriptedEvents("change"),
    });
    await open(user, 0);
    await user.clear(textboxes()[0]);
    await user.type(textboxes()[0], "08:00:00{Enter}");
    await user.clear(textboxes()[1]);
    await user.type(textboxes()[1], "20:00:00{Enter}");
    await waitFor(() => {
      const exposed = exposedValues(rendered.comp());
      expect([exposed.start, exposed.end]).toEqual(["08:00:00", "20:00:00"]);
    });
    expect(fired).toContain("change");
  });

  it("cannot be edited when disabled", async () => {
    await renderCompView(TimeRangeComp, { defaultStart: TIME, defaultEnd: TIME_END, disabled: "true" });
    textboxes().forEach((input) => expect(input).toBeDisabled());
  });

  it("applies the time zone chosen in the footer select for UserChoice", async () => {
    const user = setupUser();
    const rendered = await renderCompView(TimeRangeComp, {
      defaultStart: TIME,
      defaultEnd: TIME_END,
      timeZone: "UserChoice",
    });
    await open(user, 0);
    chooseTimeZone(TIME_ZONE_OPTION_INDEX);
    await waitFor(() => expect(exposedValues(rendered.comp()).timeZone.TimeZone).toBe("America/Los_Angeles"));
  });

  it("shows no time-zone select for a fixed zone", async () => {
    const user = setupUser();
    await renderCompView(TimeRangeComp, { defaultStart: TIME, defaultEnd: TIME_END, timeZone: "Asia/Tokyo" });
    await open(user, 0);
    expect(document.querySelector(FOOTER_SELECT)).toBeNull();
  });

  it("shows the required message when only the end bound is missing", async () => {
    await renderCompView(TimeRangeComp, { required: true, defaultStart: TIME, showValidationWhenEmpty: true });
    expect(screen.getByText(trans("prop.required"))).toBeInTheDocument();
  });

  it("shows the required message when only the start bound is missing", async () => {
    await renderCompView(TimeRangeComp, { required: true, defaultEnd: TIME, showValidationWhenEmpty: true });
    expect(screen.getByText(trans("prop.required"))).toBeInTheDocument();
  });

  it("clears both bounds and fires change when the user clears the range", async () => {
    const fired = installEventRecorder();
    const user = setupUser();
    const rendered = await renderCompView(TimeRangeComp, {
      defaultStart: TIME,
      defaultEnd: TIME_END,
      onEvent: scriptedEvents("change"),
    });
    await user.hover(textboxes()[0]);
    await user.click(document.querySelector(".ant-picker-clear") as HTMLElement);
    await waitFor(() => {
      const exposed = exposedValues(rendered.comp());
      expect([exposed.start, exposed.end]).toEqual(["", ""]);
    });
    expect(fired).toContain("change");
  });
});
