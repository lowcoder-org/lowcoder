import copy from "copy-to-clipboard";
import { act, screen } from "@testing-library/react";
import { trans } from "i18n";
import { cellParamsOf, mountColumn } from "test/tableComp/columnCell.test.helpers";
import { renderPropertyView } from "test/compHarness.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { firedEvents, recordedEvents } from "test/displayComps/displayComps.test.helpers";
import {
  ButtonComp,
  ButtonTypeOptions,
  ColumnValueTooltip,
  fixOldActionData,
} from "./simpleColumnTypeComps";
import {
  DOUBLE_CLICK_WINDOW_MS,
  ICON_IMAGE_URI,
  liveDisplayValue,
  renderLiveCell,
} from "./columnTypeComps/columnTypeCells.test.helpers";

jest.mock("copy-to-clipboard");

const LABEL = "Run";
const OLD_HANDLER = { compType: "copyToClipboard", comp: { value: "old-click" } };
const buttonColumn = (comp: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) =>
  mountColumn({ compType: "button", comp: { text: "{{currentCell}}", ...comp } }, extra);

describe("fixOldActionData", () => {
  it("returns data without a value as it is", () => {
    expect(fixOldActionData(undefined)).toBeUndefined();
    expect(fixOldActionData(null)).toBeNull();
  });

  it("wraps the single handler of the old format into a click event", () => {
    expect(fixOldActionData({ text: LABEL, onClick: OLD_HANDLER })).toEqual({
      text: LABEL,
      onClick: [{ name: "click", handler: OLD_HANDLER }],
    });
  });

  it("keeps data that already holds an event list, or no handler at all", () => {
    const list = { text: LABEL, onClick: [{ name: "click", handler: OLD_HANDLER }] };
    expect(fixOldActionData(list)).toBe(list);
    const none = { text: LABEL };
    expect(fixOldActionData(none)).toBe(none);
  });
});

describe("button column constants", () => {
  it("offers the primary, default and text button types", () => {
    expect(ButtonTypeOptions.map((option) => option.value)).toEqual(["primary", "default", "text"]);
  });

  it("explains the column value with the shared tooltip", () => {
    expect(ColumnValueTooltip).toBe(trans("table.columnValueTooltip"));
  });
});

describe("button column view", () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it("draws a primary button with the cell value as its label, and the same text in displayData", () => {
    const mounted = buttonColumn();
    const params = cellParamsOf(LABEL);
    renderLiveCell(mounted, params);
    const button = screen.getByRole("button", { name: LABEL });
    console.log("[simpleColumnTypeComps] button classes", button.className);
    expect(button).toHaveClass("ant-btn-primary");
    expect(liveDisplayValue(mounted, params)).toBe(LABEL);
  });

  it.each([
    ["default", "ant-btn-default"],
    ["text", "ant-btn-text"],
  ])("draws a %s button when the type says so", (buttonType, className) => {
    renderLiveCell(buttonColumn({ buttonType }), cellParamsOf(LABEL));
    expect(screen.getByRole("button", { name: LABEL })).toHaveClass(className);
  });

  it("disables the button, and does not fire click for a disabled button", async () => {
    const user = setupUser({ fakeTimers: true });
    renderLiveCell(buttonColumn({ disabled: "true", onClick: recordedEvents("click") }), cellParamsOf(LABEL));
    const button = screen.getByRole("button", { name: LABEL });
    expect(button).toBeDisabled();
    await user.click(button);
    act(() => {
      jest.advanceTimersByTime(DOUBLE_CLICK_WINDOW_MS);
    });
    expect(firedEvents()).toEqual([]);
  });

  it("shows the loading state, and hides the suffix icon while loading", () => {
    const withLoading = renderLiveCell(
      buttonColumn({ loading: "true", suffixIcon: ICON_IMAGE_URI }),
      cellParamsOf(LABEL)
    );
    expect(screen.getByRole("button")).toHaveClass("ant-btn-loading");
    expect(withLoading.container.querySelectorAll("img")).toHaveLength(0);
    withLoading.unmount();

    const idle = renderLiveCell(buttonColumn({ suffixIcon: ICON_IMAGE_URI }), cellParamsOf(LABEL));
    expect(idle.container.querySelectorAll("img")).toHaveLength(1);
  });

  it("an icon without text makes a compact icon-only button, without the blank label", () => {
    renderLiveCell(buttonColumn({ text: "", prefixIcon: ICON_IMAGE_URI }), cellParamsOf(""));
    const button = screen.getByRole("button");
    expect(button.textContent).toBe("");
    expect(button).toHaveStyle({ padding: "0 8px" });
  });

  it("a suffix icon next to the text is spaced from it, and one without text is not", () => {
    const withText = renderLiveCell(buttonColumn({ suffixIcon: ICON_IMAGE_URI }), cellParamsOf(LABEL));
    expect(withText.container.querySelector("img")!.parentElement).toHaveStyle({ marginLeft: "8px" });
    withText.unmount();
    const iconOnly = renderLiveCell(buttonColumn({ text: "", suffixIcon: ICON_IMAGE_URI }), cellParamsOf(""));
    expect(iconOnly.container.querySelector("img")!.parentElement).toHaveStyle({ marginLeft: "0" });
  });

  it("an empty button keeps a blank label so that it does not disappear", () => {
    renderLiveCell(buttonColumn({ text: "" }), cellParamsOf(""));
    expect(screen.getByRole("button").textContent).toBe(" ");
  });

  it("fires click once the double-click window has passed, and doubleClick for two quick clicks", async () => {
    const user = setupUser({ fakeTimers: true });
    renderLiveCell(buttonColumn({ onClick: recordedEvents("click", "doubleClick") }), cellParamsOf(LABEL));
    const button = screen.getByRole("button", { name: LABEL });

    await user.click(button);
    expect(firedEvents()).toEqual([]);
    act(() => {
      jest.advanceTimersByTime(DOUBLE_CLICK_WINDOW_MS);
    });
    expect(firedEvents()).toEqual(["click"]);

    await user.click(button);
    await user.click(button);
    act(() => {
      jest.advanceTimersByTime(DOUBLE_CLICK_WINDOW_MS * 2);
    });
    expect(firedEvents()).toEqual(["click", "doubleClick"]);
  });

  it("is never editable: a double click does not open an editor", async () => {
    const user = setupUser({ fakeTimers: true });
    const { container } = renderLiveCell(buttonColumn({}, { editable: true }), cellParamsOf(LABEL), {
      cellProps: { editable: true },
    });
    await user.dblClick(screen.getByRole("button", { name: LABEL }));
    expect(container.querySelector("input")).toBeNull();
    expect(screen.getByRole("button", { name: LABEL })).toBeInTheDocument();
  });
});

describe("button column of the old data format", () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it("a single click handler saved before the event list still runs on click", async () => {
    const user = setupUser({ fakeTimers: true });
    renderLiveCell(buttonColumn({ onClick: OLD_HANDLER }), cellParamsOf(LABEL));
    await user.click(screen.getByRole("button", { name: LABEL }));
    act(() => {
      jest.advanceTimersByTime(DOUBLE_CLICK_WINDOW_MS);
    });
    expect((copy as unknown as jest.Mock).mock.calls.map((args) => args[0])).toEqual(["old-click"]);
  });
});

describe("button column property view", () => {
  it("offers the value, icons, type, loading, disabled and the event handlers", async () => {
    const user = setupUser();
    const { mounted } = await renderPropertyView(ButtonComp, { text: LABEL });
    [
      trans("table.columnValue"),
      trans("button.prefixIcon"),
      trans("button.suffixIcon"),
      trans("table.type"),
      trans("prop.disabled"),
    ].forEach((label) => expect(screen.getAllByText(label).length).toBeGreaterThan(0));
    await user.click(screen.getByRole("button", { name: /add/i }));
    expect((mounted.comp().toJsonValue() as any).onClick).toHaveLength(1);
  });

  it("switches the button type with the radio buttons", async () => {
    const user = setupUser();
    const { mounted } = await renderPropertyView(ButtonComp, { text: LABEL });
    await user.click(screen.getByText(trans("table.defaultButton")));
    expect((mounted.comp().toJsonValue() as any).buttonType).toBe("default");
  });
});
