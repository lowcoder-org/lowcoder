import { screen } from "@testing-library/react";
import { trans } from "i18n";
import { renderPropertyView } from "test/compHarness.test.helpers";
import { cellParamsOf, displayValueOf, mountColumn, renderCell } from "../../tableLite.test.helpers";
import { ProgressComp } from "./columnProgressComp";

const progressColumn = (comp: Record<string, unknown> = {}) => mountColumn({ compType: "progress", comp: { text: "{{currentCell}}", ...comp } });
const bar = (container: HTMLElement) => container.querySelector('[role="progressbar"]') as HTMLElement;

describe("progress column view", () => {
  it("fills the bar to the value and exports the raw value", () => {
    const mounted = progressColumn();
    const { container } = renderCell(mounted, cellParamsOf(40));
    expect(bar(container).getAttribute("aria-valuenow")).toBe("40");
    expect(displayValueOf(mounted, cellParamsOf(40.6))).toBe(40.6);
  });

  it("rounds a fractional value to whole percent", () => {
    expect(bar(renderCell(progressColumn(), cellParamsOf(40.6)).container).getAttribute("aria-valuenow")).toBe("41");
    expect(bar(renderCell(progressColumn(), cellParamsOf(40.4), {}, "1").container).getAttribute("aria-valuenow")).toBe("40");
  });

  it("shows the value as text only when the show value setting is on", () => {
    expect(renderCell(progressColumn(), cellParamsOf(40)).container.textContent).toBe("");
    expect(renderCell(progressColumn({ showValue: "true" }), cellParamsOf(40), {}, "1").container.textContent).toBe("40%");
  });

  it("a value of 100 or more is a finished bar", () => {
    const { container } = renderCell(progressColumn({ showValue: "true" }), cellParamsOf(100));
    expect(bar(container).getAttribute("aria-valuenow")).toBe("100");
    expect(container.querySelector(".ant-progress-status-success")).not.toBeNull();
  });
});

describe("progress column property view", () => {
  it("lists the value and the show value setting", async () => {
    await renderPropertyView(ProgressComp, {});
    [trans("table.columnValue"), trans("table.showValue")].forEach((label) => expect(screen.getAllByText(label).length).toBeGreaterThan(0));
  });
});
