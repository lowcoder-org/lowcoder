import copy from "copy-to-clipboard";
import { fireEvent, screen } from "@testing-library/react";
import { trans } from "i18n";
import { cellParamsOf } from "test/tableComp/columnCell.test.helpers";
import { renderPropertyView } from "test/compHarness.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { ColumnTagsComp } from "./columnTagsComp";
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

const PRESET_STATUS_CLASSES = ["success", "processing", "error", "default", "warning"].map((c) => `ant-tag-${c}`);
const manualTagOptions = (options: Array<Record<string, unknown>>) => ({
  optionType: "manual",
  manual: { manual: options },
});
const copiesOnClick = (marker: string) => [
  { name: "click", handler: { compType: "copyToClipboard", comp: { value: marker } } },
];
const copiedMarkers = () => (copy as unknown as jest.Mock).mock.calls.map((args) => args[0] as string);
/** A tags column. Without `tagColors` the column would carry the two sample options of its default. */
const tagsColumn = (comp: Record<string, unknown> = {}) =>
  editableColumn("tag", { text: "{{currentCell}}", tagColors: manualTagOptions([]), ...comp });
const tagsIn = (container: HTMLElement) => Array.from(container.querySelectorAll<HTMLElement>(".ant-tag"));
const tagTexts = (container: HTMLElement) => tagsIn(container).map((tag) => tag.textContent);
const searchInput = () => screen.getByRole("combobox") as HTMLInputElement;
const optionElement = (text: string) =>
  Array.from(document.body.querySelectorAll<HTMLElement>(".ant-select-item-option")).find((o) => o.textContent === text)!;
const optionTexts = () => Array.from(document.body.querySelectorAll(".ant-select-item-option")).map((o) => o.textContent);

describe("tags column view", () => {
  it("draws one tag per entry of an array", () => {
    const { container } = renderLiveCell(tagsColumn(), cellParamsOf(["red", "green"]));
    expect(tagTexts(container)).toEqual(["red", "green"]);
  });

  it("draws one tag for a single text, and splits a comma separated text into tags", () => {
    expect(tagTexts(renderLiveCell(tagsColumn(), cellParamsOf("solo")).container)).toEqual(["solo"]);
    expect(tagTexts(renderLiveCell(tagsColumn(), cellParamsOf("a,b,c")).container)).toEqual(["a", "b", "c"]);
  });

  it("draws a JSON array written as text as separate tags", () => {
    const { container } = renderLiveCell(tagsColumn(), cellParamsOf('["x","y"]'));
    expect(tagTexts(container)).toEqual(["x", "y"]);
  });

  it("draws no tag for an empty text or an empty array", () => {
    expect(tagsIn(renderLiveCell(tagsColumn(), cellParamsOf("")).container)).toHaveLength(0);
    expect(tagsIn(renderLiveCell(tagsColumn(), cellParamsOf([])).container)).toHaveLength(0);
  });

  it("writes the numbers and booleans of an array as text", () => {
    const { container } = renderLiveCell(tagsColumn(), cellParamsOf([1, true, 0]));
    expect(tagTexts(container)).toEqual(["1", "true", "0"]);
  });

  it("puts an array in displayData joined by commas, and a text as it is", () => {
    const mounted = tagsColumn();
    expect(liveDisplayValue(mounted, cellParamsOf(["a", "b"]))).toBe("a,b");
    expect(liveDisplayValue(mounted, cellParamsOf("a,b"))).toBe("a,b");
    expect(liveDisplayValue(mounted, cellParamsOf("solo"))).toBe("solo");
  });
});

describe("tags column colours", () => {
  it("gives a tag without an option one of the preset colours, always the same one for the same text", () => {
    const first = renderLiveCell(tagsColumn(), cellParamsOf(["alpha", "beta", "gamma", "delta"]));
    const classes = tagsIn(first.container).map((tag) => PRESET_STATUS_CLASSES.filter((c) => tag.classList.contains(c)));
    console.log("[columnTagsComp] default colours", JSON.stringify(classes));
    classes.forEach((found) => expect(found).toHaveLength(1));
    const again = renderLiveCell(tagsColumn(), cellParamsOf(["alpha", "beta", "gamma", "delta"]));
    const againClasses = tagsIn(again.container).map((tag) => PRESET_STATUS_CLASSES.filter((c) => tag.classList.contains(c)));
    expect(againClasses).toEqual(classes);
  });

  it("uses the preset colour of the option of the tag", () => {
    const tagColors = manualTagOptions([{ label: "vip", colorType: "preset", presetColor: "gold" }]);
    const { container } = renderLiveCell(tagsColumn({ tagColors }), cellParamsOf(["vip"]));
    expect(tagsIn(container)[0]).toHaveClass("ant-tag-gold");
  });

  it("styles a custom colour option with its colours, border, radius, margin and padding", () => {
    const tagColors = manualTagOptions([
      {
        label: "vip",
        colorType: "custom",
        color: "#ff0000",
        textColor: "#00ff00",
        border: "#0000ff",
        radius: "7px",
        margin: "3px",
        padding: "5px",
      },
    ]);
    const { container } = renderLiveCell(tagsColumn({ tagColors }), cellParamsOf(["vip"]));
    const tag = tagsIn(container)[0];
    console.log("[columnTagsComp] custom tag style", tag.getAttribute("style"));
    expect(tag).toHaveStyle({
      backgroundColor: "#ff0000",
      color: "#00ff00",
      borderColor: "#0000ff",
      borderRadius: "7px",
      margin: "3px",
      padding: "5px",
    });
    // a custom colour is drawn by style, not by a preset class
    expect(PRESET_STATUS_CLASSES.some((c) => tag.classList.contains(c))).toBe(false);
  });

  it("gives a preset option with a border the border as a solid line", () => {
    const tagColors = manualTagOptions([{ label: "vip", colorType: "preset", presetColor: "blue", border: "#123456" }]);
    const { container } = renderLiveCell(tagsColumn({ tagColors }), cellParamsOf(["vip"]));
    expect(tagsIn(container)[0]).toHaveStyle({ border: "1px solid #123456" });
  });

  it("draws the icon of the option inside the tag", () => {
    const tagColors = manualTagOptions([{ label: "vip", icon: ICON_IMAGE_URI }]);
    const { container } = renderLiveCell(tagsColumn({ tagColors }), cellParamsOf(["vip", "plain"]));
    const [vip, plain] = tagsIn(container);
    expect(vip.querySelectorAll("img")).toHaveLength(1);
    expect(plain.querySelectorAll("img")).toHaveLength(0);
  });
});

describe("tags column events", () => {
  const options = manualTagOptions([{ label: "vip", onEvent: copiesOnClick("option") }]);

  it("a click on a tag runs the handler of its option, then the column's handler", async () => {
    const user = setupUser();
    const { container } = renderLiveCell(
      tagsColumn({ tagColors: options, onEvent: copiesOnClick("column") }),
      cellParamsOf(["vip", "plain"])
    );
    await user.click(tagsIn(container)[0]);
    expect(copiedMarkers()).toEqual(["option", "column"]);
  });

  it("a click on a tag without an option runs only the column's handler, once", async () => {
    const user = setupUser();
    const { container } = renderLiveCell(
      tagsColumn({ tagColors: options, onEvent: copiesOnClick("column") }),
      cellParamsOf(["vip", "plain"])
    );
    await user.click(tagsIn(container)[1]);
    expect(copiedMarkers()).toEqual(["column"]);
  });

  it("a click beside the tags runs the column's handler", async () => {
    const user = setupUser();
    const { container } = renderLiveCell(
      tagsColumn({ tagColors: options, onEvent: copiesOnClick("column") }),
      cellParamsOf(["vip"])
    );
    const wrapper = tagsIn(container)[0].parentElement as HTMLElement;
    await user.click(wrapper);
    expect(copiedMarkers()).toEqual(["column"]);
  });

  it("a click on a tag runs only the option's handler when the column has none", async () => {
    const user = setupUser();
    const { container } = renderLiveCell(tagsColumn({ tagColors: options }), cellParamsOf(["vip"]));
    await user.click(tagsIn(container)[0]);
    expect(copiedMarkers()).toEqual(["option"]);
  });
});

describe("tags column editing", () => {
  const CANDIDATES = ["red", "green", "blue,navy"];
  const editCell = async (value: unknown, comp: Record<string, unknown> = {}, cellProps: Record<string, unknown> = {}) => {
    const user = setupUser();
    const mounted = tagsColumn(comp);
    const rendered = renderLiveCell(mounted, cellParamsOf(value as any), {
      cellProps: { editable: true, candidateTags: CANDIDATES, ...cellProps },
    });
    await enterEdit(user, rendered);
    return { user, mounted, rendered };
  };
  const openList = (user: ReturnType<typeof setupUser>, rendered: ReturnType<typeof renderLiveCell>) =>
    user.click(rendered.container.querySelector(".ant-select-selector") as HTMLElement);

  it("opens a select showing the current tags", async () => {
    const { rendered } = await editCell(["red"]);
    expect(rendered.container.querySelector(".ant-select-selection-item")?.textContent).toBe("red");
  });

  it("lists the candidate tags of the column, a comma separated candidate after its parts, drawn as its tags", async () => {
    const { user, rendered } = await editCell("red");
    await openList(user, rendered);
    console.log("[columnTagsComp] options", JSON.stringify(optionTexts()));
    // the whole candidate "blue,navy" is the last option; its two tags have no separator in the text
    expect(optionTexts()).toEqual(["red", "green", "blue", "navy", "bluenavy"]);
  });

  it("choosing a candidate saves it on blur and raises columnEdited once", async () => {
    const onTableEvent = jest.fn();
    const { user, mounted, rendered } = await editCell("red", {}, { onTableEvent });
    await openList(user, rendered);
    fireEvent.click(optionElement("green"));
    expect(changeOf(mounted)).toBeNull();
    await user.click(document.body);

    console.log("[columnTagsComp] saved", JSON.stringify(changeOf(mounted)), "events", onTableEvent.mock.calls);
    expect(changeOf(mounted)).toBe("green");
    expect(onTableEvent.mock.calls).toEqual([[COLUMN_EDITED_EVENT]]);
    rendered.rerenderCell();
    expect(tagTexts(rendered.container)).toEqual(["green"]);
  });

  it("choosing a comma separated candidate saves its text, which the cell draws as two tags", async () => {
    const { user, mounted, rendered } = await editCell("red");
    await openList(user, rendered);
    fireEvent.click(optionElement("bluenavy"));
    await user.click(document.body);
    expect(changeOf(mounted)).toBe("blue,navy");
    rendered.rerenderCell();
    expect(tagTexts(rendered.container)).toEqual(["blue", "navy"]);
  });

  it("an array in the cell is edited as its comma separated text", async () => {
    const { rendered } = await editCell(["red", "green"]);
    expect(rendered.container.querySelector(".ant-select-selection-item")?.textContent).toBe("red,green");
  });

  it("typing a new text saves it as the tag", async () => {
    const onTableEvent = jest.fn();
    const { user, mounted, rendered } = await editCell("red", {}, { onTableEvent });
    await user.type(searchInput(), "brand-new");
    await user.click(document.body);
    expect(changeOf(mounted)).toBe("brand-new");
    expect(onTableEvent.mock.calls).toEqual([[COLUMN_EDITED_EVENT]]);
    rendered.rerenderCell();
    expect(tagTexts(rendered.container)).toEqual(["brand-new"]);
  });

  it("typing part of a candidate keeps the candidates as the options", async () => {
    const { user } = await editCell("red");
    await user.type(searchInput(), "gre");
    expect(optionTexts()).toEqual(expect.arrayContaining(["green"]));
    expect(optionTexts()).not.toContain("gre");
  });

  it("leaving the select untouched is no change and raises no event", async () => {
    const onTableEvent = jest.fn();
    const { user, mounted } = await editCell("red", {}, { onTableEvent });
    await user.click(document.body);
    expect(changeOf(mounted)).toBeNull();
    expect(onTableEvent).not.toHaveBeenCalled();
  });

  it("starts with no options when the column has no candidate tags", async () => {
    const { user, rendered } = await editCell("red", {}, { candidateTags: undefined });
    await openList(user, rendered);
    expect(optionTexts()).toEqual([]);
  });

  it("a candidate of several tags draws each with the style of its option, and a click on one runs its handler", async () => {
    const tagColors = manualTagOptions([
      { label: "navy", colorType: "preset", presetColor: "gold", margin: "9px", onEvent: copiesOnClick("navy") },
    ]);
    const { user, rendered } = await editCell("red", { tagColors });
    await openList(user, rendered);
    const [blue, navy] = Array.from(optionElement("bluenavy").querySelectorAll<HTMLElement>(".ant-tag"));
    expect([blue.textContent, navy.textContent]).toEqual(["blue", "navy"]);
    expect(navy).toHaveClass("ant-tag-gold");
    // a margin of the option replaces the default spacing between the tags
    expect(navy).toHaveStyle({ margin: "9px" });
    expect(blue).toHaveStyle({ marginRight: "8px" });
    fireEvent.click(navy);
    expect(copiedMarkers()).toEqual(["navy"]);
  });

  it("colours and runs the option handler of a tag drawn in the dropdown when it is clicked", async () => {
    const tagColors = manualTagOptions([{ label: "green", colorType: "preset", presetColor: "gold", onEvent: copiesOnClick("option") }]);
    const { user, rendered } = await editCell("red", { tagColors });
    await openList(user, rendered);
    const tag = optionElement("green").querySelector(".ant-tag") as HTMLElement;
    expect(tag).toHaveClass("ant-tag-gold");
    fireEvent.click(tag);
    expect(copiedMarkers()).toEqual(["option"]);
  });
});

describe("tags column edit dropdown choices", () => {
  let user: ReturnType<typeof setupUser>;
  let mounted: ReturnType<typeof tagsColumn>;
  let rendered: ReturnType<typeof renderLiveCell>;
  beforeEach(async () => {
    user = setupUser();
    mounted = tagsColumn();
    rendered = renderLiveCell(mounted, cellParamsOf("red"), {
      cellProps: { editable: true, candidateTags: ["red", "green"] },
    });
    await enterEdit(user, rendered);
    await user.click(rendered.container.querySelector(".ant-select-selector") as HTMLElement);
  });

  it("precondition: clicking the option of a tag selects it", async () => {
    fireEvent.click(optionElement("green"));
    await user.click(document.body);
    expect(changeOf(mounted)).toBe("green");
  });

  // COV-DEF-089: a click on the tag drawn in an option does not select the option, the tag stops the click (plans/coverage-defects.md)
  it.failing("COV-DEF-089 clicking the tag of an option selects it", async () => {
    fireEvent.click(optionElement("green").querySelector(".ant-tag") as HTMLElement);
    await user.click(document.body);
    console.log("[columnTagsComp] saved after a click on the tag:", JSON.stringify(changeOf(mounted)));
    expect(changeOf(mounted)).toBe("green");
  });
});

describe("tags column of a number or a boolean", () => {
  it("precondition: a number inside an array is drawn as a tag", () => {
    expect(tagTexts(renderLiveCell(tagsColumn(), cellParamsOf([5])).container)).toEqual(["5"]);
  });

  // COV-DEF-088: the tags column accepts a bare number or boolean as its text but draws no tag for it (plans/coverage-defects.md)
  it.failing("COV-DEF-088 a cell holding a bare number is drawn as one tag", () => {
    const { container } = renderLiveCell(tagsColumn(), cellParamsOf(5));
    console.log("[columnTagsComp] tags drawn for the number 5:", JSON.stringify(tagTexts(container)));
    expect(tagTexts(container)).toEqual(["5"]);
  });
});

describe("tags column property view", () => {
  it("offers the value, the tag options and the event handlers", async () => {
    const user = setupUser();
    const { mounted } = await renderPropertyView(ColumnTagsComp, { text: "a,b" });
    expect(screen.getAllByText(trans("table.columnValue")).length).toBeGreaterThan(0);
    expect(screen.getAllByText("Tag Options").length).toBeGreaterThan(0);
    const adds = screen.getAllByRole("button", { name: /add/i });
    await user.click(adds[adds.length - 1]);
    expect((mounted.comp().toJsonValue() as any).onEvent).toHaveLength(1);
  });
});
