import { render, screen } from "@testing-library/react";
import { AuditLogStat } from "../auditContants";
import Statistics from "./statistics";

// The statistics bar of the audit dashboard: one grid cell per event type; the cell width depends on how many there are.

const stat = (eventType: string, groupCountResult: number) => ({ eventType, groupCountResult }) as AuditLogStat;
const cellWidths = () =>
  Array.from(document.querySelectorAll<HTMLElement>(".ant-card-grid")).map((cell) => parseFloat(cell.style.width));

describe("[Statistics]", () => {
  it("shows the event type with its underscores replaced by spaces and its count", () => {
    render(<Statistics stats={[stat("APPLICATION_VERSION_CHANGE", 12)]} />);

    expect(screen.getByText("APPLICATION VERSION CHANGE")).toBeInTheDocument();
    expect(screen.getByText("12")).toBeInTheDocument();
  });

  it("shows a zero count", () => {
    render(<Statistics stats={[stat("USER_LOGOUT", 0)]} />);

    expect(screen.getByText("USER LOGOUT")).toBeInTheDocument();
    expect(screen.getByText("0")).toBeInTheDocument();
  });

  it.each([
    [1, 100],
    [2, 50],
    [4, 25],
  ])("splits the row evenly when there are %i cells (fewer than five)", (count, widthPercent) => {
    render(<Statistics stats={Array.from({ length: count }, (_, index) => stat(`TYPE_${index}`, index))} />);

    expect(cellWidths()).toEqual(Array.from({ length: count }, () => widthPercent));
  });

  it("splits a row of three into thirds", () => {
    render(<Statistics stats={[stat("A_ONE", 1), stat("A_TWO", 2), stat("A_THREE", 3)]} />);

    const widths = cellWidths();
    expect(widths).toHaveLength(3);
    widths.forEach((width) => expect(width).toBeCloseTo(33.33, 1));
  });

  it.each([5, 7])("uses a fifth of the row per cell from five cells on (%i cells)", (count) => {
    render(<Statistics stats={Array.from({ length: count }, (_, index) => stat(`TYPE_${index}`, index))} />);

    expect(cellWidths()).toEqual(Array.from({ length: count }, () => 20));
  });

  it("renders no cell for an empty list", () => {
    render(<Statistics stats={[]} />);

    expect(document.querySelectorAll(".ant-card-grid")).toHaveLength(0);
  });
});
