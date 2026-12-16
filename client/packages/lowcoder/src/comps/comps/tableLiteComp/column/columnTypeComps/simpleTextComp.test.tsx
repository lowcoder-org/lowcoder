import copy from "copy-to-clipboard";
import { screen } from "@testing-library/react";
import { trans } from "i18n";
import { renderPropertyView } from "test/compHarness.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { cellParamsOf, displayValueOf, mountColumn, renderCell } from "../../tableLite.test.helpers";
import { SimpleTextComp } from "./simpleTextComp";

jest.mock("copy-to-clipboard");

const CLICK_WINDOW_MS = 300;
const ICON_IMAGE_URI = "data:image/png;base64,iVBORw0KGgo=";
const copied = () => (copy as unknown as jest.Mock).mock.calls.map((args) => args[0] as string);
const handlers = (...names: string[]) => names.map((name) => ({ name, handler: { compType: "copyToClipboard", comp: { value: name } } }));
const textColumn = (comp: Record<string, unknown> = {}) => mountColumn({ compType: "text", comp: { text: "{{currentCell}}", ...comp } });

describe("text column view", () => {
  it("shows the cell as text, and exports the cell as its display value", () => {
    const mounted = textColumn();
    const { container } = renderCell(mounted, cellParamsOf("hello"));
    expect(container.textContent).toBe("hello");
    expect(displayValueOf(mounted, cellParamsOf("hello"))).toBe("hello");
  });

  it("shows a number as text", () => {
    const { container } = renderCell(textColumn(), cellParamsOf(42));
    expect(container.textContent).toBe("42");
  });

  it("shows what the text expression makes of the row", () => {
    const mounted = textColumn({ text: "{{currentRow.first + ' ' + currentRow.last}}" });
    const { container } = renderCell(mounted, cellParamsOf("x", { first: "Ada", last: "Lovelace" }));
    expect(container.textContent).toBe("Ada Lovelace");
  });

  it("shows nothing for an empty cell", () => {
    expect(renderCell(textColumn({ text: "" }), cellParamsOf("x")).container.textContent).toBe("");
  });

  it("draws the prefix and the suffix icon around the text", () => {
    const { container } = renderCell(textColumn({ prefixIcon: ICON_IMAGE_URI, suffixIcon: ICON_IMAGE_URI }), cellParamsOf("t"));
    expect(container.querySelectorAll("img")).toHaveLength(2);
    expect(container.textContent).toBe("t");
  });

  it("draws no icon element for an unset icon", () => {
    expect(renderCell(textColumn(), cellParamsOf("t")).container.querySelectorAll("img, svg")).toHaveLength(0);
  });
});

describe("text column events", () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it("a click runs the click handler after the double click window", async () => {
    const user = setupUser({ fakeTimers: true });
    const { container } = renderCell(textColumn({ onEvent: handlers("click", "doubleClick") }), cellParamsOf("t"));
    await user.click(container.firstElementChild as HTMLElement);
    expect(copied()).toEqual([]);
    jest.advanceTimersByTime(CLICK_WINDOW_MS);
    expect(copied()).toEqual(["click"]);
  });

  it("two quick clicks run the double click handler", async () => {
    const user = setupUser({ fakeTimers: true });
    const { container } = renderCell(textColumn({ onEvent: handlers("click", "doubleClick") }), cellParamsOf("t"));
    await user.dblClick(container.firstElementChild as HTMLElement);
    jest.advanceTimersByTime(CLICK_WINDOW_MS);
    expect(copied()).toEqual(["doubleClick"]);
  });

  it("a click on a text without handlers does nothing", async () => {
    const user = setupUser({ fakeTimers: true });
    const { container } = renderCell(textColumn(), cellParamsOf("t"));
    await user.click(container.firstElementChild as HTMLElement);
    jest.advanceTimersByTime(CLICK_WINDOW_MS);
    expect(copied()).toEqual([]);
  });
});

describe("text column property view", () => {
  it("lists the value, the icons and the event handlers", async () => {
    await renderPropertyView(SimpleTextComp, { text: "a" });
    [trans("table.columnValue"), trans("button.prefixIcon"), trans("button.suffixIcon")].forEach((label) =>
      expect(screen.getAllByText(label).length).toBeGreaterThan(0)
    );
  });
});
