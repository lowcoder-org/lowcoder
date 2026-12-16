import { screen, waitFor } from "@testing-library/react";
import { sectionNames } from "lowcoder-design";
import { trans } from "i18n";
import { SelectComp } from "./selectComp";
import { MultiSelectComp } from "./multiSelectComp";
import { RadioComp } from "./radioComp";
import { CheckboxComp } from "./checkboxComp";
import { SegmentedControlComp } from "./segmentedControl";
import { CascaderWithDefault } from "./cascaderComp";
import { StepComp } from "./stepControl";
import { renderPropertyView } from "test/compHarness.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { JSONObject } from "util/jsonTypes";
import { manualOptions } from "test/inputComps/selectInput.test.helpers";

const OPTIONS = manualOptions([{ label: "Alpha", value: "a" }, { label: "Beta", value: "b" }]);
const sectionPresent = (name: string) => screen.queryAllByText(name).length > 0;
const textPresent = (text: string) => screen.queryAllByText(text).length > 0;

type Case = {
  name: string;
  Comp: any;
  value: JSONObject;
  /** sections shown in the logic mode only / in the layout mode only */
  logic: string[];
  layout: string[];
  /** a field label that only the logic mode shows, and one that only the layout mode shows */
  logicText: string;
  layoutText: string;
};

const CASES: Case[] = [
  {
    name: "select",
    Comp: SelectComp,
    value: { options: OPTIONS },
    logic: [sectionNames.validation, sectionNames.interaction, sectionNames.advanced],
    layout: [sectionNames.style, sectionNames.labelStyle, sectionNames.inputFieldStyle, sectionNames.childrenInputFieldStyle],
    logicText: trans("prop.tabIndex"),
    layoutText: sectionNames.style,
  },
  {
    name: "multi select",
    Comp: MultiSelectComp,
    value: { options: OPTIONS },
    logic: [sectionNames.validation, sectionNames.interaction, sectionNames.advanced],
    layout: [sectionNames.style, sectionNames.labelStyle, sectionNames.inputFieldStyle, sectionNames.childrenInputFieldStyle],
    logicText: trans("prop.tabIndex"),
    layoutText: sectionNames.style,
  },
  {
    name: "radio",
    Comp: RadioComp,
    value: { options: OPTIONS },
    logic: [sectionNames.validation, sectionNames.interaction],
    layout: [sectionNames.layout, sectionNames.style, sectionNames.labelStyle, sectionNames.inputFieldStyle, sectionNames.animationStyle],
    logicText: trans("prop.tabIndex"),
    layoutText: trans("radio.options"),
  },
  {
    name: "checkbox",
    Comp: CheckboxComp,
    value: { options: OPTIONS },
    logic: [sectionNames.validation, sectionNames.interaction],
    layout: [sectionNames.layout, sectionNames.style, sectionNames.labelStyle, sectionNames.inputFieldStyle, sectionNames.animationStyle],
    logicText: trans("prop.tabIndex"),
    layoutText: trans("radio.options"),
  },
  {
    name: "segmented control",
    Comp: SegmentedControlComp,
    value: { options: OPTIONS },
    logic: [sectionNames.validation, sectionNames.interaction],
    layout: [sectionNames.style, sectionNames.labelStyle, sectionNames.animationStyle],
    logicText: trans("prop.showEmptyValidation"),
    layoutText: sectionNames.style,
  },
  {
    name: "cascader",
    Comp: CascaderWithDefault,
    value: {},
    logic: [sectionNames.interaction, sectionNames.advanced],
    layout: [sectionNames.style, sectionNames.labelStyle, sectionNames.inputFieldStyle, sectionNames.childrenInputFieldStyle, sectionNames.animationStyle],
    logicText: trans("prop.tabIndex"),
    layoutText: sectionNames.style,
  },
  {
    name: "steps",
    Comp: StepComp,
    value: { options: OPTIONS },
    logic: [sectionNames.interaction],
    layout: [sectionNames.layout, sectionNames.style, sectionNames.animationStyle],
    logicText: trans("step.selectable"),
    layoutText: trans("step.size"),
  },
];

describe.each(CASES)("$name property view", ({ Comp, value, logic, layout, logicText, layoutText }) => {
  it("shows the basic section and the sections of both modes in the both mode", async () => {
    await renderPropertyView(Comp, value, { editorModeStatus: "both" });
    expect(sectionPresent(sectionNames.basic)).toBe(true);
    [...logic, ...layout].forEach((name) => expect(sectionPresent(name)).toBe(true));
    expect(textPresent(logicText)).toBe(true);
    expect(textPresent(layoutText)).toBe(true);
  });

  it("shows only the logic sections in the logic mode", async () => {
    await renderPropertyView(Comp, value, { editorModeStatus: "logic" });
    expect(sectionPresent(sectionNames.basic)).toBe(true);
    logic.forEach((name) => expect(sectionPresent(name)).toBe(true));
    expect(textPresent(logicText)).toBe(true);
    // the style sections belong to the layout mode
    expect(sectionPresent(sectionNames.style)).toBe(false);
    expect(sectionPresent(sectionNames.animationStyle)).toBe(false);
  });

  it("shows only the layout sections in the layout mode", async () => {
    await renderPropertyView(Comp, value, { editorModeStatus: "layout" });
    expect(sectionPresent(sectionNames.basic)).toBe(true);
    layout.forEach((name) => expect(sectionPresent(name)).toBe(true));
    expect(sectionPresent(sectionNames.interaction)).toBe(false);
    expect(sectionPresent(sectionNames.validation)).toBe(false);
    expect(textPresent(trans("prop.tabIndex"))).toBe(false);
  });
});

describe("select family validation section", () => {
  it.each([
    ["select", SelectComp, true],
    ["multi select", MultiSelectComp, true],
    ["radio", RadioComp, false],
    ["checkbox", CheckboxComp, false],
    ["segmented control", SegmentedControlComp, false],
  ])("%s offers Allow Custom Tags: %s", async (_name, Comp, offered) => {
    await renderPropertyView(Comp as any, { options: OPTIONS }, { editorModeStatus: "logic" });
    expect(textPresent(trans("prop.customTags"))).toBe(offered);
    expect(textPresent(trans("prop.showEmptyValidation"))).toBe(true);
  });
});

describe("step property view conditions", () => {
  const percentShown = () => textPresent(trans("step.percent"));

  it("offers the percent for the default type in process without dots or icons", async () => {
    await renderPropertyView(StepComp, { options: OPTIONS, stepStatus: "process" }, { editorModeStatus: "logic" });
    expect(percentShown()).toBe(true);
  });

  // COV-DEF-042: the step comp's status, start number and percent defaults are given as method names, so they are empty (plans/coverage-defects.md)
  describe("a new comp", () => {
    beforeEach(async () => {
      await renderPropertyView(StepComp, { options: OPTIONS }, { editorModeStatus: "logic" });
    });

    it("shows the panel", () => {
      expect(textPresent(trans("step.status"))).toBe(true);
    });

    it.failing("COV-DEF-042 offers the percent for a new comp, whose status is process", () => {
      expect(percentShown()).toBe(true);
    });
  });

  it.each([
    ["dots", { showDots: true }],
    ["icons", { showIcons: true }],
    ["the navigation type", { displayType: "navigation" }],
    ["a finished status", { stepStatus: "finish" }],
  ])("hides the percent for %s", async (_name, extra) => {
    await renderPropertyView(StepComp, { options: OPTIONS, ...extra }, { editorModeStatus: "logic" });
    expect(percentShown()).toBe(false);
  });

  it("offers label placement and minimum width only for the horizontal direction", async () => {
    const horizontal = await renderPropertyView(StepComp, { options: OPTIONS }, { editorModeStatus: "layout" });
    expect(textPresent(trans("step.labelPlacement"))).toBe(true);
    expect(textPresent(trans("prop.minHorizontalWidth"))).toBe(true);
    horizontal.view.unmount();
    document.body.innerHTML = "";
    await renderPropertyView(StepComp, { options: OPTIONS, direction: "vertical" }, { editorModeStatus: "layout" });
    expect(textPresent(trans("step.labelPlacement"))).toBe(false);
    expect(textPresent(trans("prop.minHorizontalWidth"))).toBe(false);
  });

  it("offers the scrollbar switch only when the height is fixed", async () => {
    await renderPropertyView(StepComp, { options: OPTIONS, autoHeight: "fixed" }, { editorModeStatus: "layout" });
    expect(textPresent(trans("prop.scrollbar"))).toBe(true);
  });

  it("hides the scrollbar switch for automatic height", async () => {
    await renderPropertyView(StepComp, { options: OPTIONS, autoHeight: "auto" }, { editorModeStatus: "layout" });
    expect(textPresent(trans("prop.scrollbar"))).toBe(false);
  });

  it("offers dots only without icons and icons only without dots", async () => {
    await renderPropertyView(StepComp, { options: OPTIONS, showIcons: true }, { editorModeStatus: "layout" });
    expect(textPresent(trans("step.showDots"))).toBe(false);
    expect(textPresent(trans("step.showIcons"))).toBe(true);
  });

  it("hides dots and icons for the inline type", async () => {
    await renderPropertyView(StepComp, { options: OPTIONS, displayType: "inline" }, { editorModeStatus: "layout" });
    expect(textPresent(trans("step.showDots"))).toBe(false);
    expect(textPresent(trans("step.showIcons"))).toBe(false);
  });
});

describe("select property view editing", () => {
  it("switches the options to a data mapping and back through the panel", async () => {
    const user = setupUser();
    const { mounted } = await renderPropertyView(SelectComp, { options: OPTIONS }, { editorModeStatus: "logic" });
    const optionType = () => (mounted.comp() as any).children.options.children.optionType.getView();
    expect(optionType()).toBe("manual");
    await user.click(screen.getByText(trans("prop.map")));
    await waitFor(() => expect(optionType()).toBe("map"));
  });
});
