import { screen } from "@testing-library/react";
import { trans } from "i18n";
import { renderPropertyView } from "test/compHarness.test.helpers";
import { DATE_FORMAT } from "util/dateTimeUtils";
import { cellParamsOf, displayValueOf, mountColumn, renderCell } from "../../tableLite.test.helpers";
import { DateComp, formatDate } from "./columnDateComp";

const DATE_TEXT = "2024-03-05";
const DATE_TIME_TEXT = "2024-03-05 14:30:00";
const LOCAL_EPOCH_MS = new Date(2024, 2, 5, 14, 30, 0).getTime();

const dateColumn = (comp: Record<string, unknown> = {}) => mountColumn({ compType: "date", comp: { text: "{{currentCell}}", ...comp } });

describe("formatDate", () => {
  it.each([
    { name: "an ISO date", input: DATE_TEXT, format: "DD/MM/YYYY", expected: "05/03/2024" },
    { name: "a date and time", input: DATE_TIME_TEXT, format: "YYYY-MM-DD HH:mm", expected: "2024-03-05 14:30" },
    { name: "a millisecond timestamp, as local time", input: String(LOCAL_EPOCH_MS), format: "YYYY-MM-DD HH:mm", expected: "2024-03-05 14:30" },
    { name: "an empty string", input: "", format: "YYYY-MM-DD", expected: "" },
    { name: "text that is no date", input: "not a date", format: "YYYY-MM-DD", expected: "" },
  ])("formats $name", ({ input, format, expected }) => {
    expect(formatDate(input, format)).toBe(expected);
  });
});

describe("date column view", () => {
  it("shows the cell value in the configured format and exports the formatted text", () => {
    const mounted = dateColumn({ format: "DD/MM/YYYY" });
    const params = cellParamsOf(DATE_TEXT);
    expect(renderCell(mounted, params).container.textContent).toBe("05/03/2024");
    expect(displayValueOf(mounted, params)).toBe("05/03/2024");
  });

  it("uses the date format by default and shows nothing for a cell that is no date", () => {
    const mounted = dateColumn();
    expect(renderCell(mounted, cellParamsOf(DATE_TIME_TEXT)).container.textContent).toBe(DATE_TEXT);
    const bad = renderCell(mounted, cellParamsOf("soon"), {}, "1");
    expect(bad.container.textContent).toBe("");
    expect(displayValueOf(mounted, cellParamsOf("soon"), "1")).toBe("");
  });

  it("the default format is the date format of the app", () => {
    expect(renderCell(dateColumn(), cellParamsOf(String(LOCAL_EPOCH_MS))).container.textContent).toBe("2024-03-05");
    expect(DATE_FORMAT).toBe("YYYY-MM-DD");
  });
});

describe("date column property view", () => {
  it("lists the value and the format", async () => {
    await renderPropertyView(DateComp, {});
    [trans("table.columnValue"), trans("date.format")].forEach((label) => expect(screen.getAllByText(label).length).toBeGreaterThan(0));
  });
});
