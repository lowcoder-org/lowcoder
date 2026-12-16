import { NameGenerator } from "comps/utils/nameGenerator";
import { buildComp, loadTestComps, mountComp } from "test/compHarness.test.helpers";
import { simpleContainerData } from "comps/comps/containerComp/containerFixtures.test.helpers";
import { isContainer, isSimpleFlowContainer } from "./iContainer";
import { SimpleContainerComp, simpleContainerAddAction, toSimpleContainerData } from "./simpleContainerComp";
import { SimpleFlowContainerComp } from "./simpleFlowContainerComp";
import { ContainerCompBuilder, containerChildren } from "./containerCompBuilder";
import {
  fixOldStyleData,
  findParentContainer,
  getAllCompItems,
  getCompTree,
  mergeCompTrees,
  oldContainerParamsToNew,
  traverseCompTree,
} from "./utils";
import { UICompBuilder } from "comps/generators";
import { ContainerComp } from "comps/comps/containerComp/containerComp";
import { evalAndReduce } from "comps/utils";

const OUTER_TEXT_ID = "outer";
const INNER_TEXT_ID = "inner";
const NESTED_ID = "nested";
const NESTED_CONTAINER_NAME = "container1";

/** A simple container with one text and one container comp, which holds one more text in its body. */
const NESTED_DATA = (() => {
  const base = simpleContainerData([{ id: OUTER_TEXT_ID, name: "outerText", text: "outer" }]);
  return {
    layout: { ...base.layout, [NESTED_ID]: { i: NESTED_ID, x: 0, y: 5, w: 12, h: 10 } },
    items: {
      ...base.items,
      [NESTED_ID]: {
        compType: "container",
        name: NESTED_CONTAINER_NAME,
        comp: {
          container: {
            showHeader: false,
            body: { 0: { view: simpleContainerData([{ id: INNER_TEXT_ID, name: "innerText", text: "inner" }]) } },
          },
        },
      },
    },
  };
})();

async function mountNested() {
  loadTestComps();
  const mounted = await mountComp(SimpleContainerComp, NESTED_DATA as any);
  return mounted.comp();
}

describe("containerBase utils: the comp tree", () => {
  it("getCompTree lists the direct items and a subtree for each child that is itself a container", async () => {
    const container = await mountNested();
    const tree = container.getCompTree();
    expect(Object.keys(tree.items).sort()).toEqual([NESTED_ID, OUTER_TEXT_ID]);
    expect(Object.keys(tree.children)).toEqual([NESTED_ID]);
    expect(Object.keys(tree.children[NESTED_ID].items)).toEqual([INNER_TEXT_ID]);
  });

  it("getCompTree of items without any container child has no subtrees", async () => {
    loadTestComps();
    const mounted = await mountComp(SimpleContainerComp, simpleContainerData([{ id: "a", name: "a1", text: "x" }]) as any);
    const tree = getCompTree(mounted.comp().children.items.children);
    expect(Object.keys(tree.items)).toEqual(["a"]);
    expect(tree.children).toEqual({});
  });

  it("getAllCompItems flattens the nested tree into one map keyed by item id", async () => {
    const container = await mountNested();
    const all = getAllCompItems(container.getCompTree());
    expect(Object.keys(all).sort()).toEqual([INNER_TEXT_ID, NESTED_ID, OUTER_TEXT_ID]);
    expect(all[INNER_TEXT_ID].children.name.getView()).toBe("innerText");
  });

  it("mergeCompTrees combines items and subtrees of several trees; a later tree wins on the same key", async () => {
    const container = await mountNested();
    const tree = container.getCompTree();
    const empty = { items: {}, children: {} };
    const merged = mergeCompTrees([tree, empty]);
    expect(Object.keys(merged.items).sort()).toEqual([NESTED_ID, OUTER_TEXT_ID]);
    expect(Object.keys(merged.children)).toEqual([NESTED_ID]);
    const overriding = { items: { [OUTER_TEXT_ID]: tree.items[NESTED_ID] }, children: {} };
    expect(mergeCompTrees([tree, overriding]).items[OUTER_TEXT_ID]).toBe(tree.items[NESTED_ID]);
    expect(mergeCompTrees([])).toEqual({ items: {}, children: {} });
  });

  it("traverseCompTree visits every item including nested ones and returns true", async () => {
    const container = await mountNested();
    const visited: string[] = [];
    const completed = traverseCompTree(container.getCompTree(), (item) => {
      visited.push(item.children.name.getView());
      return true;
    });
    expect(completed).toBe(true);
    expect(visited.sort()).toEqual(["container1", "innerText", "outerText"]);
  });

  it("traverseCompTree stops at the first item the consumer rejects, in the items and in a subtree", async () => {
    const container = await mountNested();
    const tree = container.getCompTree();
    const seenAtItems: string[] = [];
    expect(
      traverseCompTree(tree, (item) => {
        seenAtItems.push(item.children.name.getView());
        return false;
      })
    ).toBe(false);
    expect(seenAtItems).toHaveLength(1);

    // reject only the item that lives in the subtree: the walk of the top items completed, the subtree walk stops it
    const seen: string[] = [];
    expect(
      traverseCompTree(tree, (item) => {
        const name = item.children.name.getView();
        seen.push(name);
        return name !== "innerText";
      })
    ).toBe(false);
    expect(seen).toContain("innerText");
  });
});

describe("containerBase utils: findParentContainer", () => {
  it("returns undefined for the top-level item (its parent is the root, not a container item)", async () => {
    const container = await mountNested();
    expect(findParentContainer(undefined, container.getCompTree(), "outerText")).toBeUndefined();
  });

  it("returns the container item that holds the named comp", async () => {
    const container = await mountNested();
    const parent = findParentContainer(undefined, container.getCompTree(), "innerText");
    expect(parent?.children.name.getView()).toBe(NESTED_CONTAINER_NAME);
  });

  it("honours the container type filter: a matching type finds it, another type does not", async () => {
    const container = await mountNested();
    const tree = container.getCompTree();
    expect(findParentContainer(undefined, tree, "innerText", "container")?.children.name.getView()).toBe(
      NESTED_CONTAINER_NAME
    );
    expect(findParentContainer(undefined, tree, "innerText", "tabbedContainer")).toBeUndefined();
  });

  it("returns undefined for a name that does not exist", async () => {
    const container = await mountNested();
    expect(findParentContainer(undefined, container.getCompTree(), "nope")).toBeUndefined();
  });
});

describe("containerBase utils: old data formats", () => {
  it("oldContainerParamsToNew moves layout and items under container and keeps the other fields", () => {
    const params = { dispatch: jest.fn(), value: { autoHeight: "auto", layout: { a: 1 }, items: { b: 2 } } };
    const result = oldContainerParamsToNew(params);
    expect(result.value).toEqual({ autoHeight: "auto", container: { layout: { a: 1 }, items: { b: 2 } } });
    expect(result.dispatch).toBe(params.dispatch);
  });

  it("oldContainerParamsToNew also converts a value that only has items, and leaves new data and no value alone", () => {
    expect(oldContainerParamsToNew({ value: { items: { b: 2 } } }).value).toEqual({
      container: { layout: undefined, items: { b: 2 } },
    });
    const current = { value: { container: { layout: {}, items: {} } } };
    expect(oldContainerParamsToNew(current)).toBe(current);
    const empty = { dispatch: jest.fn() };
    expect(oldContainerParamsToNew(empty)).toBe(empty);
  });

  it.each([["bgColor"], ["headerBgColor"], ["footerBgColor"]])(
    "fixOldStyleData builds the style object when the old field %s is present",
    (field) => {
      const result = fixOldStyleData({ [field]: "#123456", other: 1, bgColor: field === "bgColor" ? "#123456" : undefined });
      expect(result.other).toBe(1);
      expect(result.style).toEqual({
        background: result.bgColor,
        headerBackground: result.headerBgColor,
        footerBackground: result.footerBgColor,
      });
      expect(Object.values(result.style)).toContain("#123456");
    }
  );

  it("fixOldStyleData returns data without old colour fields, and a missing value, unchanged", () => {
    const current = { style: { background: "#fff" } };
    expect(fixOldStyleData(current)).toBe(current);
    expect(fixOldStyleData(undefined)).toBeUndefined();
    expect(fixOldStyleData(null)).toBeNull();
  });
});

describe("iContainer type guards", () => {
  it("isContainer is true for comps with a comp tree and false for plain comps, undefined", async () => {
    const container = await mountNested();
    expect(isContainer(container)).toBe(true);
    expect(isContainer(container.children.items.children[OUTER_TEXT_ID].children.comp)).toBe(false);
    expect(isContainer(undefined)).toBe(false);
  });

  it("isSimpleFlowContainer is true only for the flow container", async () => {
    loadTestComps();
    const flow = buildComp(SimpleFlowContainerComp, { layout: [], items: {} });
    expect(isSimpleFlowContainer(flow)).toBe(true);
    // the guard returns the marker field, which is undefined (not false) on a comp without it: assert falsy
    expect(isSimpleFlowContainer(buildComp(SimpleContainerComp, { layout: {}, items: {} }))).toBeFalsy();
    expect(isSimpleFlowContainer(undefined)).toBe(false);
  });
});

describe("SimpleContainerComp", () => {
  it("realSimpleContainer returns itself for no key and for a key it holds, undefined for a key it does not hold", async () => {
    const container = await mountNested();
    expect(container.realSimpleContainer()).toBe(container);
    expect(container.realSimpleContainer(OUTER_TEXT_ID)).toBe(container);
    expect(container.realSimpleContainer(INNER_TEXT_ID)).toBeUndefined();
  });

  it("findContainer finds the container holding the key: itself, or a nested container comp", async () => {
    const container = await mountNested();
    expect(container.findContainer(OUTER_TEXT_ID)).toBe(container);
    const inner = container.findContainer(INNER_TEXT_ID);
    expect(inner).toBe(container.children.items.children[NESTED_ID].children.comp);
    expect(container.findContainer("missing")).toBeUndefined();
  });

  it("getPasteValue regenerates every key and name, remaps the layout and keeps the content", async () => {
    const container = await mountNested();
    const generator = new NameGenerator();
    const paste = container.getPasteValue(generator) as any;
    const oldKeys = [OUTER_TEXT_ID, NESTED_ID];
    const newKeys = Object.keys(paste.items);
    expect(newKeys).toHaveLength(2);
    newKeys.forEach((key) => expect(oldKeys).not.toContain(key));
    expect(Object.keys(paste.layout).sort()).toEqual([...newKeys].sort());
    Object.entries(paste.layout).forEach(([key, item]: [string, any]) => expect(item.i).toBe(key));
    const pastedText = Object.values(paste.items).find((item: any) => item.compType === "text") as any;
    expect(pastedText.comp.text).toBe("outer");
    // the nested container is pasted with its own regenerated content
    const pastedNested = Object.values(paste.items).find((item: any) => item.compType === "container") as any;
    const innerItems = pastedNested.comp.container.body[0].view.items;
    expect(Object.keys(innerItems)).toHaveLength(1);
    expect(Object.keys(innerItems)).not.toContain(INNER_TEXT_ID);
    // one generator names all three comps; which text gets which number depends on the (random) key order
    const names = [pastedText.name, pastedNested.name, (Object.values(innerItems)[0] as any).name].sort();
    expect(names).toEqual(["container1", "text1", "text2"]);
  });

  it("toSimpleContainerData gives every info a fresh key used for both its item and its layout item", () => {
    const data = toSimpleContainerData([
      { item: { compType: "text", name: "a", comp: {} }, layoutItem: { i: "", x: 0, y: 0, w: 2, h: 2 } },
      { item: { compType: "text", name: "b", comp: {} }, layoutItem: { i: "", x: 2, y: 0, w: 2, h: 2 } },
    ]);
    const keys = Object.keys(data.items!);
    expect(keys).toHaveLength(2);
    expect(Object.keys(data.layout!).sort()).toEqual([...keys].sort());
    keys.forEach((key) => expect((data.layout as any)[key].i).toBe(key));
    expect(keys.map((key) => (data.items as any)[key].name).sort()).toEqual(["a", "b"]);
  });

  it("simpleContainerAddAction adds new items and layout next to the existing ones when dispatched", async () => {
    loadTestComps();
    const mounted = await mountComp(SimpleContainerComp, simpleContainerData([{ id: "a", name: "a1", text: "x" }]) as any);
    const current = mounted.comp().children.layout.getView();
    mounted.dispatch(
      simpleContainerAddAction(current, [
        { item: { compType: "text", name: "added", comp: { text: "new" } }, layoutItem: { i: "", x: 0, y: 5, w: 2, h: 2 } },
      ]) as any
    );
    const items = mounted.comp().children.items.children;
    expect(Object.keys(items)).toHaveLength(2);
    expect(Object.keys(mounted.comp().children.layout.getView())).toHaveLength(2);
    expect(Object.values(items).map((item: any) => item.children.name.getView()).sort()).toEqual(["a1", "added"]);
  });
});

describe("SimpleFlowContainerComp", () => {
  const FLOW_DATA = {
    layout: [{ i: "b" }, { i: "a" }],
    items: {
      a: { compType: "text", name: "ta", comp: { text: "A" } },
      b: { compType: "text", name: "tb", comp: { text: "B" } },
    },
  };

  async function mountFlow() {
    loadTestComps();
    return (await mountComp(SimpleFlowContainerComp, FLOW_DATA as any)).comp();
  }

  it("getLayoutMap indexes the layout list by item id, and the comp tree keeps the layout order", async () => {
    const flow = await mountFlow();
    expect(Object.keys(flow.getLayoutMap()).sort()).toEqual(["a", "b"]);
    const tree = flow.getCompTree();
    expect(tree.itemOrder).toEqual(["b", "a"]);
    expect(Object.keys(tree.items).sort()).toEqual(["a", "b"]);
  });

  it("realSimpleContainer and findContainer answer for the keys it holds only", async () => {
    const flow = await mountFlow();
    expect(flow.realSimpleContainer()).toBe(flow);
    expect(flow.realSimpleContainer("a")).toBe(flow);
    expect(flow.realSimpleContainer("zz")).toBeUndefined();
    expect(flow.findContainer("b")).toBe(flow);
    expect(flow.findContainer("zz")).toBeUndefined();
  });

  it("findContainer descends into a child container comp", async () => {
    loadTestComps();
    const data = {
      layout: [{ i: "n" }],
      items: { n: NESTED_DATA.items[NESTED_ID] },
    };
    const flow = (await mountComp(SimpleFlowContainerComp, data as any)).comp();
    expect(flow.findContainer(INNER_TEXT_ID)).toBe(flow.children.items.children["n"].children.comp);
  });

  it("getPasteValue is not implemented for flow containers and returns an empty value", async () => {
    const flow = await mountFlow();
    expect(flow.getPasteValue()).toEqual({});
  });
});

describe("ContainerCompBuilder", () => {
  const view = () => null;

  it("refuses to build without a property view", () => {
    expect(() => new ContainerCompBuilder({}, view).build()).toThrow("no propertyViewFn provided");
  });

  it("refuses a children map that already has a container child", () => {
    const builder = new ContainerCompBuilder({ container: ContainerComp } as any, view).setPropertyViewFn(() => <></>);
    expect(() => builder.build()).toThrow("already has container");
  });

  it("containerChildren adds the simple container to the given children", () => {
    expect(Object.keys(containerChildren({ other: UICompBuilder as any }))).toEqual(["other", "container"]);
    expect(containerChildren({}).container).toBe(SimpleContainerComp);
  });

  describe("a built container comp", () => {
    const Built = new ContainerCompBuilder({}, view).setPropertyViewFn(() => <></>).build();

    it("delegates the container interface to its simple container", async () => {
      loadTestComps();
      const mounted = await mountComp(Built, { container: NESTED_DATA } as any);
      const comp = mounted.comp();
      expect(Object.keys(comp.getCompTree().items).sort()).toEqual([NESTED_ID, OUTER_TEXT_ID]);
      expect(comp.realSimpleContainer(OUTER_TEXT_ID)).toBe(comp.children.container);
      // the container itself is reported as the built comp, a nested container as that nested comp
      expect(comp.findContainer(OUTER_TEXT_ID)).toBe(comp);
      expect(comp.findContainer(INNER_TEXT_ID)).toBe(comp.children.container.children.items.children[NESTED_ID].children.comp);
      expect(comp.findContainer("none")).toBeUndefined();
      const paste = comp.getPasteValue(new NameGenerator()) as any;
      expect(Object.keys(paste)).toEqual(["container"]);
      expect(Object.keys(paste.container.items)).toHaveLength(2);
    });

    it("reads the old container format (layout and items at the top) as the container child", async () => {
      loadTestComps();
      const old = simpleContainerData([{ id: OUTER_TEXT_ID, name: "outerText", text: "outer" }]);
      const comp = buildComp(Built, old as any);
      expect(Object.keys(comp.children.container.children.items.children)).toEqual([OUTER_TEXT_ID]);
    });
  });
});
