import { act, screen } from "@testing-library/react";
import { trans } from "i18n";
import { cellParamsOf } from "test/tableComp/columnCell.test.helpers";
import { renderPropertyView } from "test/compHarness.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { firedEvents, recordedEvents } from "test/displayComps/displayComps.test.helpers";
import { SimpleTextComp } from "./simpleTextComp";
import {
  changeOf,
  COLUMN_EDITED_EVENT,
  DOUBLE_CLICK_WINDOW_MS,
  editableColumn,
  enterEdit,
  ICON_IMAGE_URI,
  liveDisplayValue,
  overlayOf,
  renderLiveCell,
} from "./columnTypeCells.test.helpers";

jest.mock("copy-to-clipboard");

const SHOWN = "hello";
const EDITED = "bye";
const textColumn = (comp: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) =>
  editableColumn("text", { text: "{{currentCell}}", ...comp }, extra);
const editInput = () => screen.getByRole("textbox") as HTMLInputElement;

describe("text column view", () => {
  it("shows the cell value and the same text in displayData", () => {
    const mounted = textColumn();
    const params = cellParamsOf(SHOWN);
    const { container } = renderLiveCell(mounted, params);
    console.log("[simpleTextComp] cell html", container.textContent, "display", liveDisplayValue(mounted, params));
    expect(container.textContent).toBe(SHOWN);
    expect(liveDisplayValue(mounted, params)).toBe(SHOWN);
  });

  it("shows a number as written, and the display value keeps it a number", () => {
    const NUMBER = 42;
    const mounted = textColumn();
    const { container } = renderLiveCell(mounted, cellParamsOf(NUMBER));
    expect(container.textContent).toBe(String(NUMBER));
    expect(liveDisplayValue(mounted, cellParamsOf(NUMBER))).toBe(NUMBER);
  });

  it("draws the prefix and the suffix icon around the text, and nothing when no icon is set", () => {
    const withIcons = renderLiveCell(
      textColumn({ prefixIcon: ICON_IMAGE_URI, suffixIcon: ICON_IMAGE_URI }),
      cellParamsOf(SHOWN)
    );
    const images = withIcons.container.querySelectorAll("img");
    console.log("[simpleTextComp] icons drawn", images.length);
    expect(images).toHaveLength(2);
    // the text sits between the two icons
    const spans = Array.from(withIcons.container.querySelectorAll("div > div > span"));
    expect(spans.map((span) => span.textContent)).toEqual(["", SHOWN, ""]);
    withIcons.unmount();

    const without = renderLiveCell(textColumn(), cellParamsOf(SHOWN));
    expect(without.container.querySelectorAll("img")).toHaveLength(0);
  });
});

describe("text column events", () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it("fires click once the double-click window has passed, and doubleClick for two quick clicks", async () => {
    const user = setupUser({ fakeTimers: true });
    renderLiveCell(textColumn({ onEvent: recordedEvents("click", "doubleClick") }), cellParamsOf(SHOWN));

    await user.click(screen.getByText(SHOWN));
    expect(firedEvents()).toEqual([]);
    act(() => {
      jest.advanceTimersByTime(DOUBLE_CLICK_WINDOW_MS);
    });
    expect(firedEvents()).toEqual(["click"]);

    await user.click(screen.getByText(SHOWN));
    await user.click(screen.getByText(SHOWN));
    act(() => {
      jest.advanceTimersByTime(DOUBLE_CLICK_WINDOW_MS * 2);
    });
    expect(firedEvents()).toEqual(["click", "doubleClick"]);
  });

  it("does nothing on a click when no handler is bound", async () => {
    const user = setupUser({ fakeTimers: true });
    renderLiveCell(textColumn(), cellParamsOf(SHOWN));
    await user.click(screen.getByText(SHOWN));
    act(() => {
      jest.advanceTimersByTime(DOUBLE_CLICK_WINDOW_MS);
    });
    expect(firedEvents()).toEqual([]);
  });
});

describe("text column editing", () => {
  it("a double click opens an input holding the value", async () => {
    const user = setupUser();
    const rendered = renderLiveCell(textColumn(), cellParamsOf(SHOWN), { cellProps: { editable: true } });
    expect(screen.queryByRole("textbox")).toBeNull();
    await enterEdit(user, rendered);
    expect(editInput().value).toBe(SHOWN);
  });

  it("typing and leaving the input commits the new value into the change set and raises columnEdited once", async () => {
    const user = setupUser();
    const mounted = textColumn();
    const onTableEvent = jest.fn();
    const rendered = renderLiveCell(mounted, cellParamsOf(SHOWN), { cellProps: { editable: true, onTableEvent } });
    await enterEdit(user, rendered);
    await user.clear(editInput());
    await user.type(editInput(), EDITED);
    expect(changeOf(mounted)).toBeNull();
    await user.tab();

    console.log("[simpleTextComp] change set", JSON.stringify(mounted.changeSet()), "events", onTableEvent.mock.calls);
    expect(changeOf(mounted)).toBe(EDITED);
    expect(onTableEvent.mock.calls).toEqual([[COLUMN_EDITED_EVENT]]);
    rendered.rerenderCell();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(rendered.container.textContent).toBe(EDITED);
  });

  it("Enter commits the value as well", async () => {
    const user = setupUser();
    const mounted = textColumn();
    const rendered = renderLiveCell(mounted, cellParamsOf(SHOWN), { cellProps: { editable: true } });
    await enterEdit(user, rendered);
    await user.type(editInput(), "{Enter}");
    // nothing typed: the same value is not a change
    expect(changeOf(mounted)).toBeNull();
    await enterEdit(user, rendered);
    await user.clear(editInput());
    await user.type(editInput(), `${EDITED}{Enter}`);
    expect(changeOf(mounted)).toBe(EDITED);
  });

  it("leaving the input with the original value is no change and raises no event", async () => {
    const user = setupUser();
    const mounted = textColumn();
    const onTableEvent = jest.fn();
    const rendered = renderLiveCell(mounted, cellParamsOf(SHOWN), { cellProps: { editable: true, onTableEvent } });
    await enterEdit(user, rendered);
    await user.tab();
    expect(changeOf(mounted)).toBeNull();
    expect(onTableEvent).not.toHaveBeenCalled();
  });

  it("the cell is not editable unless the table says so", async () => {
    const user = setupUser();
    const rendered = renderLiveCell(textColumn(), cellParamsOf(SHOWN), { cellProps: { editable: false } });
    expect(overlayOf(rendered)).toBe(rendered.container.firstElementChild!.firstElementChild);
    await user.dblClick(screen.getByText(SHOWN));
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("starts in edit mode when the cell is already being edited", () => {
    renderLiveCell(textColumn(), cellParamsOf(SHOWN), { cellProps: { editable: true }, editing: true });
    expect(editInput().value).toBe(SHOWN);
  });
});

describe("text column property view", () => {
  it("offers the value, both icons and the event handlers, and adds a handler", async () => {
    const user = setupUser();
    const { mounted } = await renderPropertyView(SimpleTextComp, { text: SHOWN });
    [trans("table.columnValue"), trans("button.prefixIcon"), trans("button.suffixIcon")].forEach((label) =>
      expect(screen.getAllByText(label).length).toBeGreaterThan(0)
    );
    expect((mounted.comp().toJsonValue() as any).onEvent ?? []).toEqual([]);
    await user.click(screen.getByRole("button", { name: /add/i }));
    const handlers = (mounted.comp().toJsonValue() as any).onEvent;
    console.log("[simpleTextComp] handlers after add", JSON.stringify(handlers));
    expect(handlers).toHaveLength(1);
  });
});
