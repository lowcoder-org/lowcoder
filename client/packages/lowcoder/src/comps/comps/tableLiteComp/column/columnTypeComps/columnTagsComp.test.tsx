import copy from "copy-to-clipboard";
import { screen } from "@testing-library/react";
import { trans } from "i18n";
import { renderPropertyView } from "test/compHarness.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { cellParamsOf, displayValueOf, mountColumn, renderCell } from "../../tableLite.test.helpers";
import { ColumnTagsComp } from "./columnTagsComp";

jest.mock("copy-to-clipboard");

const copied = () => (copy as unknown as jest.Mock).mock.calls.map((args) => args[0] as string);
const handler = (name: string) => [{ name: "click", handler: { compType: "copyToClipboard", comp: { value: name } } }];
const tagColumn = (comp: Record<string, unknown> = {}) => mountColumn({ compType: "tag", comp: { text: "{{currentCell}}", ...comp } });
const tagOptions = (options: Record<string, unknown>[]) => ({ tagColors: { optionType: "manual", manual: { manual: options } } });
const tagsOf = (container: HTMLElement) => Array.from(container.querySelectorAll(".ant-tag")) as HTMLElement[];
const texts = (container: HTMLElement) => tagsOf(container).map((tag) => tag.textContent);

describe("tag column view", () => {
  it("draws one tag for a single value", () => {
    expect(texts(renderCell(tagColumn(), cellParamsOf("red")).container)).toEqual(["red"]);
  });

  it("splits a comma separated value into tags", () => {
    expect(texts(renderCell(tagColumn(), cellParamsOf("a,b,c")).container)).toEqual(["a", "b", "c"]);
  });

  it("a value with a trailing comma only is one tag", () => {
    expect(texts(renderCell(tagColumn(), cellParamsOf("a,")).container)).toEqual(["a,"]);
  });

  it("draws the tags of an array", () => {
    const mounted = tagColumn({ text: "{{['x', 'y']}}" });
    expect(texts(renderCell(mounted, cellParamsOf("ignored")).container)).toEqual(["x", "y"]);
  });

  it("draws a JSON array written as text as its tags", () => {
    const mounted = tagColumn({ text: '{{"[\\"u\\", \\"v\\"]"}}' });
    expect(texts(renderCell(mounted, cellParamsOf("ignored")).container)).toEqual(["u", "v"]);
  });

  it("draws no tag for an empty value", () => {
    expect(tagsOf(renderCell(tagColumn(), cellParamsOf("")).container)).toHaveLength(0);
  });

  it("the display value joins the tags with commas", () => {
    expect(displayValueOf(tagColumn(), cellParamsOf("a,b"))).toBe("a,b");
    expect(displayValueOf(tagColumn({ text: "{{['x', 'y']}}" }), cellParamsOf("ignored"))).toBe("x,y");
  });

  it("gives the same text the same preset colour, one of the preset colours", () => {
    const first = renderCell(tagColumn(), cellParamsOf("alpha")).container;
    const again = renderCell(tagColumn(), cellParamsOf("alpha")).container;
    const classOf = (container: HTMLElement) => Array.from(tagsOf(container)[0].classList).find((c) => c.startsWith("ant-tag-")) ?? "";
    expect(classOf(first)).toBe(classOf(again));
    expect(["ant-tag-success", "ant-tag-processing", "ant-tag-error", "ant-tag-default", "ant-tag-warning"]).toContain(classOf(first));
  });

  it("a configured preset colour is used", () => {
    const mounted = tagColumn(tagOptions([{ label: "vip", colorType: "preset", presetColor: "error" }]));
    expect(tagsOf(renderCell(mounted, cellParamsOf("vip")).container)[0]).toHaveClass("ant-tag-error");
  });

  it("a configured custom colour is drawn through the style of the tag", () => {
    const mounted = tagColumn(tagOptions([{ label: "vip", colorType: "custom", color: "#ff0000", textColor: "#00ff00" }]));
    const tag = tagsOf(renderCell(mounted, cellParamsOf("vip")).container)[0];
    expect(tag.style.backgroundColor).toBe("rgb(255, 0, 0)");
    expect(tag.style.color).toBe("rgb(0, 255, 0)");
    expect(tag.style.border).toBe("1px solid #ff0000");
  });

  it("an option that sets no colour is a blue preset tag", () => {
    const mounted = tagColumn(tagOptions([{ label: "vip" }]));
    expect(tagsOf(renderCell(mounted, cellParamsOf("vip")).container)[0]).toHaveClass("ant-tag-blue");
  });

  it("a text that has no option gets its colour from the text, not from another option", () => {
    const mounted = tagColumn(tagOptions([{ label: "vip", colorType: "preset", presetColor: "error" }]));
    expect(tagsOf(renderCell(mounted, cellParamsOf("other")).container)[0]).not.toHaveClass("ant-tag-error");
  });

  it("the border, radius, margin and padding of an option reach the tag", () => {
    const mounted = tagColumn(tagOptions([{ label: "vip", colorType: "preset", presetColor: "success", border: "#123456", radius: "9px", margin: "3px", padding: "5px" }]));
    const tag = tagsOf(renderCell(mounted, cellParamsOf("vip")).container)[0];
    expect(tag.style.borderColor).toBe("#123456");
    expect(tag.style.border).toBe("1px solid #123456");
    expect(tag.style.borderRadius).toBe("9px");
    expect(tag.style.margin).toBe("3px");
    expect(tag.style.padding).toBe("5px");
  });

  it("the border of a custom colour option keeps the custom border", () => {
    const mounted = tagColumn(tagOptions([{ label: "vip", colorType: "custom", color: "#ff0000", border: "#0000ff" }]));
    const tag = tagsOf(renderCell(mounted, cellParamsOf("vip")).container)[0];
    expect(tag.style.border).toBe("1px solid #ff0000");
    expect(tag.style.borderColor).toBe("#0000ff");
  });

  it("the icon of an option is drawn in its tag", () => {
    const mounted = tagColumn(tagOptions([{ label: "vip", icon: "data:image/png;base64,iVBORw0KGgo=" }, { label: "plain" }]));
    const [vip, plain] = tagsOf(renderCell(mounted, cellParamsOf("vip,plain")).container);
    expect(vip.querySelector("img")).not.toBeNull();
    expect(plain.querySelector("img")).toBeNull();
  });
});

describe("tag column events", () => {
  it("a click on a tag runs the handler of its option and then the handler of the column", async () => {
    const user = setupUser();
    const mounted = tagColumn({ onEvent: handler("column"), ...tagOptions([{ label: "vip", onEvent: handler("option") }, { label: "plain" }]) });
    const { container } = renderCell(mounted, cellParamsOf("vip,plain"));
    await user.click(tagsOf(container)[0]);
    expect(copied()).toEqual(["option", "column"]);
    await user.click(tagsOf(container)[1]);
    expect(copied()).toEqual(["option", "column", "column"]);
  });

  it("a click on a tag of a column without handlers does nothing", async () => {
    const user = setupUser();
    const { container } = renderCell(tagColumn(), cellParamsOf("x"));
    await user.click(tagsOf(container)[0]);
    expect(copied()).toEqual([]);
  });
});

describe("tag column with values that are not text", () => {
  // COV-DEF-286: a tag cell whose value is a number gets no tag, a list of numbers throws (plans/coverage-defects.md)
  let bareNumber: ReturnType<typeof tagColumn>;
  let numberList: ReturnType<typeof tagColumn>;
  beforeEach(() => {
    bareNumber = tagColumn({ text: "{{7}}" });
    numberList = tagColumn({ text: "{{[1, 2]}}" });
  });

  it("the cell of a number draws nothing (precondition: the column does not throw)", () => {
    expect(() => renderCell(bareNumber, cellParamsOf("ignored"))).not.toThrow();
  });

  it("a text and a list of texts are drawn as tags, so the value reaches the tag code in the same way (precondition)", () => {
    expect(texts(renderCell(tagColumn({ text: "{{'7'}}" }), cellParamsOf("ignored")).container)).toEqual(["7"]);
    expect(texts(renderCell(tagColumn({ text: "{{['1', '2']}}" }), cellParamsOf("ignored")).container)).toEqual(["1", "2"]);
    // the list of numbers is evaluated, and the display value joins it
    expect(displayValueOf(numberList, cellParamsOf("ignored"))).toBe("1,2");
  });

  it.failing("COV-DEF-286 a cell holding a bare number is drawn as one tag", () => {
    expect(texts(renderCell(bareNumber, cellParamsOf("ignored")).container)).toEqual(["7"]);
  });

  it.failing("COV-DEF-286 a cell holding a list of numbers is drawn as one tag each", () => {
    expect(texts(renderCell(numberList, cellParamsOf("ignored")).container)).toEqual(["1", "2"]);
  });
});

describe("tag column property view", () => {
  it("lists the value, the tag options and the event handlers", async () => {
    await renderPropertyView(ColumnTagsComp, { text: "a" });
    expect(screen.getAllByText(trans("table.columnValue")).length).toBeGreaterThan(0);
    expect(screen.getAllByText("Tag Options").length).toBeGreaterThan(0);
  });
});
