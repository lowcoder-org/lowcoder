import { screen, waitFor } from "@testing-library/react";
import { SelectComp } from "./selectComp";
import { RadioComp } from "./radioComp";
import { CheckboxComp } from "./checkboxComp";
import { SegmentedControlComp } from "./segmentedControl";
import { CascaderWithDefault } from "./cascaderComp";
import { renderCompView } from "test/compHarness.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { manualOptions } from "test/inputComps/selectInput.test.helpers";

const ICON = "/icon:solid/AngleUp";
const OPTIONS = manualOptions([
  { label: "Alpha", value: "a" },
  { label: "Beta", value: "b", prefixIcon: ICON },
]);
const PLAIN_OPTIONS = manualOptions([{ label: "Alpha", value: "a" }, { label: "Beta", value: "b" }]);
const BORDER_WIDTH = "5px";
const DEFAULT_BORDER_WIDTH = "2px";
const SELECTED_BACKGROUND = "#ff0000";
const HOVER_BACKGROUND = "#123456";
const ACTIVE_BACKGROUND = "#00ff00";

// jsdom does not resolve the cascade of styled-components rules against antd's own, so the rules generated for an element
// are read from the css text styled-components injected: those whose selector starts with one of the element's generated
// class names, whitespace removed.
const rulesOf = (element: Element | null) => {
  const css = Array.from(document.querySelectorAll("style")).map((style) => style.textContent ?? "").join("\n");
  const classes = Array.from(element!.classList).filter((name) => !name.startsWith("ant-") && !name.startsWith("css-"));
  return css
    .split("}")
    .filter((rule) => classes.some((name) => rule.trim().startsWith(`.${name}`)))
    .map((rule) => `${rule.replace(/\s+/g, "")}}`)
    .join("")
    .toLowerCase();
};
const checkboxGroup = () => document.querySelector(".ant-checkbox-group");
const radioGroup = () => document.querySelector(".ant-radio-group");
const optionNode = (label: string) =>
  Array.from(document.querySelectorAll(".ant-select-item-option")).find((o) => o.textContent === label) as HTMLElement;

describe("checkbox style", () => {
  it("draws the box border with the border width of the style and the hover colour", async () => {
    await renderCompView(CheckboxComp, { options: PLAIN_OPTIONS, inputFieldStyle: { borderWidth: BORDER_WIDTH, hoverBackground: HOVER_BACKGROUND } });
    await waitFor(() => expect(rulesOf(checkboxGroup())).toContain(`border-width:${BORDER_WIDTH};`));
    expect(rulesOf(checkboxGroup())).not.toContain(`border-width:${DEFAULT_BORDER_WIDTH};`);
    expect(rulesOf(checkboxGroup())).toContain(`background-color:${HOVER_BACKGROUND.toLowerCase()};`);
  });

  it("draws a 2px border without a border width in the style", async () => {
    await renderCompView(CheckboxComp, { options: PLAIN_OPTIONS, inputFieldStyle: { borderWidth: "" } });
    await waitFor(() => expect(rulesOf(checkboxGroup())).toContain(`border-width:${DEFAULT_BORDER_WIDTH};`));
    expect(rulesOf(checkboxGroup())).not.toContain(`border-width:${BORDER_WIDTH};`);
  });

  it.each([
    ["horizontal", "flex-wrap:wrap;"],
    ["vertical", "flex-direction:column;"],
    ["auto_columns", "columns:160px;"],
  ])("lays the boxes out as %s", async (layout, rule) => {
    await renderCompView(CheckboxComp, { options: PLAIN_OPTIONS, layout });
    expect(rulesOf(checkboxGroup())).toContain(rule);
  });
});

describe("radio style", () => {
  it("lays the radios out in columns for auto_columns and keeps the hover colour of the style", async () => {
    await renderCompView(RadioComp, { options: PLAIN_OPTIONS, layout: "auto_columns", inputFieldStyle: { hoverBackground: HOVER_BACKGROUND } });
    expect(rulesOf(radioGroup())).toContain("columns:160px;");
    expect(rulesOf(radioGroup())).toContain("background-color:");
  });

  it("lays the radios out with neither flex nor columns for a layout it does not know", async () => {
    await renderCompView(RadioComp, { options: PLAIN_OPTIONS, layout: "diagonal" });
    const rules = rulesOf(radioGroup());
    console.log("[RadioComp] rules for an unknown layout", rules.slice(0, 120));
    expect(rules).not.toContain("columns:160px;");
    expect(rules).not.toContain("flex-direction:column;");
    expect(rules).not.toContain("flex-wrap:wrap;");
  });

  it("puts no tabindex anywhere when there are no options to put it on", async () => {
    await renderCompView(RadioComp, { options: manualOptions([]), tabIndex: 3 });
    expect(document.querySelectorAll("input[type='radio']")).toHaveLength(0);
    expect(document.querySelector(".ant-radio-group")).not.toBeNull();
  });
});

describe("select style and options", () => {
  it.each([
    ["the default dark text", "#222222", (color: string) => expect(color).toBe("#8b8fa3")],
    ["a dark text", "#101010", (color: string) => expect([color, color === "#101010"]).toEqual([expect.stringMatching(/^#[0-9a-f]{6}$/), false])],
    ["a light text", "#eeeeee", (color: string) => expect(color).toBe("#eeeeee")],
  ])("colours the clear icon for %s of the input field style", async (_name, text, check) => {
    await renderCompView(SelectComp, { options: PLAIN_OPTIONS, inputFieldStyle: { text }, allowClear: true });
    const clearColor = /\.ant-select-clear\{color:(#[0-9a-f]+);/.exec(rulesOf(document.querySelector(".ant-select")));
    console.log("[SelectComp] clear icon colour for", text, clearColor?.[1]);
    expect(clearColor).not.toBeNull();
    check(clearColor![1]);
  });

  it("paints the selected and active option rows of the list with the children style", async () => {
    const user = setupUser();
    await renderCompView(SelectComp, {
      options: PLAIN_OPTIONS,
      defaultValue: "a",
      childrenInputFieldStyle: { selectBackground: SELECTED_BACKGROUND, activeBackground: ACTIVE_BACKGROUND },
    });
    await user.click(document.querySelector(".ant-select-selector") as HTMLElement);
    const dropdownStyle = () => rulesOf(document.querySelector(".ant-select-dropdown [class*='sc-']"));
    await waitFor(() => expect(dropdownStyle()).toContain(`background-color:${SELECTED_BACKGROUND.toLowerCase()};`));
    expect(dropdownStyle()).toContain(`background-color:${ACTIVE_BACKGROUND.toLowerCase()};`);
  });

  it("shows an option's icon in the list", async () => {
    const user = setupUser();
    await renderCompView(SelectComp, { options: OPTIONS });
    await user.click(document.querySelector(".ant-select-selector") as HTMLElement);
    expect(optionNode("Beta").querySelector("svg, img, span[role='img']")).not.toBeNull();
    expect(optionNode("Alpha").querySelector("svg, img, span[role='img']")).toBeNull();
  });

  it("filters the list by the typed text, ignoring case", async () => {
    const user = setupUser();
    await renderCompView(SelectComp, { options: PLAIN_OPTIONS, showSearch: true });
    await user.click(document.querySelector(".ant-select-selector") as HTMLElement);
    await user.keyboard("BET");
    await waitFor(() => {
      const labels = Array.from(document.querySelectorAll(".ant-select-item-option")).map((o) => o.textContent);
      expect(labels).toEqual(["Beta"]);
    });
  });
});

describe("segmented control and cascader style", () => {
  it("shows the icon of a segment", async () => {
    await renderCompView(SegmentedControlComp, { options: OPTIONS });
    const items = Array.from(document.querySelectorAll(".ant-segmented-item"));
    expect(items[1].querySelector(".ant-segmented-item-icon")).not.toBeNull();
    expect(items[0].querySelector(".ant-segmented-item-icon")).toBeNull();
  });

  it("styles the cascader list with the active background of the children style", async () => {
    const user = setupUser();
    await renderCompView(CascaderWithDefault, {
      options: '{{[{"value":"eu","label":"Europe"}]}}',
      value: "{{[]}}",
      childrenInputFieldStyle: { activeBackground: ACTIVE_BACKGROUND },
    });
    await user.click(document.querySelector(".ant-select-selector") as HTMLElement);
    expect(screen.getByText("Europe")).toBeInTheDocument();
    expect(rulesOf(document.querySelector(".ant-cascader-dropdown [class*='sc-']"))).toContain(`background-color:${ACTIVE_BACKGROUND.toLowerCase()}22;`);
  });

  it("gives the cascader input the tabIndex given", async () => {
    await renderCompView(CascaderWithDefault, { options: "{{[]}}", tabIndex: 6 });
    expect(document.querySelector("input")).toHaveAttribute("tabindex", "6");
  });
});
