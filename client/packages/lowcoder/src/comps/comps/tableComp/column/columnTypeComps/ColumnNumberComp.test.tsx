import { act, screen, waitFor } from "@testing-library/react";
import { trans } from "i18n";
import { cellParamsOf } from "test/tableComp/columnCell.test.helpers";
import { renderPropertyView } from "test/compHarness.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { restoreProperty } from "test/teardown.test.helpers";
import { firedEvents, recordedEvents } from "test/displayComps/displayComps.test.helpers";
import { ColumnNumberComp } from "./ColumnNumberComp";
import {
  changeOf,
  COLUMN_EDITED_EVENT,
  DOUBLE_CLICK_WINDOW_MS,
  editableColumn,
  enterEdit,
  ICON_IMAGE_URI,
  liveDisplayValue,
  renderLiveCell,
} from "./columnTypeCells.test.helpers";

jest.mock("copy-to-clipboard");

const numberColumn = (comp: Record<string, unknown> = {}) =>
  editableColumn("number", { text: "{{currentCell}}", ...comp });
const shown = (comp: Record<string, unknown>, cell: number) =>
  renderLiveCell(numberColumn(comp), cellParamsOf(cell)).container.textContent;
const editInput = () => screen.getByRole("spinbutton") as HTMLInputElement;

describe("number column view", () => {
  it("shows a whole number by flooring the value unless the column is float", () => {
    const text = shown({}, 3.7);
    console.log("[ColumnNumberComp] 3.7 as integer column ->", text);
    expect(text).toBe("3");
  });

  it("a float column shows the value without trailing zeros", () => {
    expect(shown({ float: true, precision: 2 }, 1.5)).toBe("1.5");
    expect(shown({ float: true, precision: 2 }, 2)).toBe("2");
  });

  it("puts the prefix and the suffix text around the number", () => {
    expect(shown({ prefix: "$", suffix: "kg" }, 7)).toBe("$7kg");
  });

  it("draws the prefix and the suffix icon", () => {
    const { container } = renderLiveCell(
      numberColumn({ prefixIcon: ICON_IMAGE_URI, suffixIcon: ICON_IMAGE_URI }),
      cellParamsOf(5)
    );
    expect(container.querySelectorAll("img")).toHaveLength(2);
    expect(container.textContent).toBe("5");
  });

  it("puts the raw number, not the formatted text, in displayData", () => {
    const mounted = numberColumn({ prefix: "$", suffix: "kg" });
    const display = liveDisplayValue(mounted, cellParamsOf(3.7));
    console.log("[ColumnNumberComp] displayData", display);
    expect(display).toBe(3.7);
  });
});

describe("number column events", () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it("fires click once the double-click window has passed, and doubleClick for two quick clicks", async () => {
    const user = setupUser({ fakeTimers: true });
    renderLiveCell(numberColumn({ onEvent: recordedEvents("click", "doubleClick") }), cellParamsOf(8));

    await user.click(screen.getByText("8"));
    expect(firedEvents()).toEqual([]);
    act(() => {
      jest.advanceTimersByTime(DOUBLE_CLICK_WINDOW_MS);
    });
    expect(firedEvents()).toEqual(["click"]);

    await user.click(screen.getByText("8"));
    await user.click(screen.getByText("8"));
    act(() => {
      jest.advanceTimersByTime(DOUBLE_CLICK_WINDOW_MS * 2);
    });
    expect(firedEvents()).toEqual(["click", "doubleClick"]);
  });
});

describe("number column editing", () => {
  it("opens a number input holding the value", async () => {
    const user = setupUser();
    const rendered = renderLiveCell(numberColumn(), cellParamsOf(12), { cellProps: { editable: true } });
    await enterEdit(user, rendered);
    expect(editInput().value).toBe("12");
  });

  it("typing a new number and leaving the input saves it and raises columnEdited once", async () => {
    const user = setupUser();
    const mounted = numberColumn();
    const onTableEvent = jest.fn();
    const rendered = renderLiveCell(mounted, cellParamsOf(12), { cellProps: { editable: true, onTableEvent } });
    await enterEdit(user, rendered);
    await user.clear(editInput());
    await user.type(editInput(), "34");
    await user.tab();

    console.log("[ColumnNumberComp] saved", changeOf(mounted), "events", onTableEvent.mock.calls);
    expect(changeOf(mounted)).toBe(34);
    expect(onTableEvent.mock.calls).toEqual([[COLUMN_EDITED_EVENT]]);
    rendered.rerenderCell();
    expect(rendered.container.textContent).toBe("34");
  });

  it("Enter saves the number too", async () => {
    const user = setupUser();
    const mounted = numberColumn();
    const rendered = renderLiveCell(mounted, cellParamsOf(12), { cellProps: { editable: true } });
    await enterEdit(user, rendered);
    await user.clear(editInput());
    await user.type(editInput(), "56{Enter}");
    expect(changeOf(mounted)).toBe(56);
    expect(screen.queryByRole("spinbutton")).toBeNull();
  });

  it("an integer column floors a typed decimal", async () => {
    const user = setupUser();
    const mounted = numberColumn();
    const rendered = renderLiveCell(mounted, cellParamsOf(12), { cellProps: { editable: true } });
    await enterEdit(user, rendered);
    await user.clear(editInput());
    await user.type(editInput(), "5.7");
    await user.tab();
    expect(changeOf(mounted)).toBe(5);
  });

  it("a float column keeps the typed decimals up to its precision", async () => {
    const user = setupUser();
    const mounted = numberColumn({ float: true, precision: 2 });
    const rendered = renderLiveCell(mounted, cellParamsOf(1.5), { cellProps: { editable: true } });
    await enterEdit(user, rendered);
    await user.tripleClick(editInput());
    await user.keyboard("2.25");
    await user.tab();
    expect(changeOf(mounted)).toBe(2.25);
  });

  it("clearing the input saves 0, not an empty value", async () => {
    const user = setupUser();
    const mounted = numberColumn();
    const rendered = renderLiveCell(mounted, cellParamsOf(12), { cellProps: { editable: true } });
    await enterEdit(user, rendered);
    await user.clear(editInput());
    await user.tab();
    expect(changeOf(mounted)).toBe(0);
  });

  it("the arrow keys move the value by the configured step", async () => {
    const user = setupUser();
    const mounted = editableColumn("number", { text: "{{currentCell}}", step: "5" });
    const rendered = renderLiveCell(mounted, cellParamsOf(10), { cellProps: { editable: true } });
    await enterEdit(user, rendered);
    await user.type(editInput(), "{ArrowUp}");
    await user.tab();
    expect(changeOf(mounted)).toBe(15);
  });

  it("leaving the input untouched is no change and raises no event", async () => {
    const user = setupUser();
    const mounted = numberColumn();
    const onTableEvent = jest.fn();
    const rendered = renderLiveCell(mounted, cellParamsOf(12), { cellProps: { editable: true, onTableEvent } });
    await enterEdit(user, rendered);
    await user.tab();
    expect(changeOf(mounted)).toBeNull();
    expect(onTableEvent).not.toHaveBeenCalled();
  });
});

describe("number column property view", () => {
  const floatSwitch = () => screen.getByRole("checkbox") as HTMLInputElement;

  it("lists the value, step, prefix, suffix, icons, float and the event handlers", async () => {
    await renderPropertyView(ColumnNumberComp, { text: "1" });
    [
      trans("table.columnValue"),
      trans("table.numberStep"),
      trans("table.prefix"),
      trans("table.suffix"),
      trans("button.prefixIcon"),
      trans("button.suffixIcon"),
      trans("table.float"),
    ].forEach((label) => expect(screen.getAllByText(label).length).toBeGreaterThan(0));
  });

  it("offers the precision only while the column is float, and floors the step when float is switched off", async () => {
    const user = setupUser();
    const { mounted } = await renderPropertyView(ColumnNumberComp, { text: "1", step: "2.5" });
    expect(screen.queryByText(trans("table.precision"))).toBeNull();

    await user.click(floatSwitch());
    expect(screen.getByText(trans("table.precision"))).toBeInTheDocument();
    expect((mounted.comp().toJsonValue() as any).float).toBe(true);
    // switching float on keeps the fractional step
    expect((mounted.comp().toJsonValue() as any).step).toBe("2.5");

    await user.click(floatSwitch());
    expect(screen.queryByText(trans("table.precision"))).toBeNull();
    const json = mounted.comp().toJsonValue() as any;
    console.log("[ColumnNumberComp] after float off", JSON.stringify(json));
    expect(json.step).toBe("2");
  });

  it("floors a fractional step when the step input is left on an integer column", async () => {
    const user = setupUser();
    const { mounted, view } = await renderPropertyView(ColumnNumberComp, { text: "1", step: "2.5" });
    await waitFor(() => expect(view.container.querySelectorAll(".cm-content").length).toBeGreaterThan(1));
    const stepEditor = view.container.querySelectorAll(".cm-content")[1] as HTMLElement;
    // jsdom has no layout: CodeMirror measures the caret through `Range.getClientRects`
    restoreProperty(Range.prototype, "getClientRects", Object.getOwnPropertyDescriptor(Range.prototype, "getClientRects"));
    Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
    await user.click(stepEditor);
    expect((mounted.comp().toJsonValue() as any).step).toBe("2.5");
    await user.click(document.body);
    await waitFor(() => expect((mounted.comp().toJsonValue() as any).step).toBe("2"));
  });

  it("keeps a fractional step when the step input is left on a float column", async () => {
    const user = setupUser();
    const { mounted, view } = await renderPropertyView(ColumnNumberComp, { text: "1", step: "2.5", float: true });
    await waitFor(() => expect(view.container.querySelectorAll(".cm-content").length).toBeGreaterThan(1));
    const stepEditor = view.container.querySelectorAll(".cm-content")[1] as HTMLElement;
    restoreProperty(Range.prototype, "getClientRects", Object.getOwnPropertyDescriptor(Range.prototype, "getClientRects"));
    Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
    await user.click(stepEditor);
    await user.click(document.body);
    await waitFor(() => expect((mounted.comp().toJsonValue() as any).step).toBe("2.5"));
  });

  it("adds an event handler", async () => {
    const user = setupUser();
    const { mounted } = await renderPropertyView(ColumnNumberComp, { text: "1" });
    await user.click(screen.getByRole("button", { name: /add/i }));
    expect((mounted.comp().toJsonValue() as any).onEvent).toHaveLength(1);
  });
});

describe("number column editing of decimals", () => {
  let user: ReturnType<typeof setupUser>;
  let mounted: ReturnType<typeof numberColumn>;
  beforeEach(async () => {
    user = setupUser();
    mounted = numberColumn({ float: true, precision: 2 });
    const rendered = renderLiveCell(mounted, cellParamsOf(1.5), { cellProps: { editable: true } });
    await enterEdit(user, rendered);
  });

  // COV-DEF-083: a float cell that is cleared snaps back to 0.00 under the caret, so a new decimal is typed after it (plans/coverage-defects.md)
  it.failing("COV-DEF-083 a cleared float cell takes a newly typed decimal as typed", async () => {
    await user.clear(editInput());
    await user.type(editInput(), "2.25");
    await user.tab();
    console.log("[ColumnNumberComp] saved after clear and type 2.25:", changeOf(mounted));
    expect(changeOf(mounted)).toBe(2.25);
  });
});
