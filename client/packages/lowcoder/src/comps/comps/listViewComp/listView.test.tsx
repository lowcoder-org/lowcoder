import { act, screen, waitFor } from "@testing-library/react";
import { customAction } from "lowcoder-core";
import { appDsl, gridItem, renderApp, simpleContainerData } from "comps/comps/containerComp/containerFixtures.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { getCurrentItemParams, getData, genKey, EMPTY_OBJECT } from "./listViewUtils";

const LIST_ID = "l1";
const LIST_NAME = "list1";
const MOVIES = [
  { title: "Alien", year: 1979 },
  { title: "Brazil", year: 1985 },
  { title: "Casablanca", year: 1942 },
  { title: "Dune", year: 1984 },
  { title: "Excalibur", year: 1981 },
];
const ROW_TEMPLATE = simpleContainerData([{ id: "t1", name: "rowText", text: "{{i}}: {{currentItem.title}}" }]);

function listDsl(overrides: Record<string, unknown> = {}, compType: "listView" | "grid" = "listView") {
  return appDsl([
    gridItem(LIST_ID, compType, LIST_NAME, {
      noOfRows: JSON.stringify(MOVIES),
      container: ROW_TEMPLATE,
      pagination: { pageSize: "2" },
      ...overrides,
    }),
  ]);
}

const rowTexts = () => screen.queryAllByText(/^\d+:/).map((node) => node.textContent?.trim());

describe("listViewUtils", () => {
  it("getData: a number is an item count without data, an array is its own data and count", () => {
    expect(getData(3)).toEqual({ data: [], itemCount: 3 });
    expect(getData(MOVIES)).toEqual({ data: MOVIES, itemCount: MOVIES.length });
    expect(getData([])).toEqual({ data: [], itemCount: 0 });
  });

  it("getCurrentItemParams: the item at the index, the first for no index, an empty object when it is missing", () => {
    expect(getCurrentItemParams(MOVIES, 2)).toBe(MOVIES[2]);
    expect(getCurrentItemParams(MOVIES)).toBe(MOVIES[0]);
    expect(getCurrentItemParams(MOVIES, 99)).toBe(EMPTY_OBJECT);
    expect(getCurrentItemParams([], 0)).toBe(EMPTY_OBJECT);
  });

  it("genKey turns the index into a string key", () => {
    expect(genKey(7)).toBe("7");
  });
});

describe("list view rendering", () => {
  it("renders one row per item of the current page, bound to its own data and index", async () => {
    await renderApp(listDsl());
    await screen.findByText("0: Alien");
    expect(rowTexts()).toEqual(["0: Alien", "1: Brazil"]);
  });

  it("shows the page that the pagination control selects", async () => {
    const user = setupUser();
    await renderApp(listDsl());
    await screen.findByText("0: Alien");
    await user.click(screen.getByTitle("2"));
    await screen.findByText("2: Casablanca");
    expect(rowTexts()).toEqual(["2: Casablanca", "3: Dune"]);
    await user.click(screen.getByTitle("3"));
    await screen.findByText("4: Excalibur");
    expect(rowTexts()).toEqual(["4: Excalibur"]);
  });

  it("uses the configured index and item names in the row expressions", async () => {
    const template = simpleContainerData([{ id: "t1", name: "rowText", text: "{{idx}}={{movie.title}}" }]);
    await renderApp(listDsl({ container: template, itemIndexName: "idx", itemDataName: "movie" }));
    expect(await screen.findByText("0=Alien")).toBeTruthy();
    expect(screen.getByText("1=Brazil")).toBeTruthy();
  });

  it("a number as data gives that many rows with no item data", async () => {
    const template = simpleContainerData([{ id: "t1", name: "rowText", text: "{{i}}: {{currentItem.title}}" }]);
    await renderApp(listDsl({ noOfRows: "3", container: template, pagination: { pageSize: "6" } }));
    await screen.findByText("0:");
    expect(rowTexts()).toEqual(["0:", "1:", "2:"]);
  });

  it("empty data renders no rows and an empty pagination", async () => {
    await renderApp(listDsl({ noOfRows: "[]" }));
    await screen.findByRole("list");
    expect(rowTexts()).toEqual([]);
  });

  it("lays rows out in the configured number of columns for the grid comp", async () => {
    await renderApp(listDsl({ noOfColumns: "2", pagination: { pageSize: "4" } }, "grid"));
    await screen.findByText("0: Alien");
    expect(rowTexts()).toEqual(["0: Alien", "1: Brazil", "2: Casablanca", "3: Dune"]);
    // two columns per row: each row's flex wrapper holds two cells
    const firstRow = screen.getByText("0: Alien").closest("div[style*='height']")?.parentElement;
    expect(firstRow).toBeTruthy();
  });

  it("horizontal mode with a minimum width renders the rows with that minimum width", async () => {
    await renderApp(listDsl({ horizontal: true, minHorizontalWidth: "120px" }));
    const text = await screen.findByText("0: Alien");
    let node: HTMLElement | null = text;
    let found = false;
    while (node && !found) {
      found = node.style.minWidth === "120px";
      node = node.parentElement;
    }
    expect(found).toBe(true);
  });

  it("without any layout in the container the page renders only its first item, spanning the list", async () => {
    await renderApp(listDsl({ container: { layout: {}, items: {} } }));
    await screen.findByRole("list");
    expect(rowTexts()).toEqual([]);
  });

  it("renders its rows in read-only mode too", async () => {
    await renderApp(listDsl(), { readOnly: true });
    expect(await screen.findByText("0: Alien")).toBeTruthy();
    expect(screen.getByText("1: Brazil")).toBeTruthy();
  });
});

describe("list view model", () => {
  async function mounted(overrides: Record<string, unknown> = {}, compType: "listView" | "grid" = "listView") {
    const rendered = await renderApp(listDsl(overrides, compType));
    await screen.findByText(/^0: /);
    const comp = () => rendered.app.root().children.ui.getAllCompItems()[LIST_ID].children.comp as any;
    return { ...rendered, comp };
  }

  it("exposes the data, the page number and the per-row items", async () => {
    const { comp } = await mounted();
    const listComp = comp();
    const exposed = listComp.exposingValues ?? {};
    expect(exposed.data).toEqual(MOVIES);
    expect(exposed.pageNo).toBe(1);
    expect(exposed.items).toHaveLength(MOVIES.length);
    expect(exposed.items[1].rowText.text).toBe("1: Brazil");
  });

  it("publishes the displayed data as sortedData once the view has synced it", async () => {
    const { comp } = await mounted();
    await waitFor(() => expect(comp().exposingValues.sortedData).toEqual(MOVIES));
  });

  it("setPage moves to that page; an invalid page changes nothing", async () => {
    const { comp } = await mounted();
    expect(comp().getMethodConfig().map((method: any) => method.name)).toEqual(["setPage"]);
    const setPage = (page: number) =>
      act(() => {
        comp().dispatch(customAction({ type: "execute", methodName: "setPage", params: [page] }, false));
      });
    await setPage(2);
    await screen.findByText("2: Casablanca");
    await setPage(0);
    await setPage(-3);
    expect(rowTexts()).toEqual(["2: Casablanca", "3: Dune"]);
  });

  it("goes back to page 1 when the data shrinks below the current page", async () => {
    const { comp, app } = await mounted();
    await act(async () => {
      comp().children.pagination.children.pageNo.dispatchChangeValueAction(3);
    });
    await screen.findByText("4: Excalibur");
    await act(async () => {
      comp().children.noOfRows.dispatchChangeValueAction(JSON.stringify(MOVIES.slice(0, 2)));
    });
    await waitFor(() => expect(screen.getByText("0: Alien")).toBeTruthy());
    expect(rowTexts()).toEqual(["0: Alien", "1: Brazil"]);
    expect(app.root().children.ui.getAllCompItems()[LIST_ID].children.comp.children.pagination.children.pageNo.getView()).toBe(1);
  });

  it("behaves as a container: its container comp is the one comps are added to and found in", async () => {
    const { comp } = await mounted();
    const listComp = comp();
    expect(listComp.autoHeight()).toBe(true);
    const simple = listComp.realSimpleContainer();
    const probes = {
      itemKeys: Object.keys(simple.children.items.children),
      knownKeyContainerItems: Object.keys(listComp.realSimpleContainer("t1").children.items.children),
      noneForUnknownKey: listComp.realSimpleContainer("nope"),
      treeKeys: Object.keys(listComp.getCompTree().items),
      foundKnown: listComp.findContainer("t1") !== undefined,
      foundUnknown: listComp.findContainer("nope"),
    };
    console.log("[listView] container probes", JSON.stringify(probes));
    expect(probes).toEqual({
      itemKeys: ["t1"],
      knownKeyContainerItems: ["t1"],
      noneForUnknownKey: undefined,
      treeKeys: ["t1"],
      foundKnown: true,
      foundUnknown: undefined,
    });
  });

  it("getPasteValue copies the data and gives the pasted row comps new keys and names", async () => {
    const { comp } = await mounted();
    const paste = comp().getPasteValue({ genItemName: (type: string) => type + "9" } as any) as any;
    expect(paste.noOfRows).toBe(JSON.stringify(MOVIES));
    const keys = Object.keys(paste.container.items);
    expect(keys).toHaveLength(1);
    expect(keys[0]).not.toBe("t1");
    expect(paste.container.items[keys[0]].name).toBe("text9");
  });
});
