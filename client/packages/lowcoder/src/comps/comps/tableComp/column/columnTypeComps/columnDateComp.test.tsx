import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { trans } from "i18n";
import { cellParamsOf, mountColumn, renderCell } from "test/tableComp/columnCell.test.helpers";
import { renderLiveCell } from "./columnTypeComps.test.helpers";
import { renderPropertyView } from "test/compHarness.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { DateComp, formatDate } from "./columnDateComp";
import { DateTimeComp } from "./columnDateTimeComp";

const COLUMN_EDITED_EVENT = "columnEdited";
const ROW_KEY = "0";
const DATE_TEXT = "2024-03-05";
const DATE_TIME_TEXT = "2024-03-05 14:30:00";
const PICKED_DAY_TITLE = "2024-03-12";
const LOCAL_EPOCH_MS = new Date(2024, 2, 5, 14, 30, 0).getTime();

const dateColumn = (comp: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) =>
  mountColumn({ compType: "date", comp: { text: "{{currentCell}}", ...comp } }, extra);
const dateTimeColumn = (comp: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) =>
  mountColumn({ compType: "dateTime", comp: { text: "{{currentCell}}", ...comp } }, extra);
const pickerInput = () => screen.getByRole("textbox") as HTMLInputElement;

describe("formatDate", () => {
  it.each([
    { name: "an ISO date", input: DATE_TEXT, format: "DD/MM/YYYY", expected: "05/03/2024" },
    { name: "a date and time", input: DATE_TIME_TEXT, format: "YYYY-MM-DD HH:mm", expected: "2024-03-05 14:30" },
    { name: "a millisecond timestamp, as local time", input: String(LOCAL_EPOCH_MS), format: "YYYY-MM-DD HH:mm", expected: "2024-03-05 14:30" },
    { name: "an empty string", input: "", format: "YYYY-MM-DD", expected: "" },
    { name: "text that is no date", input: "not a date", format: "YYYY-MM-DD", expected: "" },
  ])("formats $name", ({ input, format, expected }) => {
    console.log("[columnDateComp] formatDate", JSON.stringify(input), format, "->", JSON.stringify(formatDate(input, format)));
    expect(formatDate(input, format)).toBe(expected);
  });
});

describe("date column view", () => {
  it("shows the cell value in the configured format and exports the formatted text", () => {
    const mounted = dateColumn({ format: "DD/MM/YYYY" });
    const params = cellParamsOf(DATE_TEXT);
    const { container } = renderCell(mounted, params);
    expect(container.textContent).toBe("05/03/2024");
    expect(mounted.displayValue(params)).toBe("05/03/2024");
  });

  it("uses the date format by default and shows nothing for a cell that is no date", () => {
    const mounted = dateColumn();
    const ok = renderCell(mounted, cellParamsOf(DATE_TIME_TEXT));
    expect(ok.container.textContent).toBe(DATE_TEXT);
    const bad = renderCell(mounted, cellParamsOf("soon"), { key: "1" });
    expect(bad.container.textContent).toBe("");
    expect(mounted.displayValue(cellParamsOf("soon"), "1")).toBe("");
  });
});

describe("date time column view", () => {
  it("shows date and time by default and in a configured format", () => {
    const params = cellParamsOf(DATE_TIME_TEXT);
    const byDefault = dateTimeColumn();
    expect(renderCell(byDefault, params).container.textContent).toBe(DATE_TIME_TEXT);
    expect(byDefault.displayValue(params)).toBe(DATE_TIME_TEXT);
    const custom = dateTimeColumn({ format: "HH:mm" });
    expect(renderCell(custom, params, { key: "1" }).container.textContent).toBe("14:30");
    expect(custom.displayValue(params, "1")).toBe("14:30");
  });
});

describe("date column editing", () => {
  const editable = { editable: true };

  it("is an editable column type", () => {
    expect(DateComp.canBeEditable()).toBe(true);
    expect(DateTimeComp.canBeEditable()).toBe(true);
  });

  it("opens the picker on the cell's date and commits a picked day on Enter", async () => {
    const user = setupUser();
    const onTableEvent = jest.fn();
    const mounted = dateColumn({}, editable);
    renderCell(mounted, cellParamsOf(DATE_TEXT), { cellProps: { editable: true, onTableEvent }, editing: true });
    expect(pickerInput().value).toBe(DATE_TEXT);

    await user.click(await screen.findByTitle(PICKED_DAY_TITLE));
    expect(pickerInput().value).toBe(PICKED_DAY_TITLE);
    fireEvent.keyDown(pickerInput(), { key: "Enter" });
    console.log("[columnDateComp] change set", JSON.stringify(mounted.changeSet()));
    expect(mounted.changeSet()).toEqual({ [ROW_KEY]: PICKED_DAY_TITLE });
    expect(onTableEvent).toHaveBeenCalledWith(COLUMN_EDITED_EVENT);
  });

  it("does not leave the editor on Enter while the panel is still open", async () => {
    const mounted = dateColumn({}, editable);
    renderCell(mounted, cellParamsOf(DATE_TEXT), { cellProps: { editable: true }, editing: true });
    await screen.findByTitle(PICKED_DAY_TITLE);
    fireEvent.keyDown(pickerInput(), { key: "Enter" });
    expect(mounted.changeSet()[ROW_KEY] ?? null).toBeNull();
  });

  it("commits on blur", async () => {
    const mounted = dateColumn({}, editable);
    renderCell(mounted, cellParamsOf(DATE_TEXT), { cellProps: { editable: true }, editing: true });
    const user = setupUser();
    await user.click(await screen.findByTitle(PICKED_DAY_TITLE));
    fireEvent.blur(pickerInput());
    await waitFor(() => expect(mounted.changeSet()).toEqual({ [ROW_KEY]: PICKED_DAY_TITLE }));
  });

  it("keeps the mouse press inside the editor so the cell does not take it", () => {
    const mounted = dateColumn({}, editable);
    const { container } = renderCell(mounted, cellParamsOf(DATE_TEXT), { cellProps: { editable: true }, editing: true });
    const wrapper = container.querySelector(".editing-wrapper")!.firstElementChild!;
    const notPrevented = fireEvent.mouseDown(wrapper);
    expect(notPrevented).toBe(false);
  });

  it("opens at the epoch for an empty cell, written in the input format of the column", async () => {
    const mounted = dateColumn({ inputFormat: "DD/MM/YYYY" }, editable);
    renderCell(mounted, cellParamsOf(""), { cellProps: { editable: true }, editing: true });
    console.log("[columnDateComp] empty cell picker value", pickerInput().value);
    // the epoch is shown as a local calendar day, which is 31/12/1969 west of Greenwich
    const epoch = new Date(0);
    const two = (n: number) => String(n).padStart(2, "0");
    expect(pickerInput().value).toBe(`${two(epoch.getDate())}/${two(epoch.getMonth() + 1)}/${epoch.getFullYear()}`);
  });
});

describe("date time column editing", () => {
  it("picks a day and a time and commits the full date time", async () => {
    const user = setupUser();
    const onTableEvent = jest.fn();
    const mounted = dateTimeColumn({}, { editable: true });
    renderCell(mounted, cellParamsOf(DATE_TIME_TEXT), { cellProps: { editable: true, onTableEvent }, editing: true });
    expect(pickerInput().value).toBe(DATE_TIME_TEXT);

    await user.click(await screen.findByTitle(PICKED_DAY_TITLE));
    await user.click(screen.getByRole("button", { name: /ok/i }));
    fireEvent.keyDown(pickerInput(), { key: "Enter" });
    console.log("[columnDateTimeComp] change set", JSON.stringify(mounted.changeSet()));
    expect(mounted.changeSet()).toEqual({ [ROW_KEY]: "2024-03-12 14:30:00" });
    expect(onTableEvent).toHaveBeenCalledWith(COLUMN_EDITED_EVENT);
  });
});

describe("date and date time property views", () => {
  it.each([
    { name: "date", Comp: DateComp },
    { name: "date time", Comp: DateTimeComp },
  ])("the $name column offers the value, format and input format controls", async ({ Comp }) => {
    await renderPropertyView(Comp, { text: DATE_TEXT });
    expect(screen.getByText(trans("table.columnValue"))).toBeInTheDocument();
    expect(screen.getAllByText(trans("date.format")).length).toBeGreaterThan(0);
  });
});

describe("date editor after its teardown", () => {
  // Proves only the editor's own mouse-press guard (no `EditableCell` code sits between the press and `preventDefault`).
  // The change, blur and Enter guards cannot be told apart from the `EditableCell` guard behind them, so they are not tested.
  it("lets a mouse press through to the cell instead of keeping it inside the editor", () => {
    const mounted = dateColumn({}, { editable: true });
    const { container } = renderLiveCell(mounted, cellParamsOf(DATE_TEXT), {
      cellProps: { editable: true },
      editing: true,
      tornDown: true,
    });
    expect(fireEvent.mouseDown(container.querySelector(".editing-wrapper")!.firstElementChild!)).toBe(true);
  });
});
