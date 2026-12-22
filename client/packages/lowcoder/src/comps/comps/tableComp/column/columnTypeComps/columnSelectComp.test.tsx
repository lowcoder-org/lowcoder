import copy from "copy-to-clipboard";
import { render, screen } from "@testing-library/react";
import { trans } from "i18n";
import { cellParamsOf } from "test/tableComp/columnCell.test.helpers";
import { renderPropertyView } from "test/compHarness.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { ColumnSelectComp, SelectCellView } from "./columnSelectComp";
import {
  changeOf,
  COLUMN_EDITED_EVENT,
  editableColumn,
  enterEdit,
  ICON_IMAGE_URI,
  liveDisplayValue,
  renderLiveCell,
} from "./columnTypeCells.test.helpers";

jest.mock("copy-to-clipboard");

const OPTIONS = [
  { value: "1", label: "One" },
  { value: "2", label: "Two" },
];
const ICON_TEST_ID = "prefix-icon";

const cellText = (value: string | undefined, options = OPTIONS) => {
  const { container } = render(<SelectCellView options={options} value={value} />);
  console.log(`[columnSelectComp] value ${JSON.stringify(value)} -> ${JSON.stringify(container.textContent)}`);
  return container.textContent;
};

describe("SelectCellView", () => {
  test("a value that matches an option shows the option's label", () => {
    expect(cellText("1")).toBe("One");
  });

  test("the option's prefix icon is drawn with its label", () => {
    const options = [{ value: "1", label: "One", prefixIcon: <i data-testid={ICON_TEST_ID} /> }];
    const { getByTestId, container } = render(<SelectCellView options={options} value="1" />);
    expect(getByTestId(ICON_TEST_ID)).toBeTruthy();
    expect(container.textContent).toBe("One");
  });

  test("a value that matches no option is shown as written, as a summary row's free text is", () => {
    expect(cellText("Total")).toBe("Total");
    expect(cellText("7")).toBe("7");
  });

  test("an empty value, or no option at all, draws nothing", () => {
    expect(cellText("")).toBe("");
    expect(cellText("", [])).toBe("");
    expect(cellText(undefined)).toBe("");
  });
});

const COLUMN_OPTIONS = [
  { value: "1", label: "One" },
  { value: "2", label: "Two" },
  { value: "3", label: "Three" },
];
const manualOptionList = (options: Array<Record<string, unknown>> = COLUMN_OPTIONS) => ({
  optionType: "manual",
  manual: { manual: options },
});
/** An event list that copies `marker` when the click event fires, so that the marker tells which handler ran. */
const copiesOnClick = (marker: string) => [
  { name: "click", handler: { compType: "copyToClipboard", comp: { value: marker } } },
];
const copiedMarkers = () => (copy as unknown as jest.Mock).mock.calls.map((args) => args[0] as string);
const selectColumn = (comp: Record<string, unknown> = {}) =>
  editableColumn("select", { text: "{{currentCell}}", options: manualOptionList(), ...comp });
const selectedLabel = (container: HTMLElement) =>
  container.querySelector(".ant-select-selection-item")?.textContent ?? null;
const pickOption = async (user: ReturnType<typeof setupUser>, container: HTMLElement, label: string) => {
  await user.click(container.querySelector(".ant-select-selector") as HTMLElement);
  await user.click(await screen.findByText(label, { selector: ".option-label span" }));
};

describe("select column view", () => {
  it("shows the label of the option that the cell value names, and the value of an unknown option as written", () => {
    expect(renderLiveCell(selectColumn(), cellParamsOf("2")).container.textContent).toBe("Two");
    expect(renderLiveCell(selectColumn(), cellParamsOf("9")).container.textContent).toBe("9");
  });

  it("draws the prefix icon of the option", () => {
    const options = [{ value: "1", label: "One", prefixIcon: ICON_IMAGE_URI }];
    const { container } = renderLiveCell(selectColumn({ options: manualOptionList(options) }), cellParamsOf("1"));
    expect(container.querySelectorAll("img")).toHaveLength(1);
    expect(container.textContent).toBe("One");
  });

  it("puts the raw cell value, not the label, in displayData", () => {
    expect(liveDisplayValue(selectColumn(), cellParamsOf("2"))).toBe("2");
  });
});

describe("select column editing", () => {
  it("opens a select showing the label of the current value", async () => {
    const user = setupUser();
    const rendered = renderLiveCell(selectColumn(), cellParamsOf("1"), { cellProps: { editable: true } });
    await enterEdit(user, rendered);
    expect(selectedLabel(rendered.container)).toBe("One");
  });

  it("choosing an option saves it at once, raises columnEdited once, and runs the option's and the column's click handlers", async () => {
    const user = setupUser();
    const options = [
      { value: "1", label: "One" },
      { value: "2", label: "Two", onEvent: copiesOnClick("option") },
    ];
    const mounted = selectColumn({ options: manualOptionList(options), onEvent: copiesOnClick("column") });
    const onTableEvent = jest.fn();
    const rendered = renderLiveCell(mounted, cellParamsOf("1"), { cellProps: { editable: true, onTableEvent } });
    await enterEdit(user, rendered);
    await pickOption(user, rendered.container, "Two");

    console.log("[columnSelectComp] saved", changeOf(mounted), "events", onTableEvent.mock.calls, "copied", copiedMarkers());
    expect(changeOf(mounted)).toBe("2");
    expect(selectedLabel(rendered.container)).toBe("Two");
    expect(onTableEvent.mock.calls).toEqual([[COLUMN_EDITED_EVENT]]);
    expect(copiedMarkers()).toEqual(["option", "column"]);

    // the table rebuilds the cell with the saved value; leaving the select adds no second change event
    rendered.rerenderCell();
    await user.click(document.body);
    expect(onTableEvent.mock.calls).toEqual([[COLUMN_EDITED_EVENT]]);
    expect(rendered.container.textContent).toBe("Two");
  });

  it("an option without a handler still runs the column's handler", async () => {
    const user = setupUser();
    const mounted = selectColumn({ onEvent: copiesOnClick("column") });
    const rendered = renderLiveCell(mounted, cellParamsOf("1"), { cellProps: { editable: true } });
    await enterEdit(user, rendered);
    await pickOption(user, rendered.container, "Three");
    expect(copiedMarkers()).toEqual(["column"]);
    expect(changeOf(mounted)).toBe("3");
  });

  it("picking the original option again leaves no change in the set", async () => {
    const user = setupUser();
    const mounted = selectColumn();
    const rendered = renderLiveCell(mounted, cellParamsOf("1"), { cellProps: { editable: true } });
    await enterEdit(user, rendered);
    await pickOption(user, rendered.container, "Two");
    await pickOption(user, rendered.container, "One");
    expect(changeOf(mounted)).toBeNull();
  });

  it("leaving the select untouched is no change and raises no event", async () => {
    const user = setupUser();
    const mounted = selectColumn();
    const onTableEvent = jest.fn();
    const rendered = renderLiveCell(mounted, cellParamsOf("1"), { cellProps: { editable: true, onTableEvent } });
    await enterEdit(user, rendered);
    await user.click(document.body);
    expect(changeOf(mounted)).toBeNull();
    expect(onTableEvent).not.toHaveBeenCalled();
  });
});

describe("select column clear button", () => {
  let user: ReturnType<typeof setupUser>;
  let mounted: ReturnType<typeof selectColumn>;
  let rendered: ReturnType<typeof renderLiveCell>;
  const clearSelect = () => user.click(rendered.container.querySelector(".ant-select-clear") as HTMLElement);
  beforeEach(async () => {
    user = setupUser();
    mounted = selectColumn();
    rendered = renderLiveCell(mounted, cellParamsOf("1"), { cellProps: { editable: true } });
    await enterEdit(user, rendered);
  });

  const editorOpen = () => rendered.container.querySelector(".ant-select") !== null;

  it("precondition: the clear button empties the select while the editor stays open", async () => {
    await clearSelect();
    expect(selectedLabel(rendered.container)).toBeNull();
    expect(editorOpen()).toBe(true);
  });

  it("precondition: leaving the editor closes it", async () => {
    await clearSelect();
    await user.click(document.body);
    rendered.rerenderCell();
    expect(editorOpen()).toBe(false);
  });

  // COV-DEF-086: clearing the select, which offers a clear button, saves nothing: the cell reverts (plans/coverage-defects.md)
  it.failing("COV-DEF-086 clearing the select and leaving the cell empties the cell", async () => {
    await clearSelect();
    await user.click(document.body);
    rendered.rerenderCell();
    console.log("[columnSelectComp] cell text after clear", JSON.stringify(rendered.container.textContent), "saved", JSON.stringify(changeOf(mounted)));
    expect(editorOpen()).toBe(false);
    expect(rendered.container.textContent).toBe("");
  });
});

describe("select column property view", () => {
  it("offers the value, the option list and the event handlers", async () => {
    const user = setupUser();
    const { mounted } = await renderPropertyView(ColumnSelectComp, { text: "1" });
    [trans("table.columnValue"), trans("optionsControl.optionList")].forEach((label) =>
      expect(screen.getAllByText(label).length).toBeGreaterThan(0)
    );
    // two lists have an Add button: the options (first) and the event handlers (last)
    const [addOption, addHandler] = screen.getAllByRole("button", { name: /add/i });
    const optionCount = () => (mounted.comp().toJsonValue() as any).options.manual.manual.length;
    const initialCount = optionCount();
    await user.click(addOption);
    expect(optionCount()).toBe(initialCount + 1);
    await user.click(addHandler);
    expect((mounted.comp().toJsonValue() as any).onEvent).toHaveLength(1);
  });
});
