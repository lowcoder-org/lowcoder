import { trans } from "i18n";
import { NameGenerator } from "comps/utils/nameGenerator";
import { renderPropertyView } from "test/compHarness.test.helpers";
import { presentTexts } from "comps/comps/containerComp/containerFixtures.test.helpers";
import { GridComp, defaultGridData } from "./gridComp";
import { ListViewComp, defaultListViewData } from "./listViewComp";

const LABELS = {
  data: trans("listView.dataDesc"),
  columns: trans("listView.noOfColumns"),
  indexName: trans("listView.itemIndexName"),
  pagination: trans("prop.pagination"),
  sorting: trans("listView.enableSorting"),
  gridCells: trans("prop.horizontalGridCells"),
  verticalScroll: trans("prop.showVerticalScrollbar"),
  horizontalScroll: trans("prop.showHorizontalScrollbar"),
  horizontal: trans("prop.horizontal"),
  minWidth: trans("prop.minHorizontalWidth"),
};
const probe = () => presentTexts(LABELS);

describe("list view property view", () => {
  it.each([
    ["logic", { data: true, indexName: true, pagination: true, sorting: true, gridCells: false, horizontal: false }],
    ["layout", { data: true, indexName: true, pagination: false, sorting: false, gridCells: true, horizontal: true }],
    ["both", { data: true, indexName: true, pagination: true, sorting: true, gridCells: true, horizontal: true }],
  ] as const)("in %s mode it shows the controls of that mode", async (editorModeStatus, expected) => {
    await renderPropertyView(ListViewComp, {} as any, { editorModeStatus });
    console.log(`[listView] mode ${editorModeStatus}: ${JSON.stringify(probe())}`);
    expect(probe()).toMatchObject(expected);
  });

  it("has no column setting, which belongs to the grid", async () => {
    await renderPropertyView(ListViewComp, {} as any, { editorModeStatus: "both" });
    expect(probe().columns).toBe(false);
  });

  it("offers the vertical scrollbar only for a vertical list with a fixed height", async () => {
    const fixed = await renderPropertyView(ListViewComp, { autoHeight: "fixed" } as any, { editorModeStatus: "layout" });
    expect(probe()).toMatchObject({ verticalScroll: true, horizontalScroll: false, minWidth: false });
    fixed.view.unmount();
    await renderPropertyView(ListViewComp, { autoHeight: "auto" } as any, { editorModeStatus: "layout" });
    expect(probe().verticalScroll).toBe(false);
  });

  it("a horizontal list offers the horizontal scrollbar and the minimum width instead", async () => {
    await renderPropertyView(ListViewComp, { autoHeight: "fixed", horizontal: true } as any, { editorModeStatus: "layout" });
    expect(probe()).toMatchObject({ verticalScroll: false, horizontalScroll: true, minWidth: true });
  });
});

describe("grid property view", () => {
  it("shows the number of columns, which the list view does not have", async () => {
    await renderPropertyView(GridComp, {} as any, { editorModeStatus: "logic" });
    expect(probe()).toMatchObject({ data: true, columns: true, indexName: true });
  });
});

describe("default data", () => {
  // the row comps are keyed by random keys (an all-digit key sorts first in Object.values), so look them up by compType, never by position
  const images = (data: any) => Object.values(data.container.items) as any[];
  const ofType = (data: any, compType: string) => images(data).find((item) => item.compType === compType);

  it("the list view: three movies, and an image, a link and a rating bound to the current item", () => {
    const data = defaultListViewData("listView1", new NameGenerator()) as any;
    expect(JSON.parse(data.noOfRows)).toHaveLength(3);
    expect(images(data).map((item) => [item.compType, item.name]).sort()).toEqual([
      ["image", "image1"],
      ["link", "link1"],
      ["rating", "rating1"],
    ]);
    expect(ofType(data, "image").comp.src).toBe("{{currentItem.cover}}");
    expect(ofType(data, "link").comp.text).toBe("{{i+1}}. {{currentItem.title}}");
    expect(data.noOfColumns).toBeUndefined();
  });

  it("the grid: six movies in three columns, with the same kinds of comps", () => {
    const data = defaultGridData("grid1", new NameGenerator()) as any;
    expect(JSON.parse(data.noOfRows)).toHaveLength(6);
    expect(data.noOfColumns).toBe("3");
    expect(images(data).map((item) => item.compType).sort()).toEqual(["image", "link", "rating"]);
    expect(ofType(data, "rating").comp.value).toBe("{{currentItem.rate / 2}}");
  });

  it("the layout of each default row has an item for every comp, keyed like the comps", () => {
    const data = defaultListViewData("listView1", new NameGenerator()) as any;
    expect(Object.keys(data.container.layout).sort()).toEqual(Object.keys(data.container.items).sort());
    Object.entries(data.container.layout).forEach(([key, item]: [string, any]) => expect(item.i).toBe(key));
  });
});
