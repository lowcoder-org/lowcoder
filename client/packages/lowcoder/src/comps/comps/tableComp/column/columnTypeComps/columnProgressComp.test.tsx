import { screen } from "@testing-library/react";
import { trans } from "i18n";
import { cellParamsOf } from "test/tableComp/columnCell.test.helpers";
import { renderPropertyView } from "test/compHarness.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { ProgressComp } from "./columnProgressComp";
import {
  changeOf,
  COLUMN_EDITED_EVENT,
  editableColumn,
  enterEdit,
  liveDisplayValue,
  renderLiveCell,
} from "./columnTypeCells.test.helpers";

const progressColumn = (comp: Record<string, unknown> = {}) =>
  editableColumn("progress", { text: "{{currentCell}}", ...comp });
const editInput = () => screen.getByRole("spinbutton") as HTMLInputElement;
const barOf = (container: HTMLElement) => container.querySelector(".ant-progress-bg") as HTMLElement;
const textOf = (container: HTMLElement) => container.querySelector(".ant-progress-text")?.textContent ?? null;

describe("progress column view", () => {
  it("fills the bar to the rounded percentage and prints it when showValue is on", () => {
    const { container } = renderLiveCell(progressColumn({ showValue: true }), cellParamsOf(45.6));
    console.log("[columnProgressComp] bar width", barOf(container)?.style.width, "text", textOf(container));
    expect(textOf(container)).toBe("46%");
    expect(barOf(container).style.width).toBe("46%");
  });

  it("prints no percentage when showValue is off, but still draws the bar", () => {
    const { container } = renderLiveCell(progressColumn({ showValue: false }), cellParamsOf(30));
    expect(textOf(container)).toBeNull();
    expect(barOf(container).style.width).toBe("30%");
  });

  it("rounds half up, and a full bar shows antd's success mark in place of the text", () => {
    expect(textOf(renderLiveCell(progressColumn({ showValue: true }), cellParamsOf(0.5)).container)).toBe("1%");
    const full = renderLiveCell(progressColumn({ showValue: true }), cellParamsOf(100)).container;
    expect(barOf(full).style.width).toBe("100%");
    expect(full.querySelector(".ant-progress-status-success")).not.toBeNull();
  });

  it("puts the raw number in displayData", () => {
    expect(liveDisplayValue(progressColumn(), cellParamsOf(45.6))).toBe(45.6);
  });
});

describe("progress column editing", () => {
  it("opens a number input holding the value", async () => {
    const user = setupUser();
    const rendered = renderLiveCell(progressColumn(), cellParamsOf(40), { cellProps: { editable: true } });
    await enterEdit(user, rendered);
    expect(editInput().value).toBe("40");
  });

  it("saves the typed percentage on blur, raises columnEdited once, and the bar follows", async () => {
    const user = setupUser();
    const mounted = progressColumn({ showValue: true });
    const onTableEvent = jest.fn();
    const rendered = renderLiveCell(mounted, cellParamsOf(40), { cellProps: { editable: true, onTableEvent } });
    await enterEdit(user, rendered);
    await user.clear(editInput());
    await user.type(editInput(), "75");
    await user.tab();

    console.log("[columnProgressComp] saved", changeOf(mounted), "events", onTableEvent.mock.calls);
    expect(changeOf(mounted)).toBe(75);
    expect(onTableEvent.mock.calls).toEqual([[COLUMN_EDITED_EVENT]]);
    rendered.rerenderCell();
    expect(textOf(rendered.container)).toBe("75%");
  });

  it("Enter saves the percentage", async () => {
    const user = setupUser();
    const mounted = progressColumn();
    const rendered = renderLiveCell(mounted, cellParamsOf(40), { cellProps: { editable: true } });
    await enterEdit(user, rendered);
    await user.clear(editInput());
    await user.type(editInput(), "10{Enter}");
    expect(changeOf(mounted)).toBe(10);
    expect(screen.queryByRole("spinbutton")).toBeNull();
  });

  it("the arrow keys step the percentage by one", async () => {
    const user = setupUser();
    const mounted = progressColumn();
    const rendered = renderLiveCell(mounted, cellParamsOf(40), { cellProps: { editable: true } });
    await enterEdit(user, rendered);
    await user.type(editInput(), "{ArrowUp}{ArrowUp}{ArrowDown}");
    await user.tab();
    expect(changeOf(mounted)).toBe(41);
  });

  it("does not go above 100 with the arrow key", async () => {
    const user = setupUser();
    const mounted = progressColumn();
    const rendered = renderLiveCell(mounted, cellParamsOf(100), { cellProps: { editable: true } });
    await enterEdit(user, rendered);
    await user.type(editInput(), "{ArrowUp}");
    await user.tab();
    expect(changeOf(mounted)).toBeNull();
  });

  it("clearing the input saves 0", async () => {
    const user = setupUser();
    const mounted = progressColumn();
    const rendered = renderLiveCell(mounted, cellParamsOf(40), { cellProps: { editable: true } });
    await enterEdit(user, rendered);
    await user.clear(editInput());
    await user.tab();
    expect(changeOf(mounted)).toBe(0);
  });

  it("leaving the input untouched is no change and raises no event", async () => {
    const user = setupUser();
    const mounted = progressColumn();
    const onTableEvent = jest.fn();
    const rendered = renderLiveCell(mounted, cellParamsOf(40), { cellProps: { editable: true, onTableEvent } });
    await enterEdit(user, rendered);
    await user.tab();
    expect(changeOf(mounted)).toBeNull();
    expect(onTableEvent).not.toHaveBeenCalled();
  });
});

describe("progress column property view", () => {
  it("offers the value and the show-value switch, which turns showValue on", async () => {
    const user = setupUser();
    const { mounted } = await renderPropertyView(ProgressComp, { text: "50" });
    expect(screen.getAllByText(trans("table.columnValue")).length).toBeGreaterThan(0);
    expect(screen.getAllByText(trans("table.showValue")).length).toBeGreaterThan(0);
    expect((mounted.comp().toJsonValue() as any).showValue ?? false).toBe(false);
    await user.click(screen.getByRole("checkbox"));
    expect((mounted.comp().toJsonValue() as any).showValue).toBe(true);
  });
});
