import { loadComps } from "comps";
import { evalAndReduce } from "comps/utils";
import { addMapChildAction } from "comps/generators/sameTypeMap";
import { changeValueAction, multiChangeAction } from "lowcoder-core";
import { TableComp } from "./tableComp";
import { expandModalWidth } from "./tableConstants";

// Issue #2219: the "configure expanded view" modal of a table closed on every edit made inside it.

const SETTLE_MS = 30;
const LAZY_COMP_LOAD_MS = 300;

// the registry holds the lazy-loaded comps (the "text" item below); without it an added item stays an empty placeholder
beforeAll(async () => {
  await loadComps();
});
const ADDED_ITEM = "zz";
const NEW_LAYOUT_ITEM = { i: ADDED_ITEM, x: 0, y: 0, w: 4, h: 4 };

const settle = () => new Promise((r) => setTimeout(r, SETTLE_MS));

async function expandableTable() {
  let comp: any = new TableComp({
    dispatch: (action: any) => {
      comp = evalAndReduce(comp.reduce(action));
    },
    value: {
      data: JSON.stringify([{ a: 1 }, { a: 2 }]),
      columns: [{ dataIndex: "a" }],
      expansion: { expandable: true },
    },
  } as any);
  comp = evalAndReduce(comp);
  await settle();
  const slot = () => comp.children.expansion.children.slot;
  const slotControl = () => slot().getSelectedComp().getComp();
  return {
    isModalOpen: (): boolean => slotControl().children.showConfigModal.getView(),
    /** what the "configure expanded view" button does */
    openModal: () => slotControl().dispatch(slotControl().changeChildAction("showConfigModal", true)),
    /** an edit of the expanded view's container, like adding a component to it does */
    editContainer: (layout: object) => slotControl().children.container.children.layout.dispatchChangeValueAction(layout as any),
    /** what dropping a component on the canvas does */
    addItem: (key: string, item: object) =>
      slotControl().children.container.dispatch(
        multiChangeAction({
          layout: changeValueAction({ [key]: { i: key, x: 0, y: 0, w: 4, h: 4 } }, true),
          items: addMapChildAction(key, item as any),
        })
      ),
    itemChild: (key: string, child: string) => slotControl().children.container.children.items.children[key].children.comp.children[child],
    containerLayout: () => slotControl().children.container.children.layout.getView() as Record<string, unknown>,
  };
}

describe("expanded view modal of a table (#2219)", () => {
  test("stays open while the expanded view is edited", async () => {
    const table = await expandableTable();
    expect(table.isModalOpen()).toBe(false);

    table.openModal();
    await settle();
    expect(table.isModalOpen()).toBe(true);

    table.editContainer({ [ADDED_ITEM]: NEW_LAYOUT_ITEM });
    await settle();
    console.log("layout after edit:", Object.keys(table.containerLayout()), "modal open:", table.isModalOpen());
    // the edit landed, so a modal that is still open is not a result of the edit being dropped
    expect(Object.keys(table.containerLayout())).toEqual([ADDED_ITEM]);
    expect(table.isModalOpen()).toBe(true);

    table.editContainer({});
    await settle();
    expect(table.containerLayout()).toEqual({});
    expect(table.isModalOpen()).toBe(true);
  });
});

describe("component properties edited inside the expanded view modal (#2219)", () => {
  const ITEM_KEY = "text1";
  const ITEM = { compType: "text", name: ITEM_KEY, comp: { text: "before" } };
  const EDITED_TEXT = "after";

  test("keep the modal open", async () => {
    const table = await expandableTable();
    table.openModal();
    await settle();
    table.addItem(ITEM_KEY, ITEM);
    await new Promise((r) => setTimeout(r, LAZY_COMP_LOAD_MS));
    expect(table.isModalOpen()).toBe(true);
    expect(table.itemChild(ITEM_KEY, "text").toJsonValue()).toEqual("before");

    table.itemChild(ITEM_KEY, "text").dispatchChangeValueAction(EDITED_TEXT);
    await settle();
    console.log("text after edit:", table.itemChild(ITEM_KEY, "text").toJsonValue(), "modal open:", table.isModalOpen());
    // the property change landed, so an open modal is not a result of the edit being dropped
    expect(table.itemChild(ITEM_KEY, "text").toJsonValue()).toEqual(EDITED_TEXT);
    expect(table.isModalOpen()).toBe(true);
  });
});

describe("expandModalWidth", () => {
  test("is 75% of the viewport, or the table width when that is larger", () => {
    expect(expandModalWidth(undefined)).toBe("75vw");
    expect(expandModalWidth(0)).toBe("75vw");
    expect(expandModalWidth(300)).toBe("max(75vw, 300px)");
    expect(expandModalWidth(2400)).toBe("max(75vw, 2400px)");
  });
});
