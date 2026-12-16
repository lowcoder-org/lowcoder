import { mountComp } from "test/compHarness.test.helpers";
import { TreeComp } from "comps/comps/treeComp/treeComp";
import { TreeSelectComp } from "comps/comps/treeComp/treeSelectComp";

// The tree data and value converters are module-private: they are exercised through the exposed values of the comps that use them.
const treeOf = async (treeData: unknown, extra: object = {}) =>
  (await mountComp(TreeComp, { treeData: typeof treeData === "string" ? treeData : JSON.stringify(treeData), ...extra })).comp().exposingValues;

describe("tree data conversion", () => {
  it("keeps nodes with every optional flag, nested", async () => {
    const data = [
      {
        label: "root",
        value: 1,
        disabled: false,
        selectable: true,
        checkable: true,
        disableCheckbox: false,
        isLeaf: false,
        children: [{ label: "leaf", value: "l", isLeaf: true }],
      },
    ];
    expect((await treeOf(data)).treeData).toEqual(data);
  });

  it("accepts an empty string as no data", async () => {
    expect((await treeOf("")).treeData).toEqual([]);
  });

  it.each([
    { name: "a node without a label", data: [{ value: "a" }] },
    { name: "a numeric label", data: [{ label: 1, value: "a" }] },
    { name: "a node without a value", data: [{ label: "a" }] },
    { name: "a boolean value", data: [{ label: "a", value: true }] },
    { name: "a non-boolean flag", data: [{ label: "a", value: "a", disabled: "yes" }] },
    { name: "a non-array children", data: [{ label: "a", value: "a", children: "x" }] },
    { name: "an invalid nested child", data: [{ label: "a", value: "a", children: [{ label: "b" }] }] },
  ])("does not expose $name as tree data", async ({ data }) => {
    expect((await treeOf(data)).treeData).toEqual([]);
  });
});

describe("tree value conversion", () => {
  it("accepts a list of string and number keys", async () => {
    const mounted = await mountComp(TreeComp, { treeData: "[]", value: { defaultValue: '["a", 2]' } });
    expect(mounted.comp().exposingValues.value).toEqual(["a", 2]);
  });

  it("accepts an empty string as an empty selection", async () => {
    const mounted = await mountComp(TreeComp, { treeData: "[]", value: { defaultValue: "" } });
    expect(mounted.comp().exposingValues.value).toEqual([]);
  });

  it.each([
    { name: "a non-array", value: '"a"' },
    { name: "a boolean key", value: "[true]" },
  ])("does not expose $name as the selection", async ({ value }) => {
    const mounted = await mountComp(TreeComp, { treeData: "[]", value: { defaultValue: value } });
    expect(mounted.comp().exposingValues.value).toEqual([]);
  });

  it("is shared by the tree select comp", async () => {
    const mounted = await mountComp(TreeSelectComp, { treeData: "[]", value: { defaultValue: '["a"]' } });
    expect(mounted.comp().exposingValues.value).toEqual(["a"]);
  });
});
