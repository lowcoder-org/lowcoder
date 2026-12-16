import { screen } from "@testing-library/react";
import { trans } from "i18n";
import { cellParamsOf } from "test/tableComp/columnCell.test.helpers";
import { renderPropertyView } from "test/compHarness.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { firedEvents, recordedEvents } from "test/displayComps/displayComps.test.helpers";
import { SwitchComp } from "./columnSwitchComp";
import {
  changeOf,
  COLUMN_EDITED_EVENT,
  editableColumn,
  enterEdit,
  liveDisplayValue,
  renderLiveCell,
} from "./columnTypeCells.test.helpers";

jest.mock("copy-to-clipboard");

const switchColumn = (comp: Record<string, unknown> = {}) =>
  editableColumn("switch", { switchState: "{{currentCell}}", ...comp });
const theSwitch = () => screen.getByRole("switch") as HTMLButtonElement;

describe("switch column view", () => {
  it.each([
    [true, "true"],
    [false, "false"],
  ])("a cell of %s draws the switch with aria-checked=%s", (cell, ariaChecked) => {
    renderLiveCell(switchColumn(), cellParamsOf(cell));
    console.log("[columnSwitchComp] cell", cell, "aria-checked", theSwitch().getAttribute("aria-checked"));
    expect(theSwitch()).toHaveAttribute("aria-checked", ariaChecked);
  });

  it("the switch in the normal view is disabled, so a click does not toggle it", async () => {
    const user = setupUser();
    const mounted = switchColumn();
    renderLiveCell(mounted, cellParamsOf(false));
    expect(theSwitch()).toBeDisabled();
    await user.click(theSwitch());
    expect(theSwitch()).toHaveAttribute("aria-checked", "false");
    expect(changeOf(mounted)).toBeNull();
  });

  it("puts the boolean in displayData", () => {
    expect(liveDisplayValue(switchColumn(), cellParamsOf(true))).toBe(true);
    expect(liveDisplayValue(switchColumn(), cellParamsOf(false))).toBe(false);
  });
});

describe("switch column editing", () => {
  it("opens an enabled switch in the state of the cell", async () => {
    const user = setupUser();
    const rendered = renderLiveCell(switchColumn(), cellParamsOf(true), { cellProps: { editable: true } });
    await enterEdit(user, rendered);
    expect(theSwitch()).toBeEnabled();
    expect(theSwitch()).toHaveAttribute("aria-checked", "true");
  });

  it("toggling saves at once, raises columnEdited once, and leaving the cell adds no second event", async () => {
    const user = setupUser();
    const mounted = switchColumn();
    const onTableEvent = jest.fn();
    const rendered = renderLiveCell(mounted, cellParamsOf(false), { cellProps: { editable: true, onTableEvent } });
    await enterEdit(user, rendered);
    await user.click(theSwitch());
    console.log("[columnSwitchComp] saved after toggle", changeOf(mounted), "events", onTableEvent.mock.calls);
    expect(changeOf(mounted)).toBe(true);
    expect(theSwitch()).toHaveAttribute("aria-checked", "true");
    expect(onTableEvent.mock.calls).toEqual([[COLUMN_EDITED_EVENT]]);

    // the table rebuilds the cell with the saved value after the dispatch; the test host does it on request
    rendered.rerenderCell();
    await user.click(document.body);
    expect(changeOf(mounted)).toBe(true);
    expect(onTableEvent.mock.calls).toEqual([[COLUMN_EDITED_EVENT]]);
    rendered.rerenderCell();
    expect(theSwitch()).toHaveAttribute("aria-checked", "true");
  });

  it("toggling back to the original value leaves no change in the set", async () => {
    const user = setupUser();
    const mounted = switchColumn();
    const rendered = renderLiveCell(mounted, cellParamsOf(false), { cellProps: { editable: true } });
    await enterEdit(user, rendered);
    await user.click(theSwitch());
    await user.click(theSwitch());
    expect(changeOf(mounted)).toBeNull();
  });

  it("leaving the switch untouched is no change and raises no event", async () => {
    const user = setupUser();
    const mounted = switchColumn();
    const onTableEvent = jest.fn();
    const rendered = renderLiveCell(mounted, cellParamsOf(false), { cellProps: { editable: true, onTableEvent } });
    await enterEdit(user, rendered);
    await user.click(document.body);
    expect(changeOf(mounted)).toBeNull();
    expect(onTableEvent).not.toHaveBeenCalled();
  });

  it("fires change and then open when the switch is turned on, change and close when turned off", async () => {
    const user = setupUser();
    const mounted = switchColumn({ onEvent: recordedEvents("change", "true", "false") });
    const rendered = renderLiveCell(mounted, cellParamsOf(false), { cellProps: { editable: true } });
    await enterEdit(user, rendered);
    await user.click(theSwitch());
    expect(firedEvents()).toEqual(["change", "true"]);
    await user.click(theSwitch());
    expect(firedEvents()).toEqual(["change", "true", "change", "false"]);
  });
});

describe("switch column property view", () => {
  it("offers the column value, the event handlers and disabled", async () => {
    const user = setupUser();
    const { mounted } = await renderPropertyView(SwitchComp, { switchState: "true" });
    [trans("table.columnValue"), trans("prop.disabled")].forEach((label) =>
      expect(screen.getAllByText(label).length).toBeGreaterThan(0)
    );
    await user.click(screen.getByRole("button", { name: /add/i }));
    expect((mounted.comp().toJsonValue() as any).onEvent).toHaveLength(1);
  });
});
