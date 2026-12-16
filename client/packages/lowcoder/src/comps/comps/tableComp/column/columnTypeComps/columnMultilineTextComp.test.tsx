import { screen, waitFor } from "@testing-library/react";
import { trans } from "i18n";
import { cellParamsOf, mountColumn, renderCell } from "test/tableComp/columnCell.test.helpers";
import { renderPropertyView } from "test/compHarness.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { ColumnMultilineTextComp } from "./columnMultilineTextComp";

const TEXT = "first line\nsecond line";
const EDITED = "rewritten\nin two lines";
const NUMBER_CELL = 42;
const COLUMN_EDITED_EVENT = "columnEdited";
const ROW_KEY = "0";

const multilineColumn = (comp: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) =>
  mountColumn({ compType: "multilineText", comp: { text: "{{currentCell}}", ...comp } }, extra);
const textArea = () => screen.getByRole("textbox") as HTMLTextAreaElement;
const saveButton = () => screen.getByRole("button", { name: trans("table.multilineEditorSave") });
const cancelButton = () => screen.getByRole("button", { name: trans("table.multilineEditorCancel") });

describe("multiline text column view", () => {
  it("keeps the line break of the cell value and exports the raw value", () => {
    const mounted = multilineColumn();
    const params = cellParamsOf(TEXT);
    const { container } = renderCell(mounted, params);
    expect(container.textContent).toBe(TEXT);
    expect(mounted.displayValue(params)).toBe(TEXT);
  });

  it("writes a numeric cell value as its text but exports the number as it is", () => {
    const mounted = multilineColumn();
    const params = cellParamsOf(NUMBER_CELL);
    const { container } = renderCell(mounted, params);
    console.log("[columnMultilineTextComp] text", container.textContent, "display", mounted.displayValue(params));
    expect(container.textContent).toBe(String(NUMBER_CELL));
    expect(mounted.displayValue(params)).toBe(NUMBER_CELL);
  });
});

describe("multiline text column editing", () => {
  const editable = { editable: true };

  it("is an editable column type", () => {
    expect(ColumnMultilineTextComp.canBeEditable()).toBe(true);
  });

  it("opens a modal editor with the text, focused at its end, and saves the new text", async () => {
    const user = setupUser();
    const onTableEvent = jest.fn();
    const mounted = multilineColumn({}, editable);
    renderCell(mounted, cellParamsOf(TEXT), { cellProps: { editable: true, onTableEvent }, editing: true });

    expect(screen.getByText(trans("table.multilineEditorTitle"))).toBeInTheDocument();
    expect(textArea().value).toBe(TEXT);
    await waitFor(() => expect(document.activeElement).toBe(textArea()));
    expect(textArea().selectionStart).toBe(TEXT.length);

    await user.clear(textArea());
    await user.type(textArea(), EDITED);
    await user.click(saveButton());
    expect(mounted.changeSet()).toEqual({ [ROW_KEY]: EDITED });
    expect(onTableEvent).toHaveBeenCalledWith(COLUMN_EDITED_EVENT);
    await waitFor(() => expect(screen.queryByRole("textbox")).toBeNull());
  });

  it("leaves the cell as it was when the editor is cancelled", async () => {
    const user = setupUser();
    const onTableEvent = jest.fn();
    const mounted = multilineColumn({}, editable);
    const { container } = renderCell(mounted, cellParamsOf(TEXT), {
      cellProps: { editable: true, onTableEvent },
      editing: true,
    });

    await user.type(textArea(), " more");
    await user.click(cancelButton());
    expect(mounted.changeSet()[ROW_KEY] ?? null).toBeNull();
    expect(onTableEvent).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByRole("textbox")).toBeNull());
    expect(container.textContent).toBe(TEXT);
  });

  it("saving a numeric cell unchanged is no edit", async () => {
    const user = setupUser();
    const onTableEvent = jest.fn();
    const mounted = multilineColumn({}, editable);
    renderCell(mounted, cellParamsOf(NUMBER_CELL), { cellProps: { editable: true, onTableEvent }, editing: true });

    expect(textArea().value).toBe(String(NUMBER_CELL));
    await user.click(saveButton());
    expect(mounted.changeSet()[ROW_KEY] ?? null).toBeNull();
    expect(onTableEvent).not.toHaveBeenCalled();
  });
});

describe("multiline text column property view", () => {
  it("offers the column value control", async () => {
    await renderPropertyView(ColumnMultilineTextComp, { text: TEXT });
    expect(screen.getByText(trans("table.columnValue"))).toBeInTheDocument();
  });
});
