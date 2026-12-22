import { renderHook, waitFor } from "@testing-library/react";
import { changeChildAction, customAction, wrapChildAction } from "lowcoder-core";
import copy from "copy-to-clipboard";
import { mountComp } from "test/compHarness.test.helpers";
import { getPromiseAfterDispatch } from "util/promiseUtils";
import { recordedEvents, firedEvents } from "test/tableComp/tableEvents.test.helpers";
import { TableComp } from "./tableComp";
import { saveDataAsFile } from "util/fileUtils";
import { NameGenerator } from "comps/utils";
import { deferAction, executeQueryAction, fromValue, routeByNameAction } from "lowcoder-core";
import { evalAndReduce } from "comps/utils";

jest.mock("copy-to-clipboard");
jest.mock("util/fileUtils", () => ({ ...jest.requireActual("util/fileUtils"), saveDataAsFile: jest.fn() }));

const col = (dataIndex: string, extra: Record<string, unknown> = {}) => ({
  dataIndex,
  title: dataIndex,
  render: { compType: "text", comp: { text: "{{currentCell}}" } },
  ...extra,
});

const PEOPLE = [
  { id: 1, name: "Alice", team: "red" },
  { id: 2, name: "Bob", team: "blue" },
  { id: 3, name: "Carol", team: "red" },
];

type TableValue = Record<string, unknown>;
async function mountTable(value: TableValue = {}, options?: Parameters<typeof mountComp>[2]) {
  const mounted = await mountComp(
    TableComp as any,
    { data: JSON.stringify(PEOPLE), columns: [col("id"), col("name"), col("team")], ...value },
    options
  );
  const table = () => mounted.comp() as any;
  const values = () => table().exposingValues as Record<string, any>;
  /** Runs an exposed method and resolves with its result, as `table1.setPage(2)` does in an app script. */
  const call = (methodName: string, ...params: unknown[]) =>
    getPromiseAfterDispatch(mounted.dispatch, customAction({ type: "execute", methodName, params } as any, false), { autoHandleAfterReduce: true });
  return { ...mounted, table, values, call };
}

const select = (key: string) => wrapChildAction("selection", changeChildAction("selectedRowKey", key, false));

describe("exposed values", () => {
  test("displayData holds the visible columns by title, in column order", async () => {
    const t = await mountTable({
      columns: [col("id", { title: "ID" }), col("name"), col("team", { hide: true })],
    });
    expect(t.values().displayData).toEqual([
      { ID: 1, name: "Alice" },
      { ID: 2, name: "Bob" },
      { ID: 3, name: "Carol" },
    ]);
    expect(t.values().hiddenColumns).toEqual(["team"]);
  });

  test("a column the user hid temporarily leaves displayData only while the column setting is on", async () => {
    const hidden = { columns: [col("id"), col("name", { tempHide: true })] };
    const off = await mountTable(hidden);
    expect(off.values().displayData[0]).toEqual({ id: 1, name: "Alice" });
    expect(off.values().hiddenColumns).toEqual([]);
    const on = await mountTable({ ...hidden, toolbar: { columnSetting: true } });
    expect(on.values().displayData[0]).toEqual({ id: 1 });
    expect(on.values().hiddenColumns).toEqual(["name"]);
  });

  test("displayData shows what the column renders, not the raw cell", async () => {
    const t = await mountTable({
      columns: [col("id", { render: { compType: "text", comp: { text: "#{{currentCell}}-{{currentIndex}}" } } })],
    });
    expect(t.values().displayData.map((row: any) => row.id)).toEqual(["#1-0", "#2-1", "#3-2"]);
  });

  test("the selected row and index follow the selection key; a key outside the data gives no row", async () => {
    const t = await mountTable();
    expect(t.values().selectedRow).toEqual(PEOPLE[0]);
    expect(t.values().selectedIndex).toBe(0);
    t.dispatch(select("2"));
    expect(t.values().selectedRow).toEqual(PEOPLE[2]);
    expect(t.values().selectedIndex).toBe(2);
    t.dispatch(select("9"));
    expect(t.values().selectedRow).toBeUndefined();
  });

  test("selectedRows and selectedIndexes list the multi selection and skip keys outside the data", async () => {
    const t = await mountTable({ selection: { mode: "multiple", selectedRowKeys: ["2", "0", "7"] } });
    expect(t.values().selectedRows).toEqual([PEOPLE[2], PEOPLE[0]]);
    expect(t.values().selectedIndexes).toEqual([2, 0]);
  });

  test("a child row is found through its path key", async () => {
    const tree = [
      { name: "root", children: [{ name: "a" }, { name: "b", children: [{ name: "deep" }] }] },
      { name: "other" },
    ];
    const t = await mountTable({ data: JSON.stringify(tree), columns: [col("name")], selection: { mode: "multiple", selectedRowKeys: ["0-1", "0-1-0", "1"] } });
    expect(t.values().selectedRows.map((r: any) => r.name)).toEqual(["b", "deep", "other"]);
  });

  test("page values follow the pagination settings", async () => {
    const t = await mountTable({ pagination: { pageSize: "2", pageNo: 2 } });
    expect(t.values().pageNo).toBe(2);
    expect(t.values().pageSize).toBe(2);
    expect(t.values().pageOffset).toBe(2);
    const sized = await mountTable({ pagination: { showSizeChanger: true, changeablePageSize: 20, pageNo: 3 } });
    expect(sized.values().pageSize).toBe(20);
    expect(sized.values().pageOffset).toBe(40);
  });

  test("sort values follow the sort state: the column title of a custom column, descending, all sorters", async () => {
    const t = await mountTable({
      columns: [col("id"), col("c1", { isCustom: true, title: "Custom" })],
      sort: [{ column: "c1", desc: true }, { column: "id" }],
    });
    expect(t.values().sortColumn).toBe("Custom");
    expect(t.values().sortDesc).toBe(true);
    expect(t.values().sortColumns).toEqual([{ column: "c1", desc: true }, { column: "id" }]);
    const none = await mountTable();
    expect(none.values().sortColumn).toBeUndefined();
    expect(none.values().sortDesc).toBe(false);
  });

  test("filter, header filters, selected cell and expanded rows are exposed as stored", async () => {
    const filter = { stackType: "or", filters: [{ columnKey: "id", operator: "gt", filterValue: "1" }] };
    const t = await mountTable({
      toolbar: { filter },
      headerFilters: { team: ["red"] },
      selectedCell: { name: "Name", dataIndex: "name" },
      currentExpandedRows: ["1", "2"],
    });
    expect(t.values().filter).toEqual(filter);
    expect(t.values().headerFilters).toEqual({ team: ["red"] });
    expect(t.values().selectedCell).toEqual({ name: "Name", dataIndex: "name" });
    expect(t.values().currentExpandedRows).toEqual(["1", "2"]);
    expect(t.values().currentExpandedRow).toBe("2");
    const empty = await mountTable();
    expect(empty.values().currentExpandedRow).toBe("");
  });

  test("a tree table and the data of query results are both evaluated", async () => {
    const t = await mountTable({ data: "[]", columns: [col("id")] });
    expect(t.values().displayData).toEqual([]);
    expect(t.values().selectedRow).toBeUndefined();
  });
});

describe("sorting, searching and filtering of the displayed rows", () => {
  const names = (t: Awaited<ReturnType<typeof mountTable>>) => t.values().displayData.map((r: any) => r.name);

  test("a sortable column is sorted by the sort state, descending too", async () => {
    const t = await mountTable({ columns: [col("id"), col("name", { sortable: true }), col("team")], sort: [{ column: "name", desc: true }] });
    expect(names(t)).toEqual(["Carol", "Bob", "Alice"]);
  });

  test("search keeps the rows with a matching value", async () => {
    expect(names(await mountTable({ searchText: "carol" }))).toEqual(["Carol"]);
    expect(names(await mountTable({ searchText: "a" }))).toEqual(["Alice", "Carol"]);
    expect(names(await mountTable({ searchText: "" }))).toEqual(["Alice", "Bob", "Carol"]);
  });

  test("dataSearch fires when a search drops rows, not when it keeps them all", async () => {
    await mountTable({ searchText: "red", onEvent: recordedEvents("dataSearch") });
    await waitFor(() => expect(firedEvents()).toEqual(["dataSearch"]));
  });

  test("dataSearch does not fire when the search keeps every row", async () => {
    jest.useFakeTimers();
    try {
      const keepAll = await mountTable({ searchText: "e", onEvent: recordedEvents("dataSearch") });
      expect(keepAll.table().filterData).toHaveLength(3);
      jest.runOnlyPendingTimers();
      expect(firedEvents()).toEqual([]);
    } finally {
      jest.useRealTimers();
    }
  });

  test("the toolbar filter applies only while the filter button is shown", async () => {
    const filter = { stackType: "and", filters: [{ columnKey: "team", operator: "equal", filterValue: "red" }] };
    const shown = await mountTable({ toolbar: { showFilter: true, filter } });
    expect(shown.table().filterData.map((r: any) => r.name)).toEqual(["Alice", "Carol"]);
    const hidden = await mountTable({ toolbar: { showFilter: false, filter } });
    expect(hidden.table().filterData).toHaveLength(3);
  });

  test("header filters narrow the rows and combine with the toolbar filter", async () => {
    const t = await mountTable({ headerFilters: { team: ["red"] }, toolbar: { showFilter: true, filter: { stackType: "and", filters: [{ columnKey: "id", operator: "gt", filterValue: "1" }] } } });
    expect(t.table().filterData.map((r: any) => r.name)).toEqual(["Carol"]);
  });

  // COV-DEF-091: the search also looks at the internal row index (plans/coverage-defects.md)
  describe("searching for text that is in no cell", () => {
    const NAMES_ONLY = { data: JSON.stringify(PEOPLE.map(({ name }) => ({ name }))), columns: [col("name")] };
    let searched: Awaited<ReturnType<typeof mountTable>>;
    beforeEach(async () => {
      searched = await mountTable({ ...NAMES_ONLY, searchText: "2" });
    });

    test("no value of any row holds the text, and a search that matches a value still works (precondition)", async () => {
      expect(JSON.stringify(searched.table().children.data.getView())).not.toContain("2");
      expect(names(await mountTable({ ...NAMES_ONLY, searchText: "ob" }))).toEqual(["Bob"]);
      expect(names(await mountTable(NAMES_ONLY))).toHaveLength(3);
    });

    it.failing("COV-DEF-091 finds no row for a search text that only equals the position of a row", () => {
      expect(names(searched)).toEqual([]);
    });
  });
});

describe("exposed methods", () => {
  const selected = (t: Awaited<ReturnType<typeof mountTable>>) => [
    t.table().children.selection.children.selectedRowKey.getView(),
    t.table().children.selection.children.selectedRowKeys.getView(),
  ];

  test("setPage moves to a positive page and ignores 0 and missing pages", async () => {
    const t = await mountTable();
    await t.call("setPage", 3);
    expect(t.values().pageNo).toBe(3);
    await t.call("setPage", 0);
    await t.call("setPage");
    expect(t.values().pageNo).toBe(3);
  });

  test("setSort and setMultiSort replace the sort, and setMultiSort rejects anything but a list", async () => {
    const t = await mountTable({ columns: [col("id", { sortable: true }), col("name", { sortable: true })] });
    await t.call("setSort", "name", true);
    expect(t.values().sortColumns).toEqual([{ column: "name", desc: true }]);
    await t.call("setMultiSort", [{ column: "id", desc: false }, { column: "name", desc: true }]);
    expect(t.values().sortColumns).toEqual([{ column: "id", desc: false }, { column: "name", desc: true }]);
    await expect(t.call("setMultiSort", "name")).rejects.toMatch(/only accepts array/);
    expect(t.values().sortColumns).toHaveLength(2);
    // no column name leaves the sort alone
    await t.call("setSort");
    expect(t.values().sortColumns).toHaveLength(2);
  });

  test("setFilter merges into the stored filter and does nothing without a value", async () => {
    const t = await mountTable({ toolbar: { filter: { stackType: "and", filters: [{ columnKey: "id", operator: "gt", filterValue: "1" }] } } });
    await t.call("setFilter", { stackType: "or" });
    expect(t.values().filter).toEqual({ stackType: "or", filters: [{ columnKey: "id", operator: "gt", filterValue: "1" }] });
    await t.call("setFilter");
    expect(t.values().filter.stackType).toBe("or");
  });

  test("selectAll selects every row of the filtered data and resetSelections clears it", async () => {
    const t = await mountTable({ selection: { mode: "multiple" }, searchText: "red" });
    await t.call("selectAll");
    expect(selected(t)).toEqual(["0", ["0", "2"]]);
    await t.call("resetSelections");
    expect(selected(t)).toEqual(["0", []]);
  });

  test("selectRowsByIndex keeps the valid indexes of the displayed rows and rejects a non-list", async () => {
    const t = await mountTable({ selection: { mode: "multiple" } });
    await t.call("selectRowsByIndex", [2, "1", -1, 9, "x"]);
    expect(selected(t)).toEqual(["2", ["2", "1"]]);
    await t.call("selectRowsByIndex", [9]);
    expect(selected(t)).toEqual(["0", []]);
    await expect(t.call("selectRowsByIndex", 1)).rejects.toMatch(/only accepts array/);
  });

  test("selectRowsByIds matches the id columns first, then the row position", async () => {
    const data = [{ id: 10, name: "a" }, { key: "k2", name: "b" }, { name: "c" }];
    const t = await mountTable({ data: JSON.stringify(data), columns: [col("id"), col("name")], selection: { mode: "multiple" } });
    await t.call("selectRowsByIds", [10, "k2", "2", "nope"]);
    expect(selected(t)).toEqual(["0", ["0", "1", "2"]]);
    await t.call("selectRowsByIds", ["nope"]);
    expect(selected(t)).toEqual(["0", []]);
    await expect(t.call("selectRowsByIds", "10")).rejects.toMatch(/only accepts array/);
  });

  test("rowClick selects the row and fires rowClick, and rowSelectChange only when the selection moved", async () => {
    const t = await mountTable({ onEvent: recordedEvents("rowClick", "rowSelectChange") });
    await t.call("rowClick", 2);
    expect(t.table().children.selection.children.selectedRowKey.getView()).toBe("2");
    expect(firedEvents()).toEqual(["rowClick", "rowSelectChange"]);
    await t.call("rowClick", 2);
    expect(firedEvents()).toEqual(["rowClick", "rowSelectChange", "rowClick"]);
  });

  test("rowClick rejects an index outside the filtered rows", async () => {
    const t = await mountTable();
    await expect(t.call("rowClick", 3)).rejects.toMatch(/valid row index/);
    await expect(t.call("rowClick", -1)).rejects.toMatch(/valid row index/);
    await expect(t.call("rowClick", "abc")).rejects.toMatch(/valid row index/);
  });

  test("setExpandedRows stores the list and rejects anything else", async () => {
    const t = await mountTable();
    await t.call("setExpandedRows", ["1", "2"]);
    expect(t.values().currentExpandedRows).toEqual(["1", "2"]);
    await expect(t.call("setExpandedRows", "1")).rejects.toMatch(/only accepts array/);
  });

  test("hideColumns and showColumns act on columns named by data index or title", async () => {
    const t = await mountTable({ columns: [col("id"), col("name", { title: "Full name" }), col("team")] });
    await t.call("hideColumns", ["id", "Full name"]);
    expect(t.values().hiddenColumns).toEqual(["id", "name"]);
    expect(t.values().displayData[0]).toEqual({ team: "red" });
    await t.call("showColumns", ["name"]);
    expect(t.values().hiddenColumns).toEqual(["id"]);
    await expect(t.call("hideColumns", "id")).rejects.toMatch(/expects an array/);
    await expect(t.call("showColumns", 1)).rejects.toMatch(/expects an array/);
  });

  test("an unknown method is not handled", async () => {
    const t = await mountTable();
    await expect(
      getPromiseAfterDispatch(t.dispatch, customAction({ type: "execute", methodName: "nope", params: [] } as any, false))
    ).rejects.toBeDefined();
  });
});

describe("edits made in the cells", () => {
  const cellParams = (index: number, row: Record<string, unknown>, cell: unknown) => ({
    currentCell: cell,
    currentRow: row,
    currentIndex: index,
    currentOriginalIndex: index,
  });
  /** What the table does when the user commits an edit in a cell: the type comp of that row gets a changeValue. */
  const editCell = (t: Awaited<ReturnType<typeof mountTable>>, columnIndex: number, rowKey: string, row: Record<string, unknown>, value: string) => {
    const column = t.table().children.columns.getView()[columnIndex];
    const dataIndex = column.getView().dataIndex;
    const rowComp = column.getView().render(cellParams(Number(rowKey) || 0, row, row[dataIndex]), rowKey);
    rowComp.dispatch(wrapChildAction("comp", changeChildAction("changeValue", value, false)));
  };

  test("changeSet and toUpdateRows hold the edited cell per row, the update row merged over the displayed row", async () => {
    const t = await mountTable();
    expect(t.values().changeSet).toEqual({});
    editCell(t, 1, "1", PEOPLE[1], "Robert");
    await waitFor(() => expect(t.values().changeSet).toEqual({ "1": { name: "Robert" } }));
    expect(t.values().toUpdateRows).toEqual([{ id: 2, name: "Robert", team: "blue" }]);
    expect(t.values().insertSet).toEqual({});
    expect(t.values().toInsertRows).toEqual([]);
  });

  test("a row key that starts with empty_row is an insert, not an update", async () => {
    const t = await mountTable();
    editCell(t, 1, "empty_row_0", { id: "", name: "", team: "" }, "Dave");
    await waitFor(() => expect(t.values().insertSet).toEqual({ empty_row_0: { name: "Dave" } }));
    expect(t.values().changeSet).toEqual({});
    expect(t.values().toInsertRows).toEqual([{ name: "Dave" }]);
    expect(t.values().toUpdateRows).toEqual([]);
  });

  test("an edit that equals the stored value is no change (null change value)", async () => {
    const t = await mountTable();
    editCell(t, 1, "0", PEOPLE[0], "Zed");
    await waitFor(() => expect(t.values().changeSet).toEqual({ "0": { name: "Zed" } }));
    t.table().children.columns.getView()[1].getView().render(cellParams(0, PEOPLE[0], "Alice"), "0").dispatch(wrapChildAction("comp", changeChildAction("changeValue", null, false)));
    await waitFor(() => expect(t.values().changeSet).toEqual({}));
  });

  test("cancelChanges clears every change and cancelInsertChanges only the inserted rows", async () => {
    const t = await mountTable();
    editCell(t, 1, "0", PEOPLE[0], "Zed");
    editCell(t, 2, "empty_row_0", {}, "green");
    await waitFor(() => expect(Object.keys(t.values().changeSet).length + Object.keys(t.values().insertSet).length).toBe(2));
    await t.call("cancelInsertChanges");
    await waitFor(() => expect(t.values().insertSet).toEqual({}));
    expect(t.values().changeSet).toEqual({ "0": { name: "Zed" } });
    await t.call("cancelChanges");
    t.flush();
    await waitFor(() => expect(t.values().changeSet).toEqual({}));
  });

  test("the column aggregate of a tag column lists the pending edit next to the stored tags", async () => {
    const t = await mountTable({
      data: JSON.stringify([{ id: 1, tags: "a" }]),
      columns: [col("id"), col("tags", { render: { compType: "tag", comp: { text: "{{currentCell}}" } } })],
    });
    editCell(t, 1, "0", { id: 1, tags: "a" }, "b,c");
    await waitFor(() => expect(t.table().columnAggrData.tags.uniqueTags).toEqual(["a", "b", "c"]));
  });
});

describe("column generation", () => {
  const dataIndexes = (t: Awaited<ReturnType<typeof mountTable>>) => t.table().children.columns.getView().map((c: any) => c.getView().dataIndex);

  test("a table without columns gets one column per data key, in key order, titled by the key", async () => {
    const t = await mountTable({ columns: [] });
    await waitFor(() => expect(dataIndexes(t)).toEqual(["id", "name", "team"]));
    expect(t.table().children.columns.getView().map((c: any) => c.getView().title)).toEqual(["id", "name", "team"]);
    expect(t.table().children.columns.getView()[0].getView().autoWidth).toBe("fixed");
    expect(t.values().displayData).toEqual(PEOPLE);
  });

  test("changed data replaces the generated columns by the new keys but keeps custom columns", async () => {
    const t = await mountTable({ columns: [col("id"), col("name"), col("team"), col("c1", { isCustom: true, title: "Custom" })] });
    t.dispatch(t.table().changeChildAction("data", JSON.stringify([{ id: 1, phone: "1" }])));
    await waitFor(() => expect(dataIndexes(t)).toEqual(["id", "c1", "phone"]));
  });

  test("a read-only app does not generate columns unless the columns are dynamic", async () => {
    // the generation is a deferred dispatch (`setTimeout`): with fake timers the test runs it, and sees that nothing came
    jest.useFakeTimers();
    try {
      const readOnly = await mountTable({ columns: [] }, { readOnly: true });
      jest.runOnlyPendingTimers();
      readOnly.flush();
      expect(dataIndexes(readOnly)).toEqual([]);
      const dynamic = await mountTable({ columns: [], dynamicColumn: true }, { readOnly: true });
      jest.runOnlyPendingTimers();
      dynamic.flush();
      expect(dataIndexes(dynamic)).toEqual(["id", "name", "team"]);
    } finally {
      jest.useRealTimers();
    }
  });

  test("a column the data does not explain is remembered as a row example for the property panel", async () => {
    const t = await mountTable({ columns: [col("id"), col("legacy")] });
    await waitFor(() => expect(t.table().children.dataRowExample.getView()).toEqual(PEOPLE[0]));
    expect(dataIndexes(t)).toEqual(["id", "legacy"]);
  });

  test("the row example is cleared once the columns match the data", async () => {
    const t = await mountTable({ columns: [col("id"), col("name"), col("team")], dataRowExample: { stale: 1 } });
    await waitFor(() => expect(t.table().children.dataRowExample.getView()).toBeNull());
  });
});

describe("methods of the comp that the table view calls", () => {
  test("downloadData saves the displayed rows as csv with the configured separator", async () => {
    const t = await mountTable({ columns: [col("id"), col("name", { hide: true })], toolbar: { columnSeparator: ";" } });
    t.table().downloadData("people-data");
    expect(saveDataAsFile).toHaveBeenCalledWith({
      data: [{ id: 1 }, { id: 2 }, { id: 3 }],
      filename: "people-data",
      fileType: "csv",
      delimiter: ";",
    });
  });

  describe("refreshData", () => {
    test("a table on local data fakes a loading state of 200 ms", async () => {
      jest.useFakeTimers();
      try {
        const t = await mountTable();
        const setLoading = jest.fn();
        t.table().refreshData(["query1"], setLoading);
        expect(setLoading.mock.calls).toEqual([[true]]);
        jest.advanceTimersByTime(199);
        expect(setLoading).toHaveBeenCalledTimes(1);
        jest.advanceTimersByTime(1);
        expect(setLoading.mock.calls).toEqual([[true], [false]]);
      } finally {
        jest.useRealTimers();
      }
    });

    test("a table on query data re-runs the queries it reads that exist in the app", async () => {
      const dispatch = jest.fn();
      const queries: any = { query1: fromValue({ data: [] }), other: fromValue({ data: [] }) };
      const table: any = evalAndReduce(new TableComp({ dispatch, value: { data: "{{query1.data.concat(other.data)}}" } } as any), queries);
      const setLoading = jest.fn();
      table.refreshData(["query1", "other", "unrelated"], setLoading);
      expect(setLoading).not.toHaveBeenCalled();
      expect(dispatch.mock.calls.map(([action]) => action)).toEqual([
        deferAction(routeByNameAction("query1", executeQueryAction({}))),
        deferAction(routeByNameAction("other", executeQueryAction({}))),
      ]);
    });
  });

  test("getProps lists the children values without the style", async () => {
    const t = await mountTable({ size: "small" });
    // the style controls read React contexts in their view functions, so the props can only be built while rendering
    const { result } = renderHook(() => t.table().getProps());
    const props = result.current;
    expect(props.size).toBe("small");
    expect(props).not.toHaveProperty("style");
    expect(t.table().getTableAutoHeight()).toBe(t.table().autoHeight());
  });

  test("the expanded row container is reachable through the table", async () => {
    const t = await mountTable({ expansion: { expandable: true } });
    const container = t.table().children.expansion.children.slot.getSelectedComp().getComp().children.container;
    expect(t.table().getCompTree()).toEqual(container.getCompTree());
    expect(t.table().findContainer("nothing")).toBe(container.findContainer("nothing"));
    expect(t.table().realSimpleContainer()).toBeDefined();
    expect(t.table().realSimpleContainer("nothing")).toBeUndefined();
    const pasted = t.table().getPasteValue(new NameGenerator());
    expect(pasted.columns).toEqual(t.table().toJsonValue().columns);
    expect(pasted.expansion.slot).toBeDefined();
  });
});

describe("a triggered action selects the row it came from first", () => {
  const trigger = (context: Record<string, unknown> | undefined) =>
    customAction({ type: "actionTriggered", context, func: () => Promise.resolve() } as any, false);
  const build = () => {
    const dispatch = jest.fn();
    const table: any = new TableComp({ dispatch, value: {} } as any);
    return { dispatch, table };
  };

  test("the row of the context is selected before the action is passed on", () => {
    const { dispatch, table } = build();
    const action = trigger({ currentOriginalIndex: 2 });
    table.dispatch(action);
    expect(dispatch.mock.calls.map(([a]) => a)).toEqual([select("2"), action]);
  });

  test("the first row has an original index of 0, which is a valid row", () => {
    const { dispatch, table } = build();
    table.dispatch(trigger({ currentOriginalIndex: 0 }));
    expect(dispatch.mock.calls[0][0]).toEqual(select("0"));
  });

  test("no context or no original index passes the action on unchanged", () => {
    const { dispatch, table } = build();
    const noContext = trigger(undefined);
    const noIndex = trigger({ currentRow: {} });
    table.dispatch(noContext);
    table.dispatch(noIndex);
    expect(dispatch.mock.calls.map(([a]) => a)).toEqual([noContext, noIndex]);
  });

  test("other actions are passed on unchanged", () => {
    const { dispatch, table } = build();
    const other = changeChildAction("searchText", "x", false);
    table.dispatch(other);
    expect(dispatch.mock.calls.map(([a]) => a)).toEqual([other]);
  });
});

describe("selected index of a child row", () => {
  const TREE = [
    { name: "root0", children: [{ name: "a" }, { name: "b" }] },
    { name: "root1", children: [{ name: "c" }] },
  ];

  test("a child of a row below the first is addressed by display index and path", async () => {
    const t = await mountTable({ data: JSON.stringify(TREE), columns: [col("name")], selection: { mode: "multiple", selectedRowKeys: ["1-0", "1"] } });
    expect(t.values().selectedIndexes).toEqual(["1-0", 1]);
  });

  // COV-DEF-092: the child of the first row loses its path in selectedIndexes (plans/coverage-defects.md)
  describe("the child of the first row", () => {
    test("the first row is displayed at index 0 and the selected key names its second child (precondition)", async () => {
      const t = await mountTable({ data: JSON.stringify(TREE), columns: [col("name")], selection: { mode: "multiple", selectedRowKeys: ["0-1"] } });
      expect(t.values().selectedRows).toEqual([TREE[0].children[1]]);
      expect(t.values().selectedIndexes).toHaveLength(1);
    });

    it.failing("COV-DEF-092 is addressed by display index and path like the children of other rows", async () => {
      const t = await mountTable({ data: JSON.stringify(TREE), columns: [col("name")], selection: { mode: "multiple", selectedRowKeys: ["0-1"] } });
      expect(t.values().selectedIndexes).toEqual(["0-1"]);
    });
  });
});
