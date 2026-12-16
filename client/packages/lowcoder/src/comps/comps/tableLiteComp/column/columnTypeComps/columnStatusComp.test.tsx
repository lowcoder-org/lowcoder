import { screen } from "@testing-library/react";
import { trans } from "i18n";
import { renderPropertyView } from "test/compHarness.test.helpers";
import { cellParamsOf, displayValueOf, mountColumn, renderCell } from "../../tableLite.test.helpers";
import { BadgeStatusComp, BadgeStatusOptions, ColumnValueTooltip } from "./columnStatusComp";

const statusColumn = (comp: Record<string, unknown> = {}) => mountColumn({ compType: "badgeStatus", comp: { text: "{{currentCell}}", ...comp } });

describe("status column view", () => {
  it("shows the text next to a badge of the configured status", () => {
    const { container } = renderCell(statusColumn({ status: "success" }), cellParamsOf("Done"));
    expect(container.querySelector(".ant-badge-status-success")).not.toBeNull();
    expect(container.textContent).toBe("Done");
  });

  it.each(["success", "error", "default", "warning", "processing"])("draws the %s status", (status) => {
    const { container } = renderCell(statusColumn({ status }), cellParamsOf("x"));
    expect(container.querySelector(`.ant-badge-status-${status}`)).not.toBeNull();
  });

  it("shows only the text, without a badge, for the status none", () => {
    const { container } = renderCell(statusColumn({ status: "none" }), cellParamsOf("Plain"));
    expect(container.querySelector(".ant-badge")).toBeNull();
    expect(container.textContent).toBe("Plain");
  });

  it("exports the status and the text as the display value, the text alone for none", () => {
    expect(displayValueOf(statusColumn({ status: "error" }), cellParamsOf("Failed"))).toBe("error Failed");
    expect(displayValueOf(statusColumn(), cellParamsOf("Plain"), "1")).toBe("none Plain");
    expect(displayValueOf(statusColumn({ status: "warning" }), cellParamsOf(""), "2")).toBe("warning");
  });

  it("offers the six statuses", () => {
    expect(BadgeStatusOptions).toEqual(["none", "success", "error", "default", "warning", "processing"]);
    expect(ColumnValueTooltip).toBe(trans("table.columnValueTooltip"));
  });
});

describe("status column property view", () => {
  it("lists the value and the status", async () => {
    await renderPropertyView(BadgeStatusComp, {});
    [trans("table.columnValue"), trans("table.status")].forEach((label) => expect(screen.getAllByText(label).length).toBeGreaterThan(0));
  });
});
