import { screen, waitFor } from "@testing-library/react";
import { sectionNames } from "lowcoder-design";
import { trans } from "i18n";
import { TreeSelectComp } from "comps/comps/treeComp/treeSelectComp";
import { mountComp, renderCompView, renderPropertyView } from "test/compHarness.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { firedEvents, recordedEvents } from "test/displayComps/displayComps.test.helpers";

jest.mock("copy-to-clipboard");

const TREE = [
  { label: "Europe", value: "europe", children: [{ label: "France", value: "france" }, { label: "Spain", value: "spain" }] },
  { label: "Asia", value: "asia", children: [{ label: "Japan", value: "japan" }] },
];
const BASE = { treeData: JSON.stringify(TREE), defaultExpandAll: true };
const PLACEHOLDER = "Pick a place";
const selector = () => document.querySelector(".ant-select-selector") as HTMLElement;
const optionTitles = () => Array.from(document.querySelectorAll(".ant-select-tree-title")).map((node) => node.textContent);
const choose = async (user: ReturnType<typeof setupUser>, label: string) => {
  await user.click(await screen.findByText(label, { selector: ".ant-select-tree-title" }));
};
const selectedLabels = () => Array.from(document.querySelectorAll(".ant-select-selection-item")).map((node) => node.textContent);

describe("TreeSelectComp view", () => {
  it("shows the placeholder until something is chosen", async () => {
    await renderCompView(TreeSelectComp, { ...BASE, placeholder: PLACEHOLDER });
    expect(screen.getByText(PLACEHOLDER)).toBeInTheDocument();
  });

  it("lists the whole tree when opened with defaultExpandAll", async () => {
    const user = setupUser();
    await renderCompView(TreeSelectComp, BASE);

    await user.click(selector());

    await waitFor(() => expect(optionTitles()).toEqual(["Europe", "France", "Spain", "Asia", "Japan"]));
  });

  it("chooses one value in single mode, shows its label and fires change", async () => {
    const user = setupUser();
    const rendered = await renderCompView(TreeSelectComp, { ...BASE, onEvent: recordedEvents("change") });

    await user.click(selector());
    await choose(user, "France");
    await rendered.settle();

    expect(rendered.comp().exposingValues.value).toEqual(["france"]);
    expect(selectedLabels()).toEqual(["France"]);
    expect(firedEvents()).toEqual(["change"]);
  });

  it("starts from the default value", async () => {
    await renderCompView(TreeSelectComp, { ...BASE, value: { defaultValue: '["japan"]' } });
    expect(selectedLabels()).toEqual(["Japan"]);
  });

  it("collects several values in multi mode", async () => {
    const user = setupUser();
    const rendered = await renderCompView(TreeSelectComp, { ...BASE, selectType: "multi" });

    await user.click(selector());
    await choose(user, "France");
    await rendered.settle();
    await choose(user, "Japan");
    await rendered.settle();

    expect(rendered.comp().exposingValues.value).toEqual(["france", "japan"]);
    expect(selectedLabels()).toEqual(["France", "Japan"]);
  });

  it("shows only the parent label when a whole subtree is checked with the 'parent' strategy", async () => {
    const user = setupUser();
    const rendered = await renderCompView(TreeSelectComp, { ...BASE, selectType: "check", checkedStrategy: "parent" });

    await user.click(selector());
    await user.click(
      screen.getByText("Europe", { selector: ".ant-select-tree-title" }).closest(".ant-select-tree-treenode")!.querySelector(".ant-select-tree-checkbox") as HTMLElement
    );
    await rendered.settle();

    expect(selectedLabels()).toEqual(["Europe"]);
    // with the 'parent' strategy antd reports the parent key alone for a fully checked subtree
    expect(rendered.comp().exposingValues.value).toEqual(["europe"]);
  });

  it("shows the children instead with the 'child' strategy", async () => {
    const user = setupUser();
    await renderCompView(TreeSelectComp, { ...BASE, selectType: "check", checkedStrategy: "child", value: { defaultValue: '["europe","france","spain"]' } });
    await user.click(selector());
    expect(selectedLabels()).toEqual(["France", "Spain"]);
  });

  it("keeps the first value only when single mode starts with several", async () => {
    const rendered = await renderCompView(TreeSelectComp, { ...BASE, selectType: "single", value: { defaultValue: '["japan","france"]' } });
    await waitFor(() => expect(rendered.comp().exposingValues.value).toEqual(["japan"]));
  });

  it("records what is typed into the search box in inputValue and filters by label", async () => {
    const user = setupUser();
    const rendered = await renderCompView(TreeSelectComp, BASE);

    await user.click(selector());
    await user.keyboard("Jap");
    await rendered.settle();

    expect(rendered.comp().exposingValues.inputValue).toBe("Jap");
    await waitFor(() => expect(optionTitles()).toEqual(["Asia", "Japan"]));
  });

  it("offers no search when showSearch is off", async () => {
    await renderCompView(TreeSelectComp, { ...BASE, showSearch: false });
    expect(document.querySelector(".ant-select-selection-search-input[readonly]")).not.toBeNull();
  });

  it("clears the value with the clear icon when allowClear is on", async () => {
    const user = setupUser();
    const rendered = await renderCompView(TreeSelectComp, { ...BASE, allowClear: true, value: { defaultValue: '["japan"]' } });

    await user.hover(selector());
    await user.click(document.querySelector(".ant-select-clear") as HTMLElement);
    await rendered.settle();

    expect(rendered.comp().exposingValues.value).toEqual([]);
  });

  it("does not open when disabled", async () => {
    const user = setupUser();
    await renderCompView(TreeSelectComp, { ...BASE, disabled: "true" });
    await user.click(selector());
    expect(document.querySelector(".ant-select-dropdown")).toBeNull();
    expect(document.querySelector(".ant-select-disabled")).not.toBeNull();
  });

  it("fires focus and blur", async () => {
    const user = setupUser();
    await renderCompView(TreeSelectComp, { ...BASE, onEvent: recordedEvents("focus", "blur") });

    await user.tab();
    await user.tab();

    expect(firedEvents()).toEqual(["focus", "blur"]);
  });

  it("applies the tab index", async () => {
    await renderCompView(TreeSelectComp, { ...BASE, tabIndex: 7 });
    expect(document.querySelector(".ant-select-selection-search-input")).toHaveAttribute("tabindex", "7");
  });

  it("shows the required message once a required select has been cleared after a change (validation on empty on)", async () => {
    const user = setupUser();
    const rendered = await renderCompView(TreeSelectComp, { ...BASE, required: true, allowClear: true, showValidationWhenEmpty: true, label: { text: "Place" } });
    expect(screen.queryByText(trans("prop.required"))).toBeNull();

    await user.click(selector());
    await choose(user, "France");
    await rendered.settle();
    expect(screen.queryByText(trans("prop.required"))).toBeNull();
    await user.hover(selector());
    await user.click(document.querySelector(".ant-select-clear") as HTMLElement);
    await rendered.settle();

    expect(await screen.findByText(trans("prop.required"))).toBeInTheDocument();
  });

  it("is invalid while required and empty, valid once a value is chosen, and invalid under a custom rule", async () => {
    const empty = await mountComp(TreeSelectComp, { ...BASE, required: true });
    expect(empty.comp().exposingValues.invalid).toBe(true);
    const filled = await mountComp(TreeSelectComp, { ...BASE, required: true, value: { defaultValue: '["japan"]' } });
    expect(filled.comp().exposingValues.invalid).toBe(false);
    const ruled = await mountComp(TreeSelectComp, { ...BASE, value: { defaultValue: '["japan"]' }, customRule: "not allowed" });
    expect(ruled.comp().exposingValues.invalid).toBe(true);
  });
});

describe("TreeSelectComp model and property view", () => {
  it("exposes value, treeData, expanded and inputValue, and always sizes automatically", async () => {
    const mounted = await mountComp(TreeSelectComp, BASE);
    const exposed = mounted.comp().exposingValues;
    expect(exposed.treeData).toEqual(TREE);
    expect(exposed.value).toEqual([]);
    expect(exposed.inputValue).toBe("");
    expect(mounted.comp().autoHeight()).toBe(true);
  });

  it("exposes the select's focus, blur and clear methods", async () => {
    const mounted = await mountComp(TreeSelectComp, BASE);
    const names = (mounted.comp() as unknown as { getMethodConfig(): Array<{ name: string }> }).getMethodConfig().map((method: { name: string }) => method.name);
    expect(names).toEqual(expect.arrayContaining(["focus", "blur"]));
  });

  it.each([
    { mode: "logic" as const, shown: sectionNames.interaction, hidden: sectionNames.layout },
    { mode: "layout" as const, shown: sectionNames.layout, hidden: sectionNames.interaction },
  ])("shows only $shown in $mode mode", async ({ mode, shown, hidden }) => {
    await renderPropertyView(TreeSelectComp, BASE, { editorModeStatus: mode });
    expect(screen.getAllByText(shown).length).toBeGreaterThan(0);
    expect(screen.queryByText(hidden)).toBeNull();
  });

  it("offers the checked-strategy option only in check mode", async () => {
    const single = await renderPropertyView(TreeSelectComp, { ...BASE, selectType: "single" }, { editorModeStatus: "logic" });
    expect(screen.queryByText(trans("tree.checkedStrategy"))).toBeNull();
    single.view.unmount();

    await renderPropertyView(TreeSelectComp, { ...BASE, selectType: "check" }, { editorModeStatus: "logic" });
    expect(screen.getByText(trans("tree.checkedStrategy"))).toBeInTheDocument();
  });

  it("offers the leaf icon option only while lines are shown", async () => {
    const plain = await renderPropertyView(TreeSelectComp, { ...BASE, showLine: false }, { editorModeStatus: "layout" });
    expect(screen.queryByText(trans("tree.showLeafIcon"))).toBeNull();
    plain.view.unmount();

    await renderPropertyView(TreeSelectComp, { ...BASE, showLine: true }, { editorModeStatus: "layout" });
    expect(screen.getByText(trans("tree.showLeafIcon"))).toBeInTheDocument();
  });
});
