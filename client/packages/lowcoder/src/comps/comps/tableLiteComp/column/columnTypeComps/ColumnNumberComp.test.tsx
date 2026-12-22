import copy from "copy-to-clipboard";
import { screen } from "@testing-library/react";
import { trans } from "i18n";
import { renderPropertyView } from "test/compHarness.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { cellParamsOf, displayValueOf, mountColumn, renderCell } from "../../tableLite.test.helpers";
import { ColumnNumberComp } from "./ColumnNumberComp";

jest.mock("copy-to-clipboard");

const CLICK_WINDOW_MS = 300;
const ICON_IMAGE_URI = "data:image/png;base64,iVBORw0KGgo=";
const copied = () => (copy as unknown as jest.Mock).mock.calls.map((args) => args[0] as string);
const handlers = (...names: string[]) => names.map((name) => ({ name, handler: { compType: "copyToClipboard", comp: { value: name } } }));
const numberColumn = (comp: Record<string, unknown> = {}) => mountColumn({ compType: "number", comp: { text: "{{currentCell}}", ...comp } });
const shown = (comp: Record<string, unknown>, cell: number) => renderCell(numberColumn(comp), cellParamsOf(cell)).container.textContent;

describe("number column view", () => {
  it("shows a whole number by flooring the value unless the column is float", () => {
    expect(shown({}, 3.7)).toBe("3");
    expect(shown({}, -3.2)).toBe("-4");
  });

  it("a float column shows the value without trailing zeros", () => {
    expect(shown({ float: true, precision: 2 }, 1.5)).toBe("1.5");
    expect(shown({ float: true, precision: 2 }, 2)).toBe("2");
  });

  it("puts the prefix and the suffix text around the number", () => {
    expect(shown({ prefix: "$", suffix: "kg" }, 7)).toBe("$7kg");
  });

  it("draws the prefix and the suffix icon", () => {
    const { container } = renderCell(numberColumn({ prefixIcon: ICON_IMAGE_URI, suffixIcon: ICON_IMAGE_URI }), cellParamsOf(5));
    expect(container.querySelectorAll("img")).toHaveLength(2);
    expect(container.textContent).toBe("5");
  });

  it("puts the raw number in displayData", () => {
    expect(displayValueOf(numberColumn(), cellParamsOf(3.7))).toBe(3.7);
  });

  // COV-DEF-285: a float column draws one decimal more than its precision (plans/coverage-defects.md)
  describe("a float column of precision 2 and the value 3.14159", () => {
    let text: string | null;
    beforeEach(() => {
      text = shown({ float: true, precision: 2 }, 3.14159);
    });

    it("draws the value (precondition)", () => {
      expect(text).toContain("3.14");
    });

    it.failing("COV-DEF-285 draws two decimals", () => {
      expect(text).toBe("3.14");
    });
  });
});

describe("number column events", () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it("a click runs the click handler after the double click window, two quick clicks the double click handler", async () => {
    const user = setupUser({ fakeTimers: true });
    const { container } = renderCell(numberColumn({ onEvent: handlers("click", "doubleClick") }), cellParamsOf(5));
    await user.click(container.firstElementChild as HTMLElement);
    jest.advanceTimersByTime(CLICK_WINDOW_MS);
    expect(copied()).toEqual(["click"]);
    await user.dblClick(container.firstElementChild as HTMLElement);
    jest.advanceTimersByTime(CLICK_WINDOW_MS);
    expect(copied()).toEqual(["click", "doubleClick"]);
  });
});

describe("number column property view", () => {
  const floatSwitch = () => screen.getByRole("checkbox") as HTMLInputElement;

  it("lists the value, step, prefix, suffix, icons and float", async () => {
    await renderPropertyView(ColumnNumberComp, { text: "1" });
    [trans("table.columnValue"), trans("table.numberStep"), trans("table.prefix"), trans("table.suffix"), trans("table.float")].forEach((label) =>
      expect(screen.getAllByText(label).length).toBeGreaterThan(0)
    );
  });

  it("offers the precision only while the column is float, and floors the step when float is switched off", async () => {
    const user = setupUser();
    const { mounted } = await renderPropertyView(ColumnNumberComp, { text: "1", step: "2.5" });
    expect(screen.queryByText(trans("table.precision"))).toBeNull();
    await user.click(floatSwitch());
    expect(screen.getByText(trans("table.precision"))).toBeInTheDocument();
    expect((mounted.comp().toJsonValue() as any).float).toBe(true);
    expect((mounted.comp().toJsonValue() as any).step).toBe("2.5");
    await user.click(floatSwitch());
    expect(screen.queryByText(trans("table.precision"))).toBeNull();
    expect((mounted.comp().toJsonValue() as any).float ?? false).toBe(false);
    expect((mounted.comp().toJsonValue() as any).step).toBe("2");
  });
});

