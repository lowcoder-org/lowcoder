import { screen, within } from "@testing-library/react";
import { trans } from "i18n";
import { cellParamsOf } from "test/tableComp/columnCell.test.helpers";
import { renderPropertyView } from "test/compHarness.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { TIME_FORMAT } from "util/dateTimeUtils";
import { formatTime, TimeComp } from "./columnTimeComp";
import {
  changeOf,
  COLUMN_EDITED_EVENT,
  editableColumn,
  enterEdit,
  ICON_IMAGE_URI,
  liveDisplayValue,
  renderLiveCell,
} from "./columnTypeCells.test.helpers";

const TIME = "13:45:10";
const SHORT_FORMAT = "HH:mm";
const timeColumn = (comp: Record<string, unknown> = {}) => editableColumn("time", { text: "{{currentCell}}", ...comp });
const pickerInput = (container: HTMLElement) => container.querySelector("input") as HTMLInputElement;
const hourColumn = () => document.body.querySelectorAll<HTMLElement>(".ant-picker-time-panel-column")[0];

describe("formatTime", () => {
  it("re-formats a time written as HH:mm:ss", () => {
    expect(formatTime(TIME, SHORT_FORMAT)).toBe("13:45");
    expect(formatTime(TIME, "hh:mm A")).toBe("01:45 PM");
    expect(formatTime(TIME, TIME_FORMAT)).toBe(TIME);
  });

  it("gives an empty text for what is not a time", () => {
    expect(formatTime("not a time", SHORT_FORMAT)).toBe("");
    expect(formatTime("", SHORT_FORMAT)).toBe("");
  });
});

describe("time column view", () => {
  it("shows the cell value", () => {
    const { container } = renderLiveCell(timeColumn(), cellParamsOf(TIME));
    expect(container.textContent).toBe(TIME);
  });

  it("draws the prefix and suffix icons around the value", () => {
    const { container } = renderLiveCell(
      timeColumn({ prefixIcon: ICON_IMAGE_URI, suffixIcon: ICON_IMAGE_URI }),
      cellParamsOf(TIME)
    );
    expect(container.querySelectorAll("img")).toHaveLength(2);
    expect(container.textContent).toBe(TIME);
  });

  it("puts the time in the configured format in displayData", () => {
    const mounted = timeColumn({ format: SHORT_FORMAT });
    const display = liveDisplayValue(mounted, cellParamsOf(TIME));
    console.log("[columnTimeComp] displayData", display);
    expect(display).toBe("13:45");
  });

  it("puts an empty text in displayData for a value that is not a time", () => {
    expect(liveDisplayValue(timeColumn(), cellParamsOf("later"))).toBe("");
  });
});

describe("time column format", () => {
  let rendered: ReturnType<typeof renderLiveCell>;
  beforeEach(() => {
    rendered = renderLiveCell(timeColumn({ format: SHORT_FORMAT }), cellParamsOf(TIME));
  });

  it("precondition: the column knows the format, since displayData is written in it", () => {
    const mounted = timeColumn({ format: SHORT_FORMAT });
    expect(liveDisplayValue(mounted, cellParamsOf(TIME))).toBe("13:45");
  });

  // COV-DEF-084: the time column's cell ignores its Format setting, while displayData and the date column apply it (plans/coverage-defects.md)
  it.failing("COV-DEF-084 the cell shows the time in the configured format, as the date column does", () => {
    console.log("[columnTimeComp] cell text with format HH:mm:", rendered.container.textContent);
    expect(rendered.container.textContent).toBe("13:45");
  });
});

describe("time column editing", () => {
  it("opens a picker holding the time, with its panel open", async () => {
    const user = setupUser();
    const rendered = renderLiveCell(timeColumn(), cellParamsOf(TIME), { cellProps: { editable: true } });
    await enterEdit(user, rendered);
    expect(pickerInput(rendered.container).value).toBe(TIME);
    expect(hourColumn()).toBeDefined();
  });

  it("an unparsable value starts the picker at midnight", async () => {
    const user = setupUser();
    const rendered = renderLiveCell(timeColumn(), cellParamsOf("later"), { cellProps: { editable: true } });
    await enterEdit(user, rendered);
    expect(pickerInput(rendered.container).value).toBe("00:00:00");
  });

  it("choosing an hour changes the time, and leaving the cell saves it once", async () => {
    const user = setupUser();
    const mounted = timeColumn();
    const onTableEvent = jest.fn();
    const rendered = renderLiveCell(mounted, cellParamsOf(TIME), { cellProps: { editable: true, onTableEvent } });
    await enterEdit(user, rendered);
    await user.click(within(hourColumn()).getByText("14"));
    expect(pickerInput(rendered.container).value).toBe("14:45:10");
    expect(changeOf(mounted)).toBeNull();
    await user.click(screen.getByText("OK"));
    expect(changeOf(mounted)).toBeNull();
    await user.click(document.body);
    console.log("[columnTimeComp] saved", changeOf(mounted), "events", onTableEvent.mock.calls);
    expect(changeOf(mounted)).toBe("14:45:10");
    expect(onTableEvent.mock.calls).toEqual([[COLUMN_EDITED_EVENT]]);
    rendered.rerenderCell();
    expect(rendered.container.textContent).toBe("14:45:10");
  });

  it("the picker is written in the configured input format", async () => {
    const user = setupUser();
    const mounted = timeColumn({ inputFormat: SHORT_FORMAT });
    const rendered = renderLiveCell(mounted, cellParamsOf(TIME), { cellProps: { editable: true } });
    await enterEdit(user, rendered);
    expect(pickerInput(rendered.container).value).toBe("13:45");
    await user.click(within(hourColumn()).getByText("09"));
    await user.click(screen.getByText("OK"));
    await user.click(document.body);
    expect(changeOf(mounted)).toBe("09:45");
  });

  it("Enter saves once the panel is closed, but not while it is open", async () => {
    const user = setupUser();
    const mounted = timeColumn();
    const rendered = renderLiveCell(mounted, cellParamsOf(TIME), { cellProps: { editable: true } });
    await enterEdit(user, rendered);
    await user.click(within(hourColumn()).getByText("08"));
    await user.keyboard("{Enter}");
    // the first Enter closes the panel
    expect(changeOf(mounted)).toBeNull();
    await user.click(screen.getByText("OK"));
    await user.keyboard("{Enter}");
    expect(changeOf(mounted)).toBe("08:45:10");
  });

  it("leaving the picker untouched is no change and raises no event", async () => {
    const user = setupUser();
    const mounted = timeColumn();
    const onTableEvent = jest.fn();
    const rendered = renderLiveCell(mounted, cellParamsOf(TIME), { cellProps: { editable: true, onTableEvent } });
    await enterEdit(user, rendered);
    await user.click(document.body);
    expect(changeOf(mounted)).toBeNull();
    expect(onTableEvent).not.toHaveBeenCalled();
  });

  it("follows the cell when its value changes while the editor is open", async () => {
    const user = setupUser();
    const params = cellParamsOf(TIME);
    const rendered = renderLiveCell(timeColumn(), params, { cellProps: { editable: true } });
    await enterEdit(user, rendered);
    params.currentCell = "09:00:00";
    rendered.rerenderCell();
    expect(pickerInput(rendered.container).value).toBe("09:00:00");
  });
});

describe("time column editing with an emptied cell value", () => {
  it("keeps the picker on the last valid time when the cell value becomes empty while editing", async () => {
    const user = setupUser();
    const params = cellParamsOf(TIME);
    const rendered = renderLiveCell(timeColumn(), params, { cellProps: { editable: true } });
    await enterEdit(user, rendered);
    params.currentCell = "";
    rendered.rerenderCell();
    expect(pickerInput(rendered.container).value).toBe(TIME);
  });
});

describe("time column clear button", () => {
  let user: ReturnType<typeof setupUser>;
  let mounted: ReturnType<typeof timeColumn>;
  let rendered: ReturnType<typeof renderLiveCell>;
  beforeEach(async () => {
    user = setupUser();
    mounted = timeColumn();
    rendered = renderLiveCell(mounted, cellParamsOf(TIME), { cellProps: { editable: true } });
    await enterEdit(user, rendered);
  });

  const clearAndLeave = async () => {
    await user.click(rendered.container.querySelector(".ant-picker-clear") as HTMLElement);
    await user.click(document.body);
    rendered.rerenderCell();
  };

  it("precondition: the clear button empties the picker input and the editor is still open", async () => {
    await user.click(rendered.container.querySelector(".ant-picker-clear") as HTMLElement);
    expect(pickerInput(rendered.container).value).toBe("");
    expect(rendered.container.querySelector(".ant-picker-input input")).not.toBeNull();
  });

  it("precondition: leaving the editor closes it", async () => {
    await clearAndLeave();
    expect(rendered.container.querySelector(".ant-picker-input input")).toBeNull();
  });

  // COV-DEF-085: clearing the time picker, which offers a clear button, saves nothing: the cell reverts (plans/coverage-defects.md)
  it.failing("COV-DEF-085 clearing the picker and leaving the cell empties the cell", async () => {
    await clearAndLeave();
    console.log("[columnTimeComp] cell text after clear:", JSON.stringify(rendered.container.textContent), "saved", JSON.stringify(changeOf(mounted)));
    expect(rendered.container.querySelector(".ant-picker-input input")).toBeNull();
    expect(rendered.container.textContent).toBe("");
  });
});

describe("time column property view", () => {
  it("offers the value, the icons, and the format and input format", async () => {
    await renderPropertyView(TimeComp, { text: TIME });
    [
      trans("table.columnValue"),
      trans("button.prefixIcon"),
      trans("button.suffixIcon"),
      trans("date.format"),
      trans("date.inputFormat"),
    ].forEach((label) => expect(screen.getAllByText(label).length).toBeGreaterThan(0));
  });
});
