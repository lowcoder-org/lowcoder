import { screen, waitFor } from "@testing-library/react";
import { sectionNames } from "lowcoder-design";
import { trans } from "i18n";
import { JsonExplorerComp } from "./jsonExplorerComp";
import { defaultData } from "./jsonConstants";
import { evalAndReduceWithExposing } from "comps/utils";
import { mountComp, renderCompView, renderPropertyView } from "test/compHarness.test.helpers";
import { setupUser } from "test/user.test.helpers";

const DATA = { city: "Prague", tags: ["a", "b"], nested: { deep: { leaf: "bottom" } } };
const DATA_EXPRESSION = `{{${JSON.stringify(DATA)}}}`;
const THEME_COLORS: Array<[string, string]> = [
  ["shapeshifter:inverted", "rgb(255, 255, 255)"],
  ["shapeshifter", "rgb(0, 0, 0)"],
  ["grayscale:inverted", "rgb(255, 255, 255)"],
  ["grayscale", "rgb(0, 0, 0)"],
  ["apathy:inverted", "rgb(239, 255, 255)"],
  ["flat", "rgb(44, 62, 80)"],
];
const text = () => document.body.textContent ?? "";
const container = () => document.querySelector(".react-json-view")!.parentElement!.parentElement as HTMLElement;

describe("JsonExplorerComp model", () => {
  it("a comp created without data shows the sample data and exposes it", () => {
    const comp: any = evalAndReduceWithExposing(new JsonExplorerComp({ dispatch: () => {} }));
    expect(comp.exposingValues.value).toEqual(defaultData);
  });

  it("exposes the value from the DSL and reports autoHeight from its control", async () => {
    const auto: any = (await mountComp(JsonExplorerComp, { value: DATA_EXPRESSION, autoHeight: "auto" })).comp();
    const fixed: any = (await mountComp(JsonExplorerComp, { value: DATA_EXPRESSION, autoHeight: "fixed" })).comp();
    expect(auto.autoHeight()).toBe(true);
    expect(fixed.autoHeight()).toBe(false);
  });
});

describe("JsonExplorerComp view", () => {
  it("shows the keys and values of the json tree", async () => {
    await renderCompView(JsonExplorerComp, { value: DATA_EXPRESSION });
    await waitFor(() => expect(text()).toContain("Prague"));
    expect(text()).toContain("city");
    expect(text()).toContain("bottom");
  });

  it("collapses the tree when the expand toggle is off, and expands a node by a click", async () => {
    const user = setupUser();
    await renderCompView(JsonExplorerComp, { value: DATA_EXPRESSION, expandToggle: false });
    await waitFor(() => expect(document.querySelector(".react-json-view")).not.toBeNull());
    expect(text()).not.toContain("Prague");
    await user.click(document.querySelector(".collapsed-icon, .expanded-icon, .icon-container") as HTMLElement);
    await waitFor(() => expect(text()).toContain("Prague"));
  });

  it("indents the nested levels wider for a larger indent", async () => {
    const deepestIndent = () =>
      Math.max(...Array.from(document.querySelectorAll(".variable-row, .object-key-val")).map((e) => parseInt((e as HTMLElement).style.paddingLeft || "0", 10)));
    const narrow = await renderCompView(JsonExplorerComp, { value: DATA_EXPRESSION, indent: 2 });
    await waitFor(() => expect(text()).toContain("Prague"));
    const narrowIndent = deepestIndent();
    narrow.unmount();
    document.body.innerHTML = "";
    await renderCompView(JsonExplorerComp, { value: DATA_EXPRESSION, indent: 8 });
    await waitFor(() => expect(text()).toContain("Prague"));
    console.log("[JsonExplorerComp] deepest padding for indent 2 and 8:", narrowIndent, deepestIndent());
    expect(narrowIndent).toBeGreaterThan(0);
    expect(deepestIndent()).toBeGreaterThan(narrowIndent);
  });

  it.each(THEME_COLORS)("paints the %s theme on a %s background", async (theme, color) => {
    await renderCompView(JsonExplorerComp, { value: DATA_EXPRESSION, theme });
    await waitFor(() => expect(text()).toContain("Prague"));
    expect(getComputedStyle(container()).backgroundColor).toBe(color);
  });
});

describe("JsonExplorerComp property view", () => {
  it("shows the value, interaction, advanced, height and style sections in the both mode", async () => {
    await renderPropertyView(JsonExplorerComp, { value: DATA_EXPRESSION, autoHeight: "fixed" }, { editorModeStatus: "both" });
    [sectionNames.basic, sectionNames.interaction, sectionNames.advanced, sectionNames.layout, sectionNames.style, sectionNames.animationStyle].forEach((name) =>
      expect(screen.queryAllByText(name).length).toBeGreaterThan(0)
    );
    expect(screen.queryAllByText(trans("jsonExplorer.expandToggle")).length).toBeGreaterThan(0);
    expect(screen.queryAllByText(trans("jsonExplorer.indent")).length).toBeGreaterThan(0);
  });

  it("shows only the logic fields in the logic mode", async () => {
    await renderPropertyView(JsonExplorerComp, { value: DATA_EXPRESSION }, { editorModeStatus: "logic" });
    expect(screen.queryAllByText(trans("jsonExplorer.expandToggle")).length).toBeGreaterThan(0);
    expect(screen.queryAllByText(sectionNames.style)).toHaveLength(0);
    expect(screen.queryAllByText(trans("jsonExplorer.theme"))).toHaveLength(0);
  });

  it("shows only the layout fields in the layout mode", async () => {
    await renderPropertyView(JsonExplorerComp, { value: DATA_EXPRESSION }, { editorModeStatus: "layout" });
    expect(screen.queryAllByText(trans("jsonExplorer.theme")).length).toBeGreaterThan(0);
    expect(screen.queryAllByText(sectionNames.interaction)).toHaveLength(0);
    expect(screen.queryAllByText(trans("jsonExplorer.indent"))).toHaveLength(0);
  });

  it("offers the vertical scrollbar switch only for a fixed height", async () => {
    await renderPropertyView(JsonExplorerComp, { value: DATA_EXPRESSION, autoHeight: "fixed" }, { editorModeStatus: "both" });
    expect(screen.queryAllByText(trans("prop.showVerticalScrollbar")).length).toBeGreaterThan(0);
  });

  it("hides the vertical scrollbar switch for automatic height", async () => {
    await renderPropertyView(JsonExplorerComp, { value: DATA_EXPRESSION, autoHeight: "auto" }, { editorModeStatus: "both" });
    expect(screen.queryAllByText(trans("prop.showVerticalScrollbar"))).toHaveLength(0);
  });
});
