import { render } from "@testing-library/react";
import { SelectCellView } from "./columnSelectComp";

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
