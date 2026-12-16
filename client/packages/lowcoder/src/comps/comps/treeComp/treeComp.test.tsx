import { screen, waitFor } from "@testing-library/react";
import { sectionNames } from "lowcoder-design";
import { trans } from "i18n";
import { TreeComp } from "comps/comps/treeComp/treeComp";
import { mountComp, renderCompView, renderPropertyView } from "test/compHarness.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { firedEvents, recordedEvents } from "test/displayComps/displayComps.test.helpers";

jest.mock("copy-to-clipboard");

const TREE = [
  { label: "Europe", value: "europe", children: [{ label: "France", value: "france" }, { label: "Spain", value: "spain" }] },
  { label: "Asia", value: "asia", children: [{ label: "Japan", value: "japan" }] },
  { label: "Antarctica", value: "antarctica", disabled: true },
];
const BASE = { treeData: JSON.stringify(TREE) };
const titles = () => Array.from(document.querySelectorAll(".ant-tree-title")).map((node) => node.textContent);
const node = (label: string) => screen.getByText(label).closest(".ant-tree-node-content-wrapper") as HTMLElement;

describe("TreeComp view", () => {
  it("shows only the top-level nodes while collapsed", async () => {
    await renderCompView(TreeComp, BASE);
    expect(titles()).toEqual(["Europe", "Asia", "Antarctica"]);
  });

  it("expands every parent when defaultExpandAll is on", async () => {
    await renderCompView(TreeComp, { ...BASE, defaultExpandAll: true });
    await waitFor(() => expect(titles()).toEqual(["Europe", "France", "Spain", "Asia", "Japan", "Antarctica"]));
  });

  it("expands a node by its switcher and records the expanded keys", async () => {
    const user = setupUser();
    const rendered = await renderCompView(TreeComp, BASE);

    await user.click(screen.getByText("Europe").closest(".ant-tree-treenode")!.querySelector(".ant-tree-switcher") as HTMLElement);
    await rendered.settle();

    expect(titles()).toEqual(["Europe", "France", "Spain", "Asia", "Antarctica"]);
    expect(rendered.comp().exposingValues.expanded).toEqual(["europe"]);
  });

  it("selects one node at a time by default and fires change", async () => {
    const user = setupUser();
    const rendered = await renderCompView(TreeComp, { ...BASE, defaultExpandAll: true, onEvent: recordedEvents("change") });

    await user.click(node("France"));
    await rendered.settle();
    expect(rendered.comp().exposingValues.value).toEqual(["france"]);

    await user.click(node("Japan"));
    await rendered.settle();
    expect(rendered.comp().exposingValues.value).toEqual(["japan"]);
    expect(firedEvents()).toEqual(["change", "change"]);
  });

  it("does not select a disabled node", async () => {
    const user = setupUser();
    const rendered = await renderCompView(TreeComp, BASE);

    await user.click(node("Antarctica"));
    await rendered.settle();

    expect(rendered.comp().exposingValues.value).toEqual([]);
  });

  it("selects several nodes with the control key in multi mode", async () => {
    const user = setupUser();
    const rendered = await renderCompView(TreeComp, { ...BASE, selectType: "multi", defaultExpandAll: true });

    await user.click(node("France"));
    await rendered.settle();
    await user.keyboard("{Control>}");
    await user.click(node("Japan"));
    await user.keyboard("{/Control}");
    await rendered.settle();

    expect(rendered.comp().exposingValues.value).toEqual(["france", "japan"]);
  });

  it("checks nodes in check mode, with the parent following its children unless strict", async () => {
    const user = setupUser();
    const rendered = await renderCompView(TreeComp, { ...BASE, selectType: "check", defaultExpandAll: true });
    const checkboxOf = (label: string) =>
      screen.getByText(label).closest(".ant-tree-treenode")!.querySelector(".ant-tree-checkbox") as HTMLElement;

    await user.click(checkboxOf("France"));
    await rendered.settle();
    await user.click(checkboxOf("Spain"));
    await rendered.settle();

    expect(rendered.comp().exposingValues.value).toEqual(expect.arrayContaining(["france", "spain", "europe"]));
  });

  it("checks only the clicked node when checkStrictly is on", async () => {
    const user = setupUser();
    const rendered = await renderCompView(TreeComp, { ...BASE, selectType: "check", checkStrictly: true, defaultExpandAll: true });

    await user.click(screen.getByText("Europe").closest(".ant-tree-treenode")!.querySelector(".ant-tree-checkbox") as HTMLElement);
    await rendered.settle();

    expect(rendered.comp().exposingValues.value).toEqual(["europe"]);
  });

  it("shows no selection state in none mode and clears an initial value", async () => {
    const rendered = await renderCompView(TreeComp, { ...BASE, selectType: "none", value: { defaultValue: '["europe"]' } });
    await rendered.settle();
    await waitFor(() => expect(rendered.comp().exposingValues.value).toEqual([]));
    expect(document.querySelector(".ant-tree-node-selected")).toBeNull();
  });

  it("keeps only the first value of an initial selection in single mode", async () => {
    const rendered = await renderCompView(TreeComp, { ...BASE, selectType: "single", value: { defaultValue: '["europe","asia"]' } });
    await waitFor(() => expect(rendered.comp().exposingValues.value).toEqual(["europe"]));
  });

  it("fires focus and blur for the keyboard focus entering and leaving the tree, and doubleClick for a node", async () => {
    const user = setupUser();
    await renderCompView(TreeComp, { ...BASE, onEvent: recordedEvents("focus", "blur", "doubleClick") });

    await user.tab();
    await user.tab();
    await user.dblClick(node("Asia"));

    expect(firedEvents()).toEqual(["focus", "blur", "doubleClick"]);
  });

  it("draws connector lines when showLine is on", async () => {
    await renderCompView(TreeComp, { ...BASE, showLine: true });
    expect(document.querySelector(".ant-tree-show-line")).not.toBeNull();
  });

  it("applies the input field style background to the container", async () => {
    await renderCompView(TreeComp, { ...BASE, inputFieldStyle: { background: "#fedcba" } });
    const containers = Array.from(document.querySelectorAll("div")).filter((div) => getComputedStyle(div).backgroundColor === "rgb(254, 220, 186)");
    expect(containers.length).toBeGreaterThan(0);
  });

  it("falls back to no tree for an empty data string", async () => {
    await renderCompView(TreeComp, { treeData: "" });
    expect(titles()).toEqual([]);
  });
});

describe("TreeComp model and property view", () => {
  it("exposes value, treeData, expanded and follows its height mode", async () => {
    const mounted = await mountComp(TreeComp, { ...BASE, autoHeight: "auto" });
    const exposed = mounted.comp().exposingValues;
    expect(exposed.treeData).toEqual(TREE);
    expect(exposed.value).toEqual([]);
    expect(exposed.expanded).toEqual([]);
    expect(mounted.comp().autoHeight()).toBe(true);
  });

  it.each([
    { mode: "logic" as const, shown: sectionNames.interaction, hidden: sectionNames.layout },
    { mode: "layout" as const, shown: sectionNames.layout, hidden: sectionNames.interaction },
  ])("shows only $shown in $mode mode", async ({ mode, shown, hidden }) => {
    await renderPropertyView(TreeComp, BASE, { editorModeStatus: mode });
    expect(screen.getAllByText(shown).length).toBeGreaterThan(0);
    expect(screen.queryByText(hidden)).toBeNull();
  });

  it("offers the value editor and the strict check option only for the select types that use them", async () => {
    const none = await renderPropertyView(TreeComp, { ...BASE, selectType: "none" }, { editorModeStatus: "logic" });
    expect(screen.queryByText(trans("tree.value"))).toBeNull();
    expect(screen.queryByText(trans("tree.checkStrictly"))).toBeNull();
    none.view.unmount();

    const check = await renderPropertyView(TreeComp, { ...BASE, selectType: "check" }, { editorModeStatus: "logic" });
    expect(screen.getByText(trans("tree.value"))).toBeInTheDocument();
    expect(screen.getByText(trans("tree.checkStrictly"))).toBeInTheDocument();
    check.view.unmount();
  });

  it("offers the leaf icon option only with lines, and the scrollbar option only for a fixed height", async () => {
    const plain = await renderPropertyView(TreeComp, { ...BASE, autoHeight: "auto", showLine: false }, { editorModeStatus: "layout" });
    expect(screen.queryByText(trans("tree.showLeafIcon"))).toBeNull();
    expect(screen.queryByText(trans("prop.showVerticalScrollbar"))).toBeNull();
    plain.view.unmount();

    await renderPropertyView(TreeComp, { ...BASE, autoHeight: "fixed", showLine: true }, { editorModeStatus: "layout" });
    expect(screen.getByText(trans("tree.showLeafIcon"))).toBeInTheDocument();
    expect(screen.getByText(trans("prop.showVerticalScrollbar"))).toBeInTheDocument();
  });
});
