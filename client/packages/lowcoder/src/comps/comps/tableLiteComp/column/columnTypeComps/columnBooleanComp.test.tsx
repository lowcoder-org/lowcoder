import { screen } from "@testing-library/react";
import { trans } from "i18n";
import { renderPropertyView } from "test/compHarness.test.helpers";
import { cellParamsOf, displayValueOf, mountColumn, renderCell } from "../../tableLite.test.helpers";
import { BooleanComp } from "./columnBooleanComp";

const CHECKED_ICON = "icon-table-checked.svg";
const UNCHECKED_ICON = "icon-table-boolean-false.svg";
const CUSTOM_TRUE_ICON = "/icon:solid/AngleUp";
const CUSTOM_FALSE_ICON = "/icon:solid/AngleDown";
const DASH = "-";
const booleanColumn = (comp: Record<string, unknown> = {}) => mountColumn({ compType: "boolean", comp: { text: "{{currentCell}}", ...comp } });

describe("boolean column view", () => {
  it("shows the checked icon for true and exports true", () => {
    const mounted = booleanColumn();
    const params = cellParamsOf(true);
    expect(renderCell(mounted, params).container.textContent).toBe(CHECKED_ICON);
    expect(displayValueOf(mounted, params)).toBe(true);
  });

  it.each([
    { falseValues: "", shown: "" },
    { falseValues: DASH, shown: DASH },
    { falseValues: "x", shown: UNCHECKED_ICON },
  ])("shows '$shown' for false when the false value is '$falseValues'", ({ falseValues, shown }) => {
    const mounted = booleanColumn({ falseValues });
    const params = cellParamsOf(false);
    expect(renderCell(mounted, params).container.textContent).toBe(shown);
    expect(displayValueOf(mounted, params)).toBe(false);
  });

  it.each(["{{null}}", "{{undefined}}", "{{currentRow.missing}}"])("reads the missing value %s as false (the 'No Value' view is not reached)", (text) => {
    const mounted = booleanColumn({ text, falseValues: DASH });
    const params = cellParamsOf("x", { value: "x" });
    expect(renderCell(mounted, params).container.textContent).toBe(DASH);
    expect(displayValueOf(mounted, params)).toBe(false);
  });

  it("draws the configured true and false icons instead of the defaults", () => {
    const mounted = booleanColumn({ iconTrue: CUSTOM_TRUE_ICON, iconFalse: CUSTOM_FALSE_ICON });
    const yes = renderCell(mounted, cellParamsOf(true));
    expect(yes.container.querySelector("img")?.getAttribute("src")).toBe(CUSTOM_TRUE_ICON);
    expect(yes.container.textContent).not.toBe(CHECKED_ICON);
    const no = renderCell(mounted, cellParamsOf(false), {}, "1");
    expect(no.container.querySelector("img")?.getAttribute("src")).toBe(CUSTOM_FALSE_ICON);
  });
});

describe("boolean column property view", () => {
  it("lists the value, the false value and the three icons", async () => {
    await renderPropertyView(BooleanComp, { text: "true" });
    [trans("table.columnValue"), trans("table.falseValues"), trans("table.iconTrue"), trans("table.iconFalse"), trans("table.iconNull")].forEach((label) =>
      expect(screen.getAllByText(label).length).toBeGreaterThan(0)
    );
  });
});
