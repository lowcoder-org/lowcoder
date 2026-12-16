import { screen } from "@testing-library/react";
import { trans } from "i18n";
import { renderPropertyView } from "test/compHarness.test.helpers";
import { TIME_FORMAT } from "util/dateTimeUtils";
import { cellParamsOf, displayValueOf, mountColumn, renderCell } from "../../tableLite.test.helpers";
import { formatTime, TimeComp } from "./columnTimeComp";

const TIME = "13:45:10";
const SHORT_FORMAT = "HH:mm";
const ICON_IMAGE_URI = "data:image/png;base64,iVBORw0KGgo=";
const timeColumn = (comp: Record<string, unknown> = {}) => mountColumn({ compType: "time", comp: { text: "{{currentCell}}", ...comp } });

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
    expect(renderCell(timeColumn(), cellParamsOf(TIME)).container.textContent).toBe(TIME);
  });

  it("draws the prefix and suffix icons around the value", () => {
    const { container } = renderCell(timeColumn({ prefixIcon: ICON_IMAGE_URI, suffixIcon: ICON_IMAGE_URI }), cellParamsOf(TIME));
    expect(container.querySelectorAll("img")).toHaveLength(2);
    expect(container.textContent).toBe(TIME);
  });

  it("puts the time in the configured format in displayData", () => {
    expect(displayValueOf(timeColumn({ format: SHORT_FORMAT }), cellParamsOf(TIME))).toBe("13:45");
  });

  it("puts an empty text in displayData for a value that is not a time", () => {
    expect(displayValueOf(timeColumn(), cellParamsOf("later"))).toBe("");
  });

  // COV-DEF-287: the cell ignores the Format setting, while displayData and the date column apply it (plans/coverage-defects.md)
  describe("with the format HH:mm", () => {
    let cellText: string | null;
    let mounted: ReturnType<typeof timeColumn>;
    beforeEach(() => {
      mounted = timeColumn({ format: SHORT_FORMAT });
      cellText = renderCell(mounted, cellParamsOf(TIME)).container.textContent;
    });

    it("renders the cell, with the format known to the column (precondition of COV-DEF-287)", () => {
      expect(cellText).toContain("13:45");
      expect(displayValueOf(mounted, cellParamsOf(TIME))).toBe("13:45");
    });

    it.failing("COV-DEF-287 shows the time in the configured format, as the date column does", () => {
      expect(cellText).toBe("13:45");
    });
  });
});

describe("time column property view", () => {
  it("lists the value, the icons and the format", async () => {
    await renderPropertyView(TimeComp, {});
    [trans("table.columnValue"), trans("button.prefixIcon"), trans("button.suffixIcon"), trans("date.format")].forEach((label) =>
      expect(screen.getAllByText(label).length).toBeGreaterThan(0)
    );
  });
});
