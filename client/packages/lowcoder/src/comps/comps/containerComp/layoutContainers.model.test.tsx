import { messageInstance } from "lowcoder-design/src/components/GlobalInstances";
import { trans } from "i18n";
import { NameGenerator } from "comps/utils/nameGenerator";
import { loadTestComps, mountComp } from "test/compHarness.test.helpers";
import { ColumnLayoutComp } from "comps/comps/columnLayout/columnLayout";
import { ResponsiveLayoutComp } from "comps/comps/responsiveLayout";
import { SplitLayoutComp } from "comps/comps/splitLayout";
import { TabbedContainerComp } from "comps/comps/tabs";
import { simpleContainerData } from "./containerFixtures.test.helpers";

jest.mock("lowcoder-design/src/components/GlobalInstances", () => ({
  messageInstance: { warning: jest.fn(), error: jest.fn(), success: jest.fn(), open: jest.fn(), destroy: jest.fn() },
  notificationInstance: {},
  modalInstance: {},
}));

// The four comps below share one shape: a list of options (tabs, columns, areas) and one simple container per option,
// kept in step by `syncContainers` after every evaluation. Their container interface is the same too.
type LayoutCase = {
  name: string;
  Comp: any;
  /** the child that holds the option list */
  listKey: "tabs" | "columns";
  /** an option value of the list, apart from its id and key */
  extra: Record<string, unknown>;
  warning: string;
};

const CASES: LayoutCase[] = [
  { name: "tabbed container", Comp: TabbedContainerComp, listKey: "tabs", extra: {}, warning: trans("tabbedContainer.atLeastOneTabError") },
  { name: "column layout", Comp: ColumnLayoutComp, listKey: "columns", extra: {}, warning: trans("responsiveLayout.atLeastOneColumnError") },
  { name: "responsive layout", Comp: ResponsiveLayoutComp, listKey: "columns", extra: {}, warning: trans("responsiveLayout.atLeastOneColumnError") },
  { name: "split layout", Comp: SplitLayoutComp, listKey: "columns", extra: {}, warning: trans("responsiveLayout.atLeastOneColumnError") },
];

const FIRST_TEXT = { id: "a", name: "firstText", text: "first" };
const SECOND_TEXT = { id: "b", name: "secondText", text: "second" };

function twoOptionValue(listKey: string) {
  return {
    [listKey]: {
      manual: [
        { id: 0, key: "K0", label: "L0" },
        { id: 1, key: "K1", label: "L1" },
      ],
    },
    containers: {
      0: simpleContainerData([FIRST_TEXT]),
      1: simpleContainerData([SECOND_TEXT]),
    },
  };
}

async function mount(testCase: LayoutCase) {
  loadTestComps();
  const mounted = await mountComp(testCase.Comp, twoOptionValue(testCase.listKey) as any);
  const list = () => mounted.comp().children[testCase.listKey].children.manual;
  const containers = () => mounted.comp().children.containers.children as Record<string, any>;
  return { mounted, list, containers, comp: () => mounted.comp() as any };
}

describe.each(CASES)("$name: option list and containers", (testCase) => {
  it("has one container per option, keyed by the option id", async () => {
    const { containers } = await mount(testCase);
    expect(Object.keys(containers()).sort()).toEqual(["0", "1"]);
    expect(Object.keys(containers()["0"].children.items.children)).toEqual(["a"]);
    expect(Object.keys(containers()["1"].children.items.children)).toEqual(["b"]);
  });

  it("adding an option adds an empty container for its new id", async () => {
    const { list, containers } = await mount(testCase);
    list().dispatch(list().pushAction({ id: 2, key: "K2", label: "L2" }));
    expect(Object.keys(containers()).sort()).toEqual(["0", "1", "2"]);
    expect(Object.keys(containers()["2"].children.items.children)).toEqual([]);
    // the containers of the others are untouched
    expect(Object.keys(containers()["0"].children.items.children)).toEqual(["a"]);
  });

  it("a new option without a key takes its label as key", async () => {
    const { list } = await mount(testCase);
    list().dispatch(list().pushAction({ id: 2, key: "", label: "Third" }));
    const options = list().getView().map((option: any) => option.getView());
    expect(options.map((option: any) => option.key)).toEqual(["K0", "K1", "Third"]);
  });

  it("a new option with a key keeps it", async () => {
    const { list } = await mount(testCase);
    list().dispatch(list().pushAction({ id: 2, key: "mine", label: "Third" }));
    const options = list().getView().map((option: any) => option.getView());
    expect(options.map((option: any) => option.key)).toEqual(["K0", "K1", "mine"]);
  });

  it("deleting an option deletes its container with the comps in it", async () => {
    const { list, containers } = await mount(testCase);
    list().dispatch(list().deleteAction(0));
    expect(Object.keys(containers())).toEqual(["1"]);
    expect(Object.keys(containers()["1"].children.items.children)).toEqual(["b"]);
  });

  it("refuses to delete the last option, warns and changes nothing", async () => {
    const { list, containers } = await mount(testCase);
    list().dispatch(list().deleteAction(0));
    expect(messageInstance.warning).not.toHaveBeenCalled();
    list().dispatch(list().deleteAction(0));
    expect(messageInstance.warning).toHaveBeenCalledTimes(1);
    expect(messageInstance.warning).toHaveBeenCalledWith(testCase.warning);
    expect(list().getView()).toHaveLength(1);
    expect(Object.keys(containers())).toEqual(["1"]);
  });
});

describe.each(CASES)("$name: container interface", (testCase) => {
  it("getCompTree holds the comps of all containers", async () => {
    const { comp } = await mount(testCase);
    expect(Object.keys(comp().getCompTree().items).sort()).toEqual(["a", "b"]);
  });

  it("realSimpleContainer finds the container that holds the key, none for an unknown key", async () => {
    const { comp, containers } = await mount(testCase);
    expect(comp().realSimpleContainer("b")).toBe(containers()["1"]);
    expect(comp().realSimpleContainer("a")).toBe(containers()["0"]);
    expect(comp().realSimpleContainer("nope")).toBeUndefined();
  });

  it("findContainer answers with the comp itself for a comp directly in one of its containers", async () => {
    const { comp } = await mount(testCase);
    expect(comp().findContainer("a") === comp()).toBe(true);
    expect(comp().findContainer("b") === comp()).toBe(true);
    expect(comp().findContainer("nope")).toBeUndefined();
  });

  it("getPasteValue copies every container with new keys and names", async () => {
    const { comp } = await mount(testCase);
    const paste = comp().getPasteValue(new NameGenerator()) as any;
    expect(Object.keys(paste.containers).sort()).toEqual(["0", "1"]);
    const names = Object.values(paste.containers)
      .flatMap((container: any) => Object.values(container.items).map((item: any) => item.name))
      .sort();
    expect(names).toEqual(["text1", "text2"]);
    Object.values(paste.containers).forEach((container: any) => {
      expect(Object.keys(container.items)).not.toContain("a");
      expect(Object.keys(container.items)).not.toContain("b");
    });
  });

  it("autoHeight follows the autoHeight setting", async () => {
    loadTestComps();
    const fixed = await mountComp(testCase.Comp, { ...twoOptionValue(testCase.listKey), autoHeight: "fixed" } as any);
    const auto = await mountComp(testCase.Comp, { ...twoOptionValue(testCase.listKey), autoHeight: "auto" } as any);
    expect((fixed.comp() as any).autoHeight()).toBe(false);
    expect((auto.comp() as any).autoHeight()).toBe(true);
  });
});

describe("tabbed container: realSimpleContainer without a key", () => {
  it("is the container of the selected tab", async () => {
    loadTestComps();
    const mounted = await mountComp(TabbedContainerComp, {
      ...twoOptionValue("tabs"),
      selectedTabKey: "K1",
    } as any);
    const comp = mounted.comp() as any;
    expect(comp.realSimpleContainer() === comp.children.containers.children["1"]).toBe(true);
  });

  it("is the first tab's container when the selected key matches no tab", async () => {
    loadTestComps();
    const mounted = await mountComp(TabbedContainerComp, {
      ...twoOptionValue("tabs"),
      selectedTabKey: "gone",
    } as any);
    const comp = mounted.comp() as any;
    expect(comp.realSimpleContainer() === comp.children.containers.children["0"]).toBe(true);
  });
});
