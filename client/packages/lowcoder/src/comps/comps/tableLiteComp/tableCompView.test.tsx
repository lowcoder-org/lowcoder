import { screen, waitFor, within } from "@testing-library/react";
import copy from "copy-to-clipboard";
import { changeChildAction } from "lowcoder-core";
import { setupUser } from "test/user.test.helpers";
import { saveDataAsFile } from "util/fileUtils";
import { bodyRows, col, headerTitles, mountTable, PEOPLE, RenderedTable } from "./tableLite.test.helpers";
jest.mock("copy-to-clipboard");
jest.mock("util/fileUtils", () => ({ ...jest.requireActual("util/fileUtils"), saveDataAsFile: jest.fn() }));

/** The `onEvent` DSL value subscribing to the named events: each handler copies the name of its event when it fires. */
const recordedEvents = (...names: string[]) =>
  names.map((name) => ({ name, handler: { compType: "copyToClipboard", comp: { value: name } } }));
const firedEvents = () => (copy as unknown as jest.Mock).mock.calls.map((args) => args[0] as string);

// the data of the tests that list columns by hand: a key without a column makes the table add the column
const ID_NAME = JSON.stringify(PEOPLE.map(({ id, name }) => ({ id, name })));

// A cold mount plus a dropdown round trip exceeds the default 5 s under a full parallel run.
const FILTER_TEST_TIMEOUT_MS = 20000;

describe("rows and header", () => {
  test("shows a header cell per visible column and a row per record", async () => {
    const t = await mountTable({ columns: [col("id"), col("name", { title: "Full name" }), col("team", { hide: true })] });
    expect(headerTitles(t.view.container)).toEqual(["id", "Full name"]);
    expect(bodyRows(t.view.container)).toEqual([["1", "Alice"], ["2", "Bob"], ["3", "Carol"], ["4", "Dan"], ["5", "Eve"]]);
  });

  test("a column without a title shows an empty header cell", async () => {
    const t = await mountTable({ data: ID_NAME, columns: [col("id"), col("name", { showTitle: false })] });
    expect(headerTitles(t.view.container)).toEqual(["id", ""]);
  });

  test("hideHeader removes the header row from the view", async () => {
    const t = await mountTable({ hideHeader: true });
    expect(t.view.container.querySelector("thead")).toBeNull();
    expect(bodyRows(t.view.container)).toHaveLength(5);
  });

  test("a table without visible columns says so, with the toolbar below or above it", async () => {
    const ONLY_HIDDEN = { data: JSON.stringify([{ id: 1 }]), columns: [col("id", { hide: true })] };
    const below = await mountTable({ ...ONLY_HIDDEN, toolbar: { position: "below" } });
    expect(below.view.container.textContent).toContain("No Columns");
    expect(below.view.container.querySelector(".ant-pagination")).not.toBeNull();
    below.view.unmount();
    const hidden = await mountTable({ ...ONLY_HIDDEN, toolbar: { position: "above" }, hideToolbar: true });
    expect(hidden.view.container.textContent).toContain("No Columns");
    expect(hidden.view.container.querySelector(".ant-pagination")).toBeNull();
  });

  test("a table flagged hidden is still drawn in the editor", async () => {
    const hidden = await mountTable({ hidden: "true" });
    expect((hidden.comp() as any).children.hidden.getView()).toBe(true);
    expect(bodyRows(hidden.view.container)).toHaveLength(5);
  });

  test("className and data-testid reach the wrapper, in the empty table as well", async () => {
    const t = await mountTable({ className: "my-table", dataTestId: "people" });
    const wrapper = t.view.container.querySelector('[data-testid="people"]') as HTMLElement;
    expect(wrapper).not.toBeNull();
    expect(wrapper.classList.contains("my-table")).toBe(true);
    t.view.unmount();
    const empty = await mountTable({ className: "empty-table", dataTestId: "none", columns: [col("id", { hide: true })] });
    expect(empty.view.container.querySelector('[data-testid="none"].empty-table')).not.toBeNull();
  });

  test("a column with a cell tooltip shows the cell as before", async () => {
    const t = await mountTable({ data: ID_NAME, columns: [col("id"), col("name", { cellTooltip: "{{currentCell}} is here" })] });
    expect(bodyRows(t.view.container)[0]).toEqual(["1", "Alice"]);
  });
});

describe("loading", () => {
  test("the loading setting replaces every cell by a skeleton", async () => {
    const t = await mountTable({ loading: "true" });
    expect(t.view.container.querySelectorAll("td .ant-skeleton").length).toBe(15);
    expect(bodyRows(t.view.container)[0]).toEqual(["", "", ""]);
  });

  test("a table that is not loading shows its values", async () => {
    const t = await mountTable({ loading: "false" });
    expect(t.view.container.querySelector(".ant-skeleton")).toBeNull();
  });
});

describe("pagination", () => {
  test("shows the rows of the current page only and moves to another page from the toolbar", async () => {
    const user = setupUser();
    const t = await mountTable({ pagination: { pageSize: "2" }, onEvent: recordedEvents("pageChange") });
    expect(bodyRows(t.view.container)).toEqual([["1", "Alice", "red"], ["2", "Bob", "blue"]]);
    await user.click(screen.getByTitle("2"));
    await waitFor(() => expect(t.values().pageNo).toBe(2));
    await t.settle();
    expect(bodyRows(t.view.container)).toEqual([["3", "Carol", "red"], ["4", "Dan", "blue"]]);
    await user.click(screen.getByTitle("3"));
    await t.settle();
    expect(bodyRows(t.view.container)).toEqual([["5", "Eve", "red"]]);
    expect(firedEvents()).toEqual(["pageChange", "pageChange"]);
  });

  test("a page past the last one falls back to the first page", async () => {
    const t = await mountTable({ pagination: { pageSize: "2", pageNo: 9 } });
    expect(bodyRows(t.view.container)[0][1]).toBe("Alice");
    expect(t.view.container.querySelector(".ant-pagination-item-active")?.textContent).toBe("1");
  });

  test("a given total drives the page count while the rows stay as they are (server side paging)", async () => {
    const t = await mountTable({ pagination: { pageSize: "10", total: "100" } });
    expect(bodyRows(t.view.container)).toHaveLength(5);
    const lastPage = Array.from(t.view.container.querySelectorAll(".ant-pagination-item")).pop();
    expect(lastPage?.getAttribute("title")).toBe("10");
  });

  test("the size changer changes the number of rows and fires pageSizeChange", async () => {
    const user = setupUser();
    const t = await mountTable({
      pagination: { showSizeChanger: true, pageSizeOptions: "[2, 4]", changeablePageSize: 2 },
      onEvent: recordedEvents("pageSizeChange", "pageChange"),
    });
    expect(bodyRows(t.view.container)).toHaveLength(2);
    await user.click(t.view.container.querySelector(".ant-pagination-options .ant-select-selector") as HTMLElement);
    const option = await waitFor(() => {
      const found = Array.from(document.querySelectorAll<HTMLElement>(".ant-select-item-option")).find((o) => o.textContent === "4 / page");
      if (!found) throw new Error("no option");
      return found;
    });
    await user.click(option);
    await t.settle();
    expect(bodyRows(t.view.container)).toHaveLength(4);
    expect(firedEvents()).toContain("pageSizeChange");
    expect(t.values().pageSize).toBe(4);
  });
});

describe("sorting", () => {
  const SORTABLE = [col("id"), col("name", { sortable: true }), col("team")];

  test("clicking a sortable header sorts ascending, then descending, then clears, and fires sortChange", async () => {
    const user = setupUser();
    const t = await mountTable({ columns: SORTABLE, onEvent: recordedEvents("sortChange") });
    const header = () => within(t.view.container.querySelector("thead") as HTMLElement).getByText("name");
    await user.click(header());
    await t.settle();
    expect(t.values().sortColumns).toEqual([{ column: "name", desc: false }]);
    await user.click(header());
    await t.settle();
    expect(t.values().sortColumns).toEqual([{ column: "name", desc: true }]);
    expect(bodyRows(t.view.container).map((r) => r[1])).toEqual(["Eve", "Dan", "Carol", "Bob", "Alice"]);
    await user.click(header());
    await t.settle();
    expect(t.values().sortColumns).toEqual([]);
    expect(firedEvents()).toEqual(["sortChange", "sortChange", "sortChange"]);
  });

  test("a column that is not sortable has no sorter", async () => {
    const t = await mountTable({ columns: SORTABLE });
    expect(t.view.container.querySelectorAll("th.ant-table-column-has-sorters")).toHaveLength(1);
  });

  test("a date column sorts by time, not by text", async () => {
    const user = setupUser();
    // shown as DD/MM/YYYY the texts sort as 01/05, 01/12, 15/10: only a comparator by time gives May, October, December
    const data = [{ d: "2021-12-01" }, { d: "2021-05-01" }, { d: "2021-10-15" }];
    const t = await mountTable({
      data: JSON.stringify(data),
      columns: [col("d", { sortable: true, render: { compType: "date", comp: { text: "{{currentCell}}", format: "DD/MM/YYYY" } } })],
    });
    await user.click(within(t.view.container.querySelector("thead") as HTMLElement).getByText("d"));
    await t.settle();
    expect(bodyRows(t.view.container).map((r) => r[0])).toEqual(["01/05/2021", "15/10/2021", "01/12/2021"]);
  });
});

describe("header filters", () => {
  async function openFilter(t: RenderedTable, user: ReturnType<typeof setupUser>) {
    await user.click(t.view.container.querySelector(".ant-table-filter-trigger") as HTMLElement);
    return waitFor(() => {
      const found = document.querySelector<HTMLElement>(".ant-table-filter-dropdown");
      if (!found) throw new Error("no filter dropdown");
      return found;
    });
  }
  const optionsOf = (dropdown: HTMLElement) => Array.from(dropdown.querySelectorAll(".ant-tree-title")).map((o) => o.textContent);
  const FILTERABLE = {
    data: JSON.stringify(PEOPLE.map(({ id, team }) => ({ id, team }))),
    columns: [col("id"), col("team", { filterable: true })],
  };

  test("a filterable column offers its values, and choosing one filters the rows and fires filterChange", async () => {
    const user = setupUser();
    const t = await mountTable({ ...FILTERABLE, onEvent: recordedEvents("filterChange") });
    const dropdown = await openFilter(t, user);
    expect(optionsOf(dropdown)).toEqual(["red", "blue"]);
    await user.click(within(dropdown).getByText("red"));
    await user.click(within(dropdown).getByText("OK"));
    await t.settle();
    expect(t.table().children.headerFilters.getView()).toEqual({ team: ["red"] });
    expect(bodyRows(t.view.container)).toEqual([["1", "red"], ["3", "red"], ["5", "red"]]);
    expect(firedEvents()).toContain("filterChange");
  });

  test("a filter that is set filters the rows and is selected in the dropdown; reset and OK clear it", async () => {
    const user = setupUser();
    const t = await mountTable({ ...FILTERABLE, headerFilters: { team: ["blue"] }, onEvent: recordedEvents("filterChange") });
    expect(bodyRows(t.view.container)).toEqual([["2", "blue"], ["4", "blue"]]);
    const dropdown = await openFilter(t, user);
    expect(within(dropdown).getAllByRole("checkbox").some((box) => (box as HTMLInputElement).checked)).toBe(true);
    await user.click(within(dropdown).getByText("Reset"));
    await user.click(within(dropdown).getByText("OK"));
    await t.settle();
    expect(t.table().children.headerFilters.getView()).toEqual({});
    expect(bodyRows(t.view.container)).toHaveLength(5);
    expect(firedEvents()).toContain("filterChange");
  }, FILTER_TEST_TIMEOUT_MS);

  // COV-DEF-280: the values on offer come from the rows that are left after filtering (plans/coverage-defects.md)
  describe("the dropdown of a column that is filtered", () => {
    let offered: string[] = [];
    let rowsLeft: string[][] = [];
    beforeEach(async () => {
      const user = setupUser();
      const t = await mountTable({ ...FILTERABLE, headerFilters: { team: ["blue"] } });
      rowsLeft = bodyRows(t.view.container);
      offered = optionsOf(await openFilter(t, user));
    });

    test("offers the values of the rows that are left (precondition)", () => {
      expect(rowsLeft).toEqual([["2", "blue"], ["4", "blue"]]);
      expect(offered).toContain("blue");
    });

    it.failing("COV-DEF-280 still offers every value of the column", () => {
      expect(offered).toEqual(["red", "blue"]);
    });
  });
});

describe("dynamic columns", () => {
  test("only the configured columns are drawn, in the configured order", async () => {
    const t = await mountTable({ dynamicColumn: true, dynamicColumnConfig: '["team", "id"]' });
    expect(headerTitles(t.view.container)).toEqual(["team", "id"]);
  });
});

describe("the view follows the model", () => {
  test("a column added or data changed from outside shows after the update", async () => {
    const t = await mountTable();
    t.dispatch(changeChildAction("data", JSON.stringify([{ id: 9, name: "Zed", team: "green" }]), false));
    await t.settle();
    await waitFor(() => expect(bodyRows(t.view.container)).toEqual([["9", "Zed", "green"]]));
  });
});
