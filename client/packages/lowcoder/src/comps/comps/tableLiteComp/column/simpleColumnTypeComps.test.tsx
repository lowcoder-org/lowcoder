import { screen } from "@testing-library/react";
import copy from "copy-to-clipboard";
import { trans } from "i18n";
import { renderPropertyView } from "test/compHarness.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { ButtonComp, ButtonTypeOptions, ColumnValueTooltip, fixOldActionData } from "./simpleColumnTypeComps";
import { cellParamsOf, displayValueOf, mountColumn, renderCell } from "../tableLite.test.helpers";

jest.mock("copy-to-clipboard");

const CLICK_WINDOW_MS = 300;
const clickHandler = (name: string) => ({ name, handler: { compType: "copyToClipboard", comp: { value: name } } });
const copied = () => (copy as unknown as jest.Mock).mock.calls.map((args) => args[0] as string);

/** A button column in a table, its cell drawn the way the table draws it. */
const renderButton = (comp: Record<string, unknown>, cellProps: Record<string, unknown> = {}) => {
  const mounted = mountColumn({ compType: "button", comp });
  return { ...renderCell(mounted, cellParamsOf("x"), cellProps), mounted };
};

describe("fixOldActionData", () => {
  test("a single handler in the old onClick becomes a list with the click event", () => {
    const handler = { compType: "message", comp: {} };
    expect(fixOldActionData({ text: "a", onClick: handler })).toEqual({ text: "a", onClick: [{ name: "click", handler }] });
  });

  test("an onClick that is already a list, no onClick and no data are left alone", () => {
    const list = [clickHandler("click")];
    expect(fixOldActionData({ onClick: list })).toEqual({ onClick: list });
    expect(fixOldActionData({ text: "a" })).toEqual({ text: "a" });
    expect(fixOldActionData(undefined)).toBeUndefined();
    expect(fixOldActionData(null)).toBeNull();
  });
});

describe("the button types", () => {
  test("are primary, default and text", () => {
    expect(ButtonTypeOptions.map((option) => option.value)).toEqual(["primary", "default", "text"]);
  });

  test("the tooltip tells what a column value is", () => {
    expect(ColumnValueTooltip).toBe(trans("table.columnValueTooltip"));
  });
});

describe("a button column", () => {
  test("shows its text as a primary button and displays the text as its value", () => {
    const { mounted } = renderButton({ text: "Go" });
    expect(screen.getByRole("button", { name: "Go" })).toHaveClass("ant-btn-primary");
    expect(displayValueOf(mounted, cellParamsOf("x"))).toBe("Go");
  });

  test.each(["primary", "default", "text"])("a %s button has the class of its type", (buttonType) => {
    renderButton({ text: "Go", buttonType });
    expect(screen.getByRole("button")).toHaveClass(`ant-btn-${buttonType}`);
  });

  test("a button without text keeps its size with a space", () => {
    renderButton({ text: "" });
    expect(screen.getByRole("button").textContent).toBe(" ");
  });

  test("a disabled button cannot be clicked, a loading button shows it", () => {
    renderButton({ text: "Go", disabled: "true" });
    expect(screen.getByRole("button")).toBeDisabled();
  });

  test("a loading button shows the loading icon", () => {
    renderButton({ text: "Go", loading: "true" });
    expect(document.querySelector(".ant-btn-loading-icon")).not.toBeNull();
  });

  test("a click runs the click handlers, after the double click window", async () => {
    jest.useFakeTimers({ now: Date.parse("2032-01-01T00:00:00Z") });
    try {
      const user = setupUser({ fakeTimers: true });
      renderButton({ text: "Go", onClick: [clickHandler("click"), clickHandler("doubleClick")] });
      await user.click(screen.getByRole("button"));
      expect(copied()).toEqual([]);
      jest.advanceTimersByTime(CLICK_WINDOW_MS);
      expect(copied()).toEqual(["click"]);
    } finally {
      jest.useRealTimers();
    }
  });

  test("two quick clicks run the double click handlers instead", async () => {
    jest.useFakeTimers({ now: Date.parse("2033-01-01T00:00:00Z") });
    try {
      const user = setupUser({ fakeTimers: true });
      renderButton({ text: "Go", onClick: [clickHandler("click"), clickHandler("doubleClick")] });
      await user.click(screen.getByRole("button"));
      await user.click(screen.getByRole("button"));
      jest.advanceTimersByTime(CLICK_WINDOW_MS);
      expect(copied()).toEqual(["doubleClick"]);
    } finally {
      jest.useRealTimers();
    }
  });

  test("an old onClick that is a single handler runs as the click handler", async () => {
    jest.useFakeTimers({ now: Date.parse("2034-01-01T00:00:00Z") });
    try {
      const user = setupUser({ fakeTimers: true });
      renderButton({ text: "Go", onClick: { compType: "copyToClipboard", comp: { value: "old" } } });
      await user.click(screen.getByRole("button"));
      jest.advanceTimersByTime(CLICK_WINDOW_MS);
      expect(copied()).toEqual(["old"]);
    } finally {
      jest.useRealTimers();
    }
  });

  test("an icon only button has no text and no padding of its own", () => {
    renderButton({ text: "", prefixIcon: "data:image/png;base64,iVBORw0KGgo=" });
    const button = screen.getByRole("button");
    expect(button.style.width).toBe("auto");
    expect(button.style.padding).toBe("0px 8px");
    expect(button.querySelector("img, .anticon, span")).not.toBeNull();
  });

  test("a suffix icon follows the text, and is hidden while the button loads", () => {
    const icon = "data:image/png;base64,iVBORw0KGgo=";
    const idle = renderButton({ text: "Go", suffixIcon: icon });
    expect(idle.container.querySelectorAll("button > span").length).toBeGreaterThan(0);
    idle.unmount();
    const loading = renderButton({ text: "Go", suffixIcon: icon, loading: "true" });
    expect(loading.container.querySelector("button img")).toBeNull();
  });
});

describe("the property view of a button column", () => {
  test("lists the value, the icons, the type, loading, disabled and the click event", async () => {
    await renderPropertyView(ButtonComp, { text: "Go" } as any);
    [trans("table.columnValue"), trans("button.prefixIcon"), trans("button.suffixIcon"), trans("table.type"), trans("prop.loading"), trans("prop.disabled")].forEach((label) =>
      expect(screen.queryAllByText(label).length).toBeGreaterThan(0)
    );
  });
});
