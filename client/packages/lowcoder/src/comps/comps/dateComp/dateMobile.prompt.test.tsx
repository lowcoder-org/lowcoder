import { screen, waitFor } from "@testing-library/react";
import MobileDatePicker from "antd-mobile/es/components/date-picker";
import MobilePicker from "antd-mobile/es/components/picker";
import { trans } from "i18n";
import { CanvasContainerID } from "constants/domLocators";
import { DateRangeComp, DatePickerComp } from "./dateComp";
import { TimePickerComp, TimeRangeComp } from "./timeComp";
import { renderCompView } from "test/compHarness.test.helpers";
import { setupUser } from "test/user.test.helpers";
import {
  editorWithMaxWidth,
  exposedValues,
  installEventRecorder,
  MOBILE_APP_WIDTH,
  scriptedEvents,
} from "test/inputComps/dateComp.test.helpers";

// The options the mobile views open the antd-mobile popups with. The popups themselves are a third-party boundary that
// needs layout jsdom lacks (see dateMobile.test.tsx for the real ones), so `prompt` is replaced by a recorder here and the
// test calls the callbacks the view handed over, as the popup would.
jest.mock("antd-mobile/es/components/date-picker", () => ({ __esModule: true, default: { prompt: jest.fn() } }));
jest.mock("antd-mobile/es/components/picker", () => ({ __esModule: true, default: { prompt: jest.fn() } }));

const datePrompt = MobileDatePicker.prompt as unknown as jest.Mock;
const timePrompt = MobilePicker.prompt as unknown as jest.Mock;

const DAY = "2024-03-15";
const MIN_DAY = "2024-03-10";
const MAX_DAY = "2024-03-25";
const MIN_TIME = "09:30:15";
const MAX_TIME = "17:45:50";
const TIME = "10:20:30";
const TIME_END = "18:45:00";

const mobile = () => ({ editor: editorWithMaxWidth(MOBILE_APP_WIDTH) });
const lastOptions = (prompt: jest.Mock) => prompt.mock.calls[prompt.mock.calls.length - 1][0];
const labels = (column: Array<{ label: string }>) => column.map((item) => item.label);

async function openDate(value: Record<string, unknown>, text = DAY) {
  const user = setupUser();
  const rendered = await renderCompView(DatePickerComp, value as any, mobile());
  await user.click(await screen.findByText(text));
  await waitFor(() => expect(datePrompt).toHaveBeenCalled());
  return { rendered, options: lastOptions(datePrompt) };
}

async function openTime(Comp: any, value: Record<string, unknown>, text: string) {
  const user = setupUser();
  const rendered = await renderCompView(Comp, value as any, mobile());
  await user.click(await screen.findByText(text));
  await waitFor(() => expect(timePrompt).toHaveBeenCalled());
  return { rendered, options: lastOptions(timePrompt) };
}

describe("mobile date popup options", () => {
  it("passes the translated button texts, the bounds as dates, the day precision and the shown date", async () => {
    const { options } = await openDate({ defaultValue: DAY, minDate: MIN_DAY, maxDate: MAX_DAY });
    console.log("[date prompt] options", { min: options.min, max: options.max, precision: options.precision });
    expect(options.cancelText).toBe(trans("cancel"));
    expect(options.confirmText).toBe(trans("ok"));
    expect(options.min).toEqual(new Date(2024, 2, 10));
    expect(options.max).toEqual(new Date(2024, 2, 25));
    expect(options.precision).toBe("day");
    expect(options.defaultValue).toEqual(new Date(2024, 2, 15));
  });

  it("uses the second precision with showTime", async () => {
    const { options } = await openDate({ defaultValue: "2024-03-15 10:20:30", showTime: true }, "2024-03-15 10:20:30");
    expect(options.precision).toBe("second");
    expect(options.defaultValue).toEqual(new Date(2024, 2, 15, 10, 20, 30));
  });

  describe("with no minimum and maximum date", () => {
    let options: any;
    // setup of COV-DEF-030: open the popup of an unbounded picker
    beforeEach(async () => {
      options = (await openDate({ defaultValue: DAY })).options;
    });

    // precondition of COV-DEF-030 (holds with and without the defect): the popup is opened with the shown date
    it("opens with the shown date", () => {
      expect(options.defaultValue).toEqual(new Date(2024, 2, 15));
    });

    // COV-DEF-030: the mobile date popup collapses to 1970-01-01 when no minimum and maximum date are set (plans/coverage-defects.md)
    it.failing("COV-DEF-030 passes no bounds when no minimum and maximum date are set", () => {
      console.log("[date prompt] unbounded options", { min: options.min, max: options.max });
      expect(options.min).toBeUndefined();
      expect(options.max).toBeUndefined();
    });
  });

  it("opens the popup inside the canvas container when there is one, and in the body otherwise", async () => {
    const { options } = await openDate({ defaultValue: DAY });
    expect(options.getContainer()).toBe(document.body);
    const canvas = document.createElement("div");
    canvas.id = CanvasContainerID;
    document.body.appendChild(canvas);
    try {
      expect(options.getContainer()).toBe(canvas);
    } finally {
      canvas.remove();
    }
  });

  it("filters the hours, minutes and seconds outside the minimum and maximum time", async () => {
    const { options } = await openDate({ defaultValue: "2024-03-15 10:00:00", showTime: true, minTime: MIN_TIME, maxTime: MAX_TIME }, "2024-03-15 10:00:00");
    const { filter } = options;
    expect([8, 9, 10, 17, 18].map((hour) => filter.hour(hour))).toEqual([false, true, true, true, false]);
    expect(filter.minute(29, { date: new Date(2024, 2, 15, 9) })).toBe(false);
    expect(filter.minute(30, { date: new Date(2024, 2, 15, 9) })).toBe(true);
    expect(filter.minute(46, { date: new Date(2024, 2, 15, 17) })).toBe(false);
    expect(filter.minute(46, { date: new Date(2024, 2, 15, 12) })).toBe(true);
    expect(filter.second(14, { date: new Date(2024, 2, 15, 9, 30) })).toBe(false);
    expect(filter.second(15, { date: new Date(2024, 2, 15, 9, 30) })).toBe(true);
    expect(filter.second(51, { date: new Date(2024, 2, 15, 17, 45) })).toBe(false);
    expect(filter.second(51, { date: new Date(2024, 2, 15, 12, 45) })).toBe(true);
  });

  it("confirming formats the chosen date and sets it, and closing raises blur", async () => {
    const fired = installEventRecorder();
    const { rendered, options } = await openDate({ defaultValue: DAY, onEvent: scriptedEvents("change", "focus", "blur") });
    await waitFor(() => expect(fired).toContain("focus"));
    options.onConfirm(new Date(2025, 0, 31, 8, 9, 10));
    options.onClose();
    await waitFor(() => expect(exposedValues(rendered.comp()).value).toBe("2025-01-31"));
    await waitFor(() => expect(fired).toEqual(expect.arrayContaining(["change", "blur"])));
  });

  it("confirming keeps the time with showTime", async () => {
    const { rendered, options } = await openDate({ defaultValue: "2024-03-15 10:20:30", showTime: true }, "2024-03-15 10:20:30");
    options.onConfirm(new Date(2025, 0, 31, 8, 9, 10));
    await waitFor(() => expect(exposedValues(rendered.comp()).value).toBe("2025-01-31 08:09:10"));
  });

  it("opens without a default for an empty picker", async () => {
    const { options } = await openDate({}, trans("date.placeholder"));
    expect(options.defaultValue).toBeUndefined();
  });

  it("the range popup of the start bound confirms into start and keeps the end", async () => {
    const user = setupUser();
    const rendered = await renderCompView(DateRangeComp, { defaultStart: DAY, defaultEnd: MAX_DAY }, mobile());
    await user.click(await screen.findByText(DAY));
    await waitFor(() => expect(datePrompt).toHaveBeenCalled());
    expect(lastOptions(datePrompt).defaultValue).toEqual(new Date(2024, 2, 15));
    lastOptions(datePrompt).onConfirm(new Date(2024, 2, 12));
    await waitFor(() => expect(exposedValues(rendered.comp()).start).toBe("2024-03-12"));
    expect(exposedValues(rendered.comp()).end).toBe(MAX_DAY);
  });

  it("the range popup of the end bound confirms into end and keeps the start", async () => {
    const user = setupUser();
    const rendered = await renderCompView(DateRangeComp, { defaultStart: DAY, defaultEnd: MAX_DAY }, mobile());
    await user.click(await screen.findByText(MAX_DAY));
    await waitFor(() => expect(datePrompt).toHaveBeenCalled());
    lastOptions(datePrompt).onConfirm(new Date(2024, 2, 28));
    await waitFor(() => expect(exposedValues(rendered.comp()).end).toBe("2024-03-28"));
    expect(exposedValues(rendered.comp()).start).toBe(DAY);
  });
});

describe("mobile time popup options", () => {
  it("builds hour, minute and second wheels with the configured steps", async () => {
    const { options } = await openTime(TimePickerComp, { defaultValue: TIME, hourStep: 6, minuteStep: 15, secondStep: 30 }, TIME);
    const [hours, minutes, seconds, ...rest] = options.columns(["10", "20", "30"]);
    expect(labels(hours)).toEqual(["00", "06", "12", "18"]);
    expect(labels(minutes)).toEqual(["00", "15", "30", "45"]);
    expect(labels(seconds)).toEqual(["00", "30"]);
    expect(rest).toEqual([]);
  });

  it("builds twelve hours and an AM/PM wheel in the 12-hour mode", async () => {
    const { options } = await openTime(TimePickerComp, { defaultValue: TIME, use12Hours: true }, TIME);
    const columns = options.columns(["10", "20", "30", "am"]);
    expect(columns).toHaveLength(4);
    expect(labels(columns[0])).toHaveLength(12);
    expect(columns[3]).toEqual([
      { label: "AM", value: "am" },
      { label: "PM", value: "pm" },
    ]);
  });

  it("removes the hours, minutes and seconds outside the minimum and maximum time", async () => {
    const { options } = await openTime(TimePickerComp, { defaultValue: TIME, minTime: MIN_TIME, maxTime: MAX_TIME }, TIME);
    const hours = (values: string[]) => labels(options.columns(values)[0]);
    expect(hours(["10", "00", "00"])).toEqual(["09", "10", "11", "12", "13", "14", "15", "16", "17"]);
    const minutesAtMin = labels(options.columns(["09", "30", "20"])[1]);
    expect(minutesAtMin[0]).toBe("30");
    const minutesAtMax = labels(options.columns(["17", "00", "00"])[1]);
    expect(minutesAtMax[minutesAtMax.length - 1]).toBe("45");
    const secondsAtMin = labels(options.columns(["09", "30", "00"])[2]);
    expect(secondsAtMin[0]).toBe("15");
    const secondsAtMax = labels(options.columns(["17", "45", "00"])[2]);
    expect(secondsAtMax[secondsAtMax.length - 1]).toBe("50");
  });

  it("shifts the hours by twelve for PM when checking the disabled hours in 12-hour mode", async () => {
    const { options } = await openTime(TimePickerComp, { defaultValue: TIME, use12Hours: true, minTime: "13:00:00" }, TIME);
    const amHours = labels(options.columns(["10", "00", "00", "am"])[0]);
    const pmHours = labels(options.columns(["10", "00", "00", "pm"])[0]);
    expect(amHours).not.toContain("01");
    expect(pmHours).toContain("01");
    expect(pmHours).not.toContain("00");
  });

  it("opens on the shown time, split in parts", async () => {
    const { options } = await openTime(TimePickerComp, { defaultValue: TIME }, TIME);
    expect(options.defaultValue).toEqual(["10", "20", "30"]);
  });

  it("opens without a default for an empty picker", async () => {
    const { options } = await openTime(TimePickerComp, {}, trans("time.placeholder"));
    expect(options.defaultValue).toBeUndefined();
  });

  it("confirming sets the chosen time and closing raises blur", async () => {
    const fired = installEventRecorder();
    const { rendered, options } = await openTime(
      TimePickerComp,
      { defaultValue: TIME, onEvent: scriptedEvents("change", "focus", "blur") },
      TIME
    );
    await waitFor(() => expect(fired).toContain("focus"));
    options.onConfirm(["07", "08", "09"]);
    options.onClose();
    await waitFor(() => expect(exposedValues(rendered.comp()).value).toBe("07:08:09"));
    await waitFor(() => expect(fired).toEqual(expect.arrayContaining(["change", "blur"])));
  });

  it("the range popup of each bound confirms into that bound and keeps the other", async () => {
    const user = setupUser();
    const rendered = await renderCompView(TimeRangeComp, { defaultStart: TIME, defaultEnd: TIME_END }, mobile());
    await user.click(await screen.findByText(TIME));
    await waitFor(() => expect(timePrompt).toHaveBeenCalledTimes(1));
    lastOptions(timePrompt).onConfirm(["01", "02", "03"]);
    await waitFor(() => expect(exposedValues(rendered.comp()).start).toBe("01:02:03"));
    expect(exposedValues(rendered.comp()).end).toBe(TIME_END);
    // the view rebuilds from the model after a debounce; the second popup must be opened from the updated view
    await rendered.settle();
    await user.click(await screen.findByText(TIME_END));
    await waitFor(() => expect(timePrompt).toHaveBeenCalledTimes(2));
    lastOptions(timePrompt).onConfirm(["20", "21", "22"]);
    await waitFor(() => expect(exposedValues(rendered.comp()).end).toBe("20:21:22"));
    expect(exposedValues(rendered.comp()).start).toBe("01:02:03");
  });
});
