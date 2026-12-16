import copy from "copy-to-clipboard";
import { fireEvent, screen } from "@testing-library/react";
import { trans } from "i18n";
import { cellParamsOf, mountColumn, renderCell } from "test/tableComp/columnCell.test.helpers";
import { renderLiveCell } from "./columnTypeComps.test.helpers";
import { renderPropertyView } from "test/compHarness.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { firedEvents, recordedEvents } from "test/displayComps/displayComps.test.helpers";
import { ColumnMarkdownComp } from "./columnMarkdownComp";

jest.mock("copy-to-clipboard");

const MARKDOWN = "**bold** and a [link](https://example.test)";
const EDITED = "_italic_ text";
const COLUMN_EDITED_EVENT = "columnEdited";
const ROW_KEY = "0";

const markdownColumn = (comp: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) =>
  mountColumn({ compType: "markdown", comp: { text: "{{currentCell}}", ...comp } }, extra);

describe("markdown column view", () => {
  it("renders the cell value as markdown and exports the raw text as the display value", async () => {
    const mounted = markdownColumn();
    const params = cellParamsOf(MARKDOWN);
    const { container } = renderCell(mounted, params);
    // the markdown parser is a test-wide stub (config/test/mocks/react-markdown.js): the cell hands the raw text to it
    await screen.findByText(MARKDOWN);
    console.log("[columnMarkdownComp] html", container.innerHTML.slice(0, 300));
    expect(mounted.displayValue(params)).toBe(MARKDOWN);
  });

  it("fires the click event when the cell text is pressed", async () => {
    renderCell(markdownColumn({ onEvent: recordedEvents("click") }), cellParamsOf(MARKDOWN));
    fireEvent.click(await screen.findByText(MARKDOWN));
    expect(firedEvents()).toEqual(["click"]);
    expect(copy).toHaveBeenCalledTimes(1);
  });

  it("fires nothing for a press when no click handler is configured", async () => {
    renderCell(markdownColumn(), cellParamsOf(MARKDOWN));
    fireEvent.click(await screen.findByText(MARKDOWN));
    expect(firedEvents()).toEqual([]);
  });
});

describe("markdown column editing", () => {
  const editable = { editable: true };

  it("is an editable column type", () => {
    expect(ColumnMarkdownComp.canBeEditable()).toBe(true);
  });

  it("edits the raw markdown and renders the committed text", async () => {
    const user = setupUser();
    const onTableEvent = jest.fn();
    const mounted = markdownColumn({}, editable);
    const { container } = renderCell(mounted, cellParamsOf(MARKDOWN), {
      cellProps: { editable: true, onTableEvent },
      editing: true,
    });
    const input = screen.getByRole("textbox") as HTMLInputElement;
    expect(input.value).toBe(MARKDOWN);

    await user.clear(input);
    await user.type(input, `${EDITED}{Enter}`);
    expect(mounted.changeSet()).toEqual({ [ROW_KEY]: EDITED });
    expect(onTableEvent).toHaveBeenCalledWith(COLUMN_EDITED_EVENT);
    expect(container.querySelector("input")).toBeNull();
  });

  it("commits on blur, and an unchanged text is no edit", async () => {
    const user = setupUser();
    const onTableEvent = jest.fn();
    const mounted = markdownColumn({}, editable);
    renderCell(mounted, cellParamsOf(MARKDOWN), { cellProps: { editable: true, onTableEvent }, editing: true });
    await user.type(screen.getByRole("textbox"), "!");
    await user.tab();
    expect(mounted.changeSet()).toEqual({ [ROW_KEY]: `${MARKDOWN}!` });
    expect(onTableEvent).toHaveBeenCalledTimes(1);

    onTableEvent.mockClear();
    const unchanged = markdownColumn({}, editable);
    renderCell(unchanged, cellParamsOf(MARKDOWN), { cellProps: { editable: true, onTableEvent }, editing: true });
    await user.type(screen.getByRole("textbox"), "{Enter}");
    expect(unchanged.changeSet()[ROW_KEY] ?? null).toBeNull();
    expect(onTableEvent).not.toHaveBeenCalled();
  });
});

describe("markdown column property view", () => {
  it("offers the value and click-event controls", async () => {
    const user = setupUser();
    const { mounted } = await renderPropertyView(ColumnMarkdownComp, { text: MARKDOWN });
    expect(screen.getByText(trans("table.columnValue"))).toBeInTheDocument();
    await user.click(screen.getByText(trans("addItem")));
    expect((mounted.comp().toJsonValue() as any).onEvent).toHaveLength(1);
  });
});

describe("markdown column editor after its teardown", () => {
  // Proves only the editor's own change guard: the typed text goes to the editor's local state, which no `EditableCell` code
  // guards. Blur and Enter guards cannot be told apart from the `EditableCell` guard behind them, so they are not tested.
  it("keeps the typed text out of a torn-down editor", async () => {
    const user = setupUser();
    const onTableEvent = jest.fn();
    const mounted = markdownColumn({}, { editable: true });
    renderLiveCell(mounted, cellParamsOf(MARKDOWN), { cellProps: { editable: true, onTableEvent }, editing: true, tornDown: true });

    const input = screen.getByRole("textbox") as HTMLInputElement;
    await user.type(input, "x");
    // the editor's own cleanup has emptied its text, and the typed letter is not taken
    expect(input.value).not.toContain("x");
  });
});
