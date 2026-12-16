import { act, screen, waitFor } from "@testing-library/react";
import { trans } from "i18n";
import { cellParamsOf, mountColumn } from "test/tableComp/columnCell.test.helpers";
import { liveDisplayValue, renderLiveCell as renderCell } from "./columnTypeComps.test.helpers";
import { renderPropertyView } from "test/compHarness.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { BooleanComp } from "./columnBooleanComp";

const CHECKED_ICON = "icon-table-checked.svg";
const UNCHECKED_ICON = "icon-table-boolean-false.svg";
const CUSTOM_TRUE_ICON = "/icon:solid/AngleUp";
const CUSTOM_FALSE_ICON = "/icon:solid/AngleDown";
const DASH = "-";
const COLUMN_EDITED_EVENT = "columnEdited";
const ROW_KEY = "0";

const booleanColumn = (comp: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) =>
  mountColumn({ compType: "boolean", comp: { text: "{{currentCell}}", ...comp } }, extra);
const cellText = (container: HTMLElement) => container.textContent;
const checkbox = () => screen.getByRole("checkbox") as HTMLInputElement;

describe("boolean column view", () => {
  it("shows the checked icon for true and exports true", () => {
    const mounted = booleanColumn();
    const params = cellParamsOf(true);
    const { container } = renderCell(mounted, params);
    expect(cellText(container)).toBe(CHECKED_ICON);
    expect(liveDisplayValue(mounted, params)).toBe(true);
  });

  it.each([
    { falseValues: "", shown: "" },
    { falseValues: DASH, shown: DASH },
    { falseValues: "x", shown: UNCHECKED_ICON },
  ])("shows '$shown' for false when the false value is '$falseValues'", ({ falseValues, shown }) => {
    const mounted = booleanColumn({ falseValues });
    const params = cellParamsOf(false);
    const { container } = renderCell(mounted, params);
    expect(cellText(container)).toBe(shown);
    expect(liveDisplayValue(mounted, params)).toBe(false);
  });

  it("reads an empty cell as false", () => {
    const mounted = booleanColumn({ falseValues: DASH });
    const { container } = renderCell(mounted, cellParamsOf(null));
    expect(cellText(container)).toBe(DASH);
    expect(liveDisplayValue(mounted, cellParamsOf(null))).toBe(false);
  });

  it("draws the configured true and false icons instead of the defaults", () => {
    const mounted = booleanColumn({ iconTrue: CUSTOM_TRUE_ICON, iconFalse: CUSTOM_FALSE_ICON });
    const yes = renderCell(mounted, cellParamsOf(true));
    expect(yes.container.querySelector("img")?.getAttribute("src")).toBe(CUSTOM_TRUE_ICON);
    expect(cellText(yes.container)).not.toBe(CHECKED_ICON);
    const no = renderCell(mounted, cellParamsOf(false), { key: "1" });
    expect(no.container.querySelector("img")?.getAttribute("src")).toBe(CUSTOM_FALSE_ICON);
  });
});

describe("boolean column editing", () => {
  const editable = { editable: true };

  it("is an editable column type", () => {
    expect(BooleanComp.canBeEditable()).toBe(true);
  });

  it("starts with the checkbox in the cell's state and saves every toggle at once, staying in the editor", async () => {
    const user = setupUser();
    const onTableEvent = jest.fn();
    const mounted = booleanColumn({}, editable);
    renderCell(mounted, cellParamsOf(false), { cellProps: { editable: true, onTableEvent }, editing: true });
    expect(checkbox().checked).toBe(false);

    await user.click(checkbox());
    expect(mounted.changeSet()).toEqual({ [ROW_KEY]: true });
    expect(onTableEvent).toHaveBeenCalledWith(COLUMN_EDITED_EVENT);
    expect(checkbox()).toBeInTheDocument();

    // toggling back to the stored value withdraws the change
    await user.click(checkbox());
    expect(mounted.changeSet()).toEqual({ [ROW_KEY]: null });
  });

  it("leaves the editor on Enter and keeps the saved value", async () => {
    const user = setupUser();
    const onTableEvent = jest.fn();
    const mounted = booleanColumn({}, editable);
    const { container, rerenderCell } = renderCell(mounted, cellParamsOf(true), {
      cellProps: { editable: true, onTableEvent },
      editing: true,
    });
    await user.click(checkbox());
    expect(mounted.changeSet()).toEqual({ [ROW_KEY]: false });
    // the table renders the cell again with the saved value, as it does after every change of the column
    act(() => rerenderCell());
    await user.keyboard("{Enter}");
    await waitFor(() => expect(screen.queryByRole("checkbox")).toBeNull());
    expect(mounted.changeSet()).toEqual({ [ROW_KEY]: false });
    expect(onTableEvent).toHaveBeenCalledTimes(1);
    expect(cellText(container)).toBe("");
  });

  it("ignores keys other than Enter", async () => {
    const user = setupUser();
    const mounted = booleanColumn({}, editable);
    renderCell(mounted, cellParamsOf(true), { cellProps: { editable: true }, editing: true });
    await user.keyboard("a");
    expect(checkbox()).toBeInTheDocument();
  });

  it("leaves the editor when the checkbox loses focus", async () => {
    const user = setupUser();
    const mounted = booleanColumn({}, editable);
    renderCell(mounted, cellParamsOf(true), { cellProps: { editable: true }, editing: true });
    await waitFor(() => expect(document.activeElement).toBe(checkbox()));
    await user.tab();
    await waitFor(() => expect(screen.queryByRole("checkbox")).toBeNull());
    expect(mounted.changeSet()[ROW_KEY] ?? null).toBeNull();
  });
});

describe("boolean column property view", () => {
  it("offers the value, false-value and icon controls, and sets the false value", async () => {
    const user = setupUser();
    const { mounted } = await renderPropertyView(BooleanComp, { text: "true" });
    [trans("table.columnValue"), trans("table.falseValues"), trans("table.iconTrue"), trans("table.iconFalse"), trans("table.iconNull")].forEach(
      (label) => expect(screen.getByText(label)).toBeInTheDocument()
    );
    await user.click(screen.getByText(DASH));
    expect((mounted.comp().toJsonValue() as any).falseValues).toBe(DASH);
  });
});
