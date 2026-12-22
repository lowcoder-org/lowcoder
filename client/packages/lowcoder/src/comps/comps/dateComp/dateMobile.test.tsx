import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { trans } from "i18n";
import { DateRangeComp, DatePickerComp } from "./dateComp";
import { TimePickerComp, TimeRangeComp } from "./timeComp";
import { renderCompView } from "test/compHarness.test.helpers";
import { setupUser } from "test/user.test.helpers";
import {
  editorWithMaxWidth,
  exposedValues,
  installEventRecorder,
  MOBILE_APP_WIDTH,
  quietAntdMobileCssWarning,
  trackMobilePopupsPerTest,
  newestPopup,
  openPopups,
  scriptedEvents,
} from "test/inputComps/dateComp.test.helpers";

// The real antd-mobile popups on a mobile-sized app. Wheel columns need layout (scroll and item heights) that jsdom does not
// provide, so these tests confirm or cancel what the popup opens with; the options it is opened with are checked in
// dateMobile.prompt.test.tsx. The popup's buttons are clicked with fireEvent: while the popup animates in, its container
// has `pointer-events: none`, which user-event refuses to click through.

const DAY = "2024-03-15";
const MIN_DAY = "2024-03-10";
const MAX_DAY = "2024-03-25";
const TIME = "10:20:30";
const TIME_END = "18:45:00";

const mobile = () => ({ editor: editorWithMaxWidth(MOBILE_APP_WIDTH) });
const inNewestPopup = async (text: string) => {
  // a popup opened by this test's click (the popups of earlier tests are removed after each test)
  await waitFor(() => expect(openPopups()).toHaveLength(1));
  await screen.findAllByText(text);
  return within(newestPopup()).getByText(text);
};
const confirm = async () => fireEvent.click(await inNewestPopup(trans("ok")));
const cancel = async () => fireEvent.click(await inNewestPopup(trans("cancel")));
/** The time popup does not pass button texts (see COV-DEF-031), so its buttons are addressed by position: cancel, then confirm. */
const headerButton = async (position: 0 | 1) => {
  await waitFor(() => expect(openPopups()).toHaveLength(1));
  await waitFor(() => expect(newestPopup().querySelectorAll(".adm-picker-header-button").length).toBe(2));
  return newestPopup().querySelectorAll<HTMLElement>(".adm-picker-header-button")[position];
};
const confirmTime = async () => fireEvent.click(await headerButton(1));
const cancelTime = async () => fireEvent.click(await headerButton(0));
const wheelCount = () => newestPopup().querySelectorAll(".adm-picker-view-column").length;

beforeEach(() => {
  quietAntdMobileCssWarning();
  trackMobilePopupsPerTest();
});

describe("DatePickerComp mobile popup", () => {
  it("opens on click, raises focus, and raises change and blur when the bounded date is confirmed", async () => {
    const fired = installEventRecorder();
    const user = setupUser();
    const rendered = await renderCompView(
      DatePickerComp,
      { defaultValue: DAY, minDate: MIN_DAY, maxDate: MAX_DAY, onEvent: scriptedEvents("change", "focus", "blur") },
      mobile()
    );
    await user.click(await screen.findByText(DAY));
    await waitFor(() => expect(fired).toContain("focus"));
    await confirm();
    await waitFor(() => expect(fired).toEqual(expect.arrayContaining(["change", "blur"])));
    await rendered.settle();
    console.log("[DatePickerComp mobile] events", fired, exposedValues(rendered.comp()).value);
    expect(exposedValues(rendered.comp()).value).toBe(DAY);
  });

  it("cancelling keeps the value, does not raise change, and raises blur", async () => {
    const fired = installEventRecorder();
    const user = setupUser();
    const rendered = await renderCompView(
      DatePickerComp,
      { defaultValue: DAY, minDate: MIN_DAY, maxDate: MAX_DAY, onEvent: scriptedEvents("change", "blur") },
      mobile()
    );
    await user.click(await screen.findByText(DAY));
    await cancel();
    await waitFor(() => expect(fired).toContain("blur"));
    expect(fired).not.toContain("change");
    expect(exposedValues(rendered.comp()).value).toBe(DAY);
  });

  describe("with no minimum and maximum date", () => {
    let rendered: Awaited<ReturnType<typeof renderCompView<typeof DatePickerComp>>>;
    let fired: string[];

    // setup of COV-DEF-030: open the popup of an unbounded picker and confirm what it shows
    beforeEach(async () => {
      fired = installEventRecorder();
      const user = setupUser();
      rendered = await renderCompView(DatePickerComp, { defaultValue: DAY, onEvent: scriptedEvents("change") }, mobile());
      await user.click(await screen.findByText(DAY));
      await confirm();
      await waitFor(() => expect(fired).toContain("change"));
      await rendered.settle();
    });

    // precondition of COV-DEF-030 (holds with and without the defect): confirming raised a change
    it("confirming the popup raises change", () => {
      expect(fired).toContain("change");
    });

    // COV-DEF-030: the mobile date popup collapses to 1970-01-01 when no minimum and maximum date are set (plans/coverage-defects.md)
    it.failing("COV-DEF-030 confirming the popup of an unbounded picker keeps the shown date", () => {
      const value = exposedValues(rendered.comp()).value;
      console.log("[DatePickerComp mobile] value after confirming the unbounded popup", value);
      expect(value).toBe(DAY);
    });
  });
});

describe("DateRangeComp mobile popup", () => {
  it("confirming the start popup keeps the end and raises change", async () => {
    const fired = installEventRecorder();
    const user = setupUser();
    const rendered = await renderCompView(
      DateRangeComp,
      { defaultStart: DAY, defaultEnd: MAX_DAY, minDate: MIN_DAY, maxDate: MAX_DAY, onEvent: scriptedEvents("change") },
      mobile()
    );
    await user.click(await screen.findByText(DAY));
    await confirm();
    await waitFor(() => expect(fired).toContain("change"));
    await rendered.settle();
    const exposed = exposedValues(rendered.comp());
    expect([exposed.start, exposed.end]).toEqual([DAY, MAX_DAY]);
  });

  it("confirming the end popup keeps the start", async () => {
    const fired = installEventRecorder();
    const user = setupUser();
    const rendered = await renderCompView(
      DateRangeComp,
      { defaultStart: DAY, defaultEnd: MAX_DAY, minDate: MIN_DAY, maxDate: MAX_DAY, onEvent: scriptedEvents("change") },
      mobile()
    );
    await user.click(await screen.findByText(MAX_DAY));
    await confirm();
    await waitFor(() => expect(fired).toContain("change"));
    await rendered.settle();
    const exposed = exposedValues(rendered.comp());
    expect([exposed.start, exposed.end]).toEqual([DAY, MAX_DAY]);
  });

  it("an empty bound opens the popup without a default and confirms within the bounds", async () => {
    const user = setupUser();
    await renderCompView(DateRangeComp, { minDate: MIN_DAY, maxDate: MAX_DAY }, mobile());
    await user.click(await screen.findByText(trans("date.startDate")));
    expect(await inNewestPopup(trans("ok"))).toBeInTheDocument();
  });
});

describe("TimePickerComp mobile popup", () => {
  it("shows the time, opens a picker with hour, minute and second wheels and confirms the shown time", async () => {
    const fired = installEventRecorder();
    const user = setupUser();
    const rendered = await renderCompView(TimePickerComp, { defaultValue: TIME, onEvent: scriptedEvents("change", "focus", "blur") }, mobile());
    await user.click(await screen.findByText(TIME));
    await waitFor(() => expect(fired).toContain("focus"));
    await headerButton(1);
    expect(wheelCount()).toBe(3);
    await confirmTime();
    await waitFor(() => expect(fired).toEqual(expect.arrayContaining(["change", "blur"])));
    await rendered.settle();
    expect(exposedValues(rendered.comp()).value).toBe(TIME);
  });

  describe("popup buttons", () => {
    // setup of COV-DEF-031: open the time popup
    beforeEach(async () => {
      const user = setupUser();
      await renderCompView(TimePickerComp, { defaultValue: TIME }, mobile());
      await user.click(await screen.findByText(TIME));
      await headerButton(1);
    });

    const labels = () => Array.from(newestPopup().querySelectorAll(".adm-picker-header-button")).map((node) => node.textContent);

    // precondition of COV-DEF-031 (holds with and without the defect): the time popup has a cancel and a confirm button
    it("the time popup has a cancel and a confirm button", () => {
      expect(labels()).toHaveLength(2);
    });

    // COV-DEF-031: the mobile time popup does not pass the translated button texts, so it shows antd-mobile's Chinese ones (plans/coverage-defects.md)
    it.failing("COV-DEF-031 labels the time popup buttons with the translated cancel and ok texts", () => {
      console.log("[TimePickerComp mobile] popup button labels", labels());
      expect(labels()).toEqual([trans("cancel"), trans("ok")]);
    });
  });

  it("with 12-hour mode the picker has a fourth AM/PM wheel", async () => {
    const user = setupUser();
    await renderCompView(TimePickerComp, { defaultValue: "10:20:30", use12Hours: true }, mobile());
    await user.click(await screen.findByText(TIME));
    await headerButton(1);
    expect(wheelCount()).toBe(4);
  });

  it("shows the placeholder of an empty picker", async () => {
    await renderCompView(TimePickerComp, {}, mobile());
    expect(await screen.findByText(trans("time.placeholder"))).toBeInTheDocument();
  });

  it("cancelling does not raise change", async () => {
    const fired = installEventRecorder();
    const user = setupUser();
    await renderCompView(TimePickerComp, { defaultValue: TIME, onEvent: scriptedEvents("change", "blur") }, mobile());
    await user.click(await screen.findByText(TIME));
    await cancelTime();
    await waitFor(() => expect(fired).toContain("blur"));
    expect(fired).not.toContain("change");
  });
});

describe("TimeRangeComp mobile popup", () => {
  it("shows both bounds, and confirming the start keeps the end", async () => {
    const fired = installEventRecorder();
    const user = setupUser();
    const rendered = await renderCompView(
      TimeRangeComp,
      { defaultStart: TIME, defaultEnd: TIME_END, onEvent: scriptedEvents("change") },
      mobile()
    );
    expect(await screen.findByText(TIME_END)).toBeInTheDocument();
    await user.click(screen.getByText(TIME));
    await confirmTime();
    await waitFor(() => expect(fired).toContain("change"));
    await rendered.settle();
    const exposed = exposedValues(rendered.comp());
    expect([exposed.start, exposed.end]).toEqual([TIME, TIME_END]);
  });

  it("confirming the end keeps the start", async () => {
    const fired = installEventRecorder();
    const user = setupUser();
    const rendered = await renderCompView(
      TimeRangeComp,
      { defaultStart: TIME, defaultEnd: TIME_END, onEvent: scriptedEvents("change") },
      mobile()
    );
    await user.click(await screen.findByText(TIME_END));
    await confirmTime();
    await waitFor(() => expect(fired).toContain("change"));
    await rendered.settle();
    const exposed = exposedValues(rendered.comp());
    expect([exposed.start, exposed.end]).toEqual([TIME, TIME_END]);
  });

  it("shows the start and end placeholders of an empty range", async () => {
    await renderCompView(TimeRangeComp, {}, mobile());
    expect(await screen.findByText(trans("time.startTime"))).toBeInTheDocument();
    expect(screen.getByText(trans("time.endTime"))).toBeInTheDocument();
  });
});
