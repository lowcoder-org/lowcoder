import copy from "copy-to-clipboard";
import { act, screen } from "@testing-library/react";
import { trans } from "i18n";
import { cellParamsOf, mountColumn } from "test/tableComp/columnCell.test.helpers";
import { renderPropertyView } from "test/compHarness.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { firedEvents, recordedEvents } from "test/displayComps/displayComps.test.helpers";
import { LinkComp } from "./columnLinkComp";
import { ColumnLinksComp } from "./columnLinksComp";
import { liveDisplayValue, renderLiveCell as renderCell } from "./columnTypeComps.test.helpers";

jest.mock("copy-to-clipboard");

const DOUBLE_CLICK_WINDOW_MS = 300;
const LABEL = "Open docs";
const EDITED = "Open the manual";
const COLUMN_EDITED_EVENT = "columnEdited";
const ROW_KEY = "0";

const linkColumn = (comp: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) =>
  mountColumn({ compType: "link", comp: { text: "{{currentCell}}", ...comp } }, extra);
const editInput = () => screen.getByRole("textbox") as HTMLInputElement;

describe("link column view", () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it("shows the cell value as the link text and puts the same text in displayData", () => {
    const mounted = linkColumn();
    const params = cellParamsOf(LABEL);
    renderCell(mounted, params);
    const link = screen.getByText(LABEL);
    console.log("[columnLinkComp] link tag", link.tagName, "display", liveDisplayValue(mounted, params));
    expect(link.tagName).toBe("A");
    expect(liveDisplayValue(mounted, params)).toBe(LABEL);
  });

  it("fires the click event once the double-click window has passed, and doubleClick for two quick clicks", async () => {
    const user = setupUser({ fakeTimers: true });
    const mounted = linkColumn({ onClick: recordedEvents("click", "doubleClick") });
    renderCell(mounted, cellParamsOf(LABEL));

    await user.click(screen.getByText(LABEL));
    expect(firedEvents()).toEqual([]);
    act(() => {
      jest.advanceTimersByTime(DOUBLE_CLICK_WINDOW_MS);
    });
    expect(firedEvents()).toEqual(["click"]);

    (copy as unknown as jest.Mock).mockClear();
    await user.click(screen.getByText(LABEL));
    await user.click(screen.getByText(LABEL));
    act(() => {
      jest.advanceTimersByTime(DOUBLE_CLICK_WINDOW_MS * 2);
    });
    expect(firedEvents()).toEqual(["doubleClick"]);
  });

  it("fires no event for a disabled link", async () => {
    const user = setupUser({ fakeTimers: true });
    const mounted = linkColumn({ onClick: recordedEvents("click", "doubleClick"), disabled: "true" });
    renderCell(mounted, cellParamsOf(LABEL));

    await user.click(screen.getByText(LABEL));
    await user.click(screen.getByText(LABEL));
    act(() => {
      jest.advanceTimersByTime(DOUBLE_CLICK_WINDOW_MS * 2);
    });
    expect(firedEvents()).toEqual([]);
  });

  it("migrates the old single-handler onClick of a stored column into a click event", async () => {
    const user = setupUser({ fakeTimers: true });
    const oldHandler = { compType: "copyToClipboard", comp: { value: "old-click" } };
    const mounted = linkColumn({ onClick: oldHandler });
    renderCell(mounted, cellParamsOf(LABEL));

    await user.click(screen.getByText(LABEL));
    act(() => {
      jest.advanceTimersByTime(DOUBLE_CLICK_WINDOW_MS);
    });
    expect(firedEvents()).toEqual(["old-click"]);
  });
});

describe("link column editing", () => {
  const editable = { editable: true };

  it("is an editable column type", () => {
    expect(LinkComp.canBeEditable()).toBe(true);
    expect(ColumnLinksComp.canBeEditable()).toBe(false);
  });

  it("opens the editor on a double click of the cell and commits the typed text on Enter", async () => {
    const user = setupUser();
    const onTableEvent = jest.fn();
    const mounted = linkColumn({}, editable);
    const { container } = renderCell(mounted, cellParamsOf(LABEL), { cellProps: { editable: true, onTableEvent } });

    const overlay = container.firstElementChild!.children[1] as HTMLElement;
    await user.dblClick(overlay);
    expect(editInput().value).toBe(LABEL);

    await user.clear(editInput());
    await user.type(editInput(), `${EDITED}{Enter}`);
    console.log("[columnLinkComp] change set", JSON.stringify(mounted.changeSet()));
    expect(mounted.changeSet()).toEqual({ [ROW_KEY]: EDITED });
    expect(onTableEvent).toHaveBeenCalledWith(COLUMN_EDITED_EVENT);
    // back in the normal view the changed text is the link text, while the cell data stays as it was
    expect(screen.getByText(EDITED).tagName).toBe("A");
    expect(liveDisplayValue(mounted, cellParamsOf(LABEL))).toBe(LABEL);
  });

  it("commits on blur, and does not report an edit that leaves the text as it was", async () => {
    const user = setupUser();
    const onTableEvent = jest.fn();
    const mounted = linkColumn({}, editable);
    renderCell(mounted, cellParamsOf(LABEL), { cellProps: { editable: true, onTableEvent }, editing: true });

    await user.type(editInput(), "!");
    await user.tab();
    expect(mounted.changeSet()).toEqual({ [ROW_KEY]: `${LABEL}!` });
    expect(onTableEvent).toHaveBeenCalledTimes(1);

    // typing the original text back is no change: the stored change is cleared and no event goes out
    onTableEvent.mockClear();
    const second = linkColumn({}, editable);
    renderCell(second, cellParamsOf(LABEL), { cellProps: { editable: true, onTableEvent }, editing: true });
    await user.type(editInput(), "!{Backspace}{Enter}");
    expect(second.changeSet()[ROW_KEY] ?? null).toBeNull();
    expect(onTableEvent).not.toHaveBeenCalled();
  });
});

describe("link column property view", () => {
  it("offers the value, disabled and click-event controls, and adds an event handler", async () => {
    const user = setupUser();
    const { mounted } = await renderPropertyView(LinkComp, { text: LABEL });
    expect(screen.getByText(trans("table.columnValue"))).toBeInTheDocument();
    expect(screen.getByText(trans("prop.disabled"))).toBeInTheDocument();
    expect((mounted.comp().toJsonValue() as any).onClick).toBeUndefined();

    await user.click(screen.getByText(trans("addItem")));
    const onClick = (mounted.comp().toJsonValue() as any).onClick;
    console.log("[columnLinkComp] onClick after add", JSON.stringify(onClick));
    expect(onClick).toHaveLength(1);
    expect(onClick[0].name).toBe("click");
  });
});

describe("link column editor after its teardown", () => {
  // Proves only the editor's own change guard: the typed text goes to the editor's local state, which no `EditableCell` code
  // guards. Blur and Enter guards cannot be told apart from the `EditableCell` guard behind them, so they are not tested.
  it("keeps the typed text out of a torn-down editor", async () => {
    const user = setupUser();
    const onTableEvent = jest.fn();
    const mounted = linkColumn({}, { editable: true });
    renderCell(mounted, cellParamsOf(LABEL), { cellProps: { editable: true, onTableEvent }, editing: true, tornDown: true });

    await user.type(editInput(), "x");
    expect(editInput().value).toBe(LABEL);
  });
});
