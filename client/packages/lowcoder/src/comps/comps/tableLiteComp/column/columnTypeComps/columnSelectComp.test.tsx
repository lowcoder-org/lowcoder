import { screen } from "@testing-library/react";
import { trans } from "i18n";
import { renderPropertyView } from "test/compHarness.test.helpers";
import { cellParamsOf, displayValueOf, mountColumn, renderCell } from "../../tableLite.test.helpers";
import { ColumnSelectComp } from "./columnSelectComp";

const manual = (options: Record<string, unknown>[]) => ({ optionType: "manual", manual: { manual: options } });
const OPTIONS = manual([
  { value: "a", label: "Alpha" },
  { value: "b", label: "Beta", prefixIcon: "data:image/png;base64,iVBORw0KGgo=" },
]);
const selectColumn = (comp: Record<string, unknown> = {}) => mountColumn({ compType: "select", comp: { text: "{{currentCell}}", options: OPTIONS, ...comp } });

describe("select column view", () => {
  it("shows the label of the option whose value the cell holds, and exports the value", () => {
    const mounted = selectColumn();
    expect(renderCell(mounted, cellParamsOf("a")).container.textContent).toBe("Alpha");
    expect(displayValueOf(mounted, cellParamsOf("a"))).toBe("a");
  });

  it("shows a value that no option has as it is written", () => {
    expect(renderCell(selectColumn(), cellParamsOf("zzz")).container.textContent).toBe("zzz");
  });

  it("draws the icon of the option in front of its label", () => {
    const { container } = renderCell(selectColumn(), cellParamsOf("b"));
    expect(container.querySelector("img")).not.toBeNull();
    expect(container.textContent).toBe("Beta");
  });

  it("an option without an icon draws none", () => {
    expect(renderCell(selectColumn(), cellParamsOf("a")).container.querySelector("img")).toBeNull();
  });
});

describe("select column property view", () => {
  it("lists the value and the options", async () => {
    await renderPropertyView(ColumnSelectComp, {});
    [trans("table.columnValue"), trans("optionsControl.optionList")].forEach((label) => expect(screen.getAllByText(label).length).toBeGreaterThan(0));
  });
});
