import { renderHook, waitFor } from "@testing-library/react";
import copy from "copy-to-clipboard";
import {
  changeChildAction,
  customAction,
  deferAction,
  executeQueryAction,
  fromValue,
  routeByNameAction,
  wrapChildAction,
} from "lowcoder-core";
import { evalAndReduce } from "comps/utils";
import { mountComp } from "test/compHarness.test.helpers";
import { getPromiseAfterDispatch } from "util/promiseUtils";
import { saveDataAsFile } from "util/fileUtils";
import { TableLiteComp } from "./tableComp";
import { col } from "./tableLite.test.helpers";

jest.mock("copy-to-clipboard");
jest.mock("util/fileUtils", () => ({ ...jest.requireActual("util/fileUtils"), saveDataAsFile: jest.fn() }));

const PEOPLE = [
  { id: 1, name: "Alice", team: "red" },
  { id: 2, name: "Bob", team: "blue" },
  { id: 3, name: "Carol", team: "red" },
];

/** The `onEvent` DSL value subscribing to the named events: each handler copies the name of its event when it fires. */
const recordedEvents = (...names: string[]) =>
  names.map((name) => ({ name, handler: { compType: "copyToClipboard", comp: { value: name } } }));
const firedEvents = () => (copy as unknown as jest.Mock).mock.calls.map((args) => args[0] as string);

async function mountTable(value: Record<string, unknown> = {}, options?: Parameters<typeof mountComp>[2]) {
  const mounted = await mountComp(
    TableLiteComp as any,
    { data: JSON.stringify(PEOPLE), columns: [col("id"), col("name"), col("team")], ...value },
    options
  );
  const table = () => mounted.comp() as any;
  const values = () => table().exposingValues as Record<string, any>;
  /** Runs an exposed method and resolves with its result, as `table1.setPage(2)` does in an app script. */
  const call = (methodName: string, ...params: unknown[]) =>
    getPromiseAfterDispatch(mounted.dispatch, customAction({ type: "execute", methodName, params } as any, false), {
      autoHandleAfterReduce: true,
    });
  return { ...mounted, table, values, call };
}
type Mounted = Awaited<ReturnType<typeof mountTable>>;

const select = (key: string) => wrapChildAction("selection", changeChildAction("selectedRowKey", key, false));

describe("exposed values", () => {
  test("displayData holds the columns by title, in column order", async () => {
    const t = await mountTable({ columns: [col("id", { title: "ID" }), col("name")] });
    expect(t.values().displayData).toEqual([
      { ID: 1, name: "Alice" },
      { ID: 2, name: "Bob" },
      { ID: 3, name: "Carol" },
    ]);
  });

  describe("a column that is hidden", () => {
    const HIDDEN_NAME = { columns: [col("id"), col("name", { hide: true })] };

    let mounted: Awaited<ReturnType<typeof mountTable>>;
    beforeEach(async () => {
      mounted = await mountTable(HIDDEN_NAME);
    });

    test("is still a column of the table, and its value is still in the rows (precondition of COV-DEF-277)", () => {
      expect(mounted.table().children.columns.getView().map((c: any) => c.getView().hide)).toEqual([false, true]);
      expect(mounted.values().displayData.map((row: any) => row.id)).toEqual([1, 2, 3]);
      expect(mounted.values().data).toEqual(PEOPLE);
    });

    // COV-DEF-277: displayData lists the hidden columns under their data index (plans/coverage-defects.md)
    it.failing("COV-DEF-277 is left out of displayData, which holds the visible columns", () => {
      expect(mounted.values().displayData).toEqual([{ id: 1 }, { id: 2 }, { id: 3 }]);
    });
  });

  test("a column the user hid temporarily is still in displayData while the column setting is off", async () => {
    const t = await mountTable({ columns: [col("id"), col("name", { tempHide: true })] });
    expect(t.values().displayData[0]).toEqual({ id: 1, name: "Alice" });
  });

  describe("a column the user hid temporarily while the column setting is on", () => {
    let mounted: Awaited<ReturnType<typeof mountTable>>;
    beforeEach(async () => {
      mounted = await mountTable({ columns: [col("id"), col("name", { tempHide: true })], toolbar: { columnSetting: true } });
    });

    test("is a column that is flagged, with the value still in the rows (precondition of COV-DEF-277)", () => {
      expect(mounted.table().children.columns.getView().map((c: any) => c.getView().tempHide)).toEqual([false, true]);
      expect(mounted.table().children.toolbar.children.columnSetting.getView()).toBe(true);
      expect(mounted.values().data).toEqual(PEOPLE);
    });

    // COV-DEF-277 (second symptom): the temporary hide of the column setting has the same effect on displayData
    it.failing("COV-DEF-277 is left out of displayData", () => {
      expect(mounted.values().displayData[0]).toEqual({ id: 1 });
    });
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
    const t = await mountTable({
      data: JSON.stringify(tree),
      columns: [col("name")],
      selection: { mode: "multiple", selectedRowKeys: ["0-1", "0-1-0", "1"] },
    });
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

  test("the sort state is exposed as the column, the list of sorters and the direction of the first one", async () => {
    const none = await mountTable();
    expect(none.values().sortColumns).toEqual([]);
    expect(none.values().sortColumn).toBeUndefined();
    expect(none.values().sortDesc).toBe(false);
    const sorted = await mountTable({
      columns: [col("id", { sortable: true }), col("name", { sortable: true })],
      sort: [{ column: "name", desc: true }, { column: "id", desc: false }],
    });
    expect(sorted.values().sortColumn).toBe("name");
    expect(sorted.values().sortColumns).toEqual([{ column: "name", desc: true }, { column: "id", desc: false }]);
    expect(sorted.values().sortDesc).toBe(true);
  });

  test("the sorted column of a custom column is reported by its title", async () => {
    const t = await mountTable({
      columns: [col("id"), col("c1", { isCustom: true, title: "Custom" })],
      sort: [{ column: "c1", desc: false }],
    });
    expect(t.values().sortColumn).toBe("Custom");
  });

  test("the selected cell and the data are exposed", async () => {
    const t = await mountTable({ selectedCell: { name: "name", dataIndex: "name" } });
    expect(t.values().selectedCell).toEqual({ name: "name", dataIndex: "name" });
    expect(t.values().data).toEqual(PEOPLE);
  });

  test("data from a query is evaluated like literal data", async () => {
    const queries: any = { query1: fromValue({ data: [{ q: 1 }, { q: 2 }] }) };
    const table: any = evalAndReduce(
      new TableLiteComp({
        dispatch: () => {},
        value: { data: "{{query1.data}}", columns: [col("q")] },
      } as any),
      queries
    );
    expect(table.exposingValues.displayData).toEqual([{ q: 1 }, { q: 2 }]);
  });
});

describe("sorting and header filters of the displayed rows", () => {
  const ids = (t: Mounted) => t.values().displayData.map((row: any) => row.id);

  test("a sortable column is sorted by the sort state, descending too", async () => {
    const t = await mountTable({ columns: [col("id", { sortable: true }), col("name")], sort: [{ column: "id", desc: true }] });
    expect(ids(t)).toEqual([3, 2, 1]);
    t.dispatch(t.table().changeChildAction("sort", [{ column: "id", desc: false }]));
    expect(ids(t)).toEqual([1, 2, 3]);
  });

  describe("a sort state that names a column that is not sortable and one that is", () => {
    let mounted: Mounted;
    beforeEach(async () => {
      // honouring "name" (ascending) would give the ids 1, 2, 3, while the sortable "id" (descending) gives 3, 2, 1
      mounted = await mountTable({
        columns: [col("id", { sortable: true }), col("name")],
        sort: [{ column: "name", desc: false }, { column: "id", desc: true }],
      });
    });

    test("is held by the table, whose columns say which one is sortable (precondition of COV-DEF-282)", () => {
      expect(mounted.table().children.columns.getView().map((c: any) => c.getView().sortable)).toEqual([true, false]);
      expect(mounted.table().children.sort.getView()).toEqual([{ column: "name", desc: false }, { column: "id", desc: true }]);
      expect(mounted.values().data).toEqual(PEOPLE);
    });

    // COV-DEF-282: a column that is not sortable is sorted all the same by a sort state that names it (plans/coverage-defects.md)
    it.failing("COV-DEF-282 applies only the sorter of the sortable column", () => {
      expect(ids(mounted)).toEqual([3, 2, 1]);
    });
  });

  test("header filters keep rows whose cell equals one of the selected values, compared as text", async () => {
    const t = await mountTable({ headerFilters: { team: ["red"], id: [1, 3] } });
    expect(ids(t)).toEqual([1, 3]);
    const none = await mountTable({ headerFilters: { team: ["blue"], id: [1] } });
    expect(ids(none)).toEqual([]);
    const text = await mountTable({ headerFilters: { id: ["2"] } });
    expect(ids(text)).toEqual([2]);
  });

  test("a column with an empty or invalid selection does not filter, and clearing the filters shows every row", async () => {
    const t = await mountTable({ headerFilters: { team: [], name: null } });
    expect(ids(t)).toEqual([1, 2, 3]);
    const filtered = await mountTable({ headerFilters: { team: ["red"] } });
    expect(ids(filtered)).toEqual([1, 3]);
    filtered.dispatch(filtered.table().changeChildAction("headerFilters", {}));
    expect(ids(filtered)).toEqual([1, 2, 3]);
  });

  test("a null cell matches only an empty filter value", async () => {
    const data = [{ id: 1, tag: null }, { id: 2, tag: "x" }];
    const empty = await mountTable({ data: JSON.stringify(data), columns: [col("id"), col("tag")], headerFilters: { tag: [null] } });
    expect(ids(empty)).toEqual([1]);
    const value = await mountTable({ data: JSON.stringify(data), columns: [col("id"), col("tag")], headerFilters: { tag: ["x"] } });
    expect(ids(value)).toEqual([2]);
    const either = await mountTable({ data: JSON.stringify(data), columns: [col("id"), col("tag")], headerFilters: { tag: ["x", null] } });
    expect(ids(either)).toEqual([1, 2]);
  });

  test("the filtered rows are what the table draws, the sorted rows keep their original index", async () => {
    const t = await mountTable({ columns: [col("id", { sortable: true })], sort: [{ column: "id", desc: true }], headerFilters: { id: [1, 2] } });
    expect(t.table().filterData.map((row: any) => [row.id, row.__ob_origin_index])).toEqual([
      [2, "1"],
      [1, "0"],
    ]);
  });
});

describe("exposed methods", () => {
  const selected = (t: Mounted) => [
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

  test("selectAll selects every row of the filtered data and resetSelections clears it", async () => {
    const t = await mountTable({ selection: { mode: "multiple" }, headerFilters: { team: ["red"] } });
    await t.call("selectAll");
    expect(selected(t)).toEqual(["0", ["0", "2"]]);
    await t.call("resetSelections");
    expect(selected(t)).toEqual(["0", []]);
  });

  test("selectAll on a table without rows selects nothing", async () => {
    const t = await mountTable({ data: "[]", selection: { mode: "multiple" } });
    await t.call("selectAll");
    expect(selected(t)).toEqual(["0", []]);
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

  test("rowClick counts the rows of the filtered data", async () => {
    const t = await mountTable({ headerFilters: { team: ["blue"] } });
    await t.call("rowClick", 0);
    expect(t.table().children.selection.children.selectedRowKey.getView()).toBe("1");
    await expect(t.call("rowClick", 1)).rejects.toMatch(/valid row index/);
  });
});

describe("column generation", () => {
  const dataIndexes = (t: Mounted) => t.table().children.columns.getView().map((c: any) => c.getView().dataIndex);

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

  test("a row with more keys than the columns, all of them known, generates the missing column", async () => {
    const t = await mountTable({ columns: [col("id"), col("name")] });
    await waitFor(() => expect(dataIndexes(t)).toEqual(["id", "name", "team"]));
  });

  test("a selection moved to another row moves the selection of every column render with it", async () => {
    const t = await mountTable();
    const selections = () => t.table().children.columns.getView().map((c: any) => c.children.render.selection);
    expect(selections()).toEqual(["0", "0", "0"]);
    t.dispatch(select("2"));
    expect(selections()).toEqual(["2", "2", "2"]);
    expect(t.values().selectedRow).toEqual(PEOPLE[2]);
  });
});

describe("methods of the comp that the table view calls", () => {
  test("downloadData saves the displayed rows as csv with the configured separator", async () => {
    const t = await mountTable({ columns: [col("id", { title: "ID" }), col("name")], toolbar: { columnSeparator: ";" } });
    t.table().downloadData("people-data");
    expect(saveDataAsFile).toHaveBeenCalledWith({
      data: [{ ID: 1, name: "Alice" }, { ID: 2, name: "Bob" }, { ID: 3, name: "Carol" }],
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
      const table: any = evalAndReduce(
        new TableLiteComp({ dispatch, value: { data: "{{query1.data.concat(other.data)}}" } } as any),
        queries
      );
      const setLoading = jest.fn();
      table.refreshData(["query1", "other", "unrelated"], setLoading);
      expect(setLoading).not.toHaveBeenCalled();
      expect(dispatch.mock.calls.map(([action]) => action)).toEqual([
        deferAction(routeByNameAction("query1", executeQueryAction({}))),
        deferAction(routeByNameAction("other", executeQueryAction({}))),
      ]);
    });

    test("query names that the app does not have are not run", async () => {
      const dispatch = jest.fn();
      const queries: any = { query1: fromValue({ data: [] }) };
      const table: any = evalAndReduce(new TableLiteComp({ dispatch, value: { data: "{{query1.data}}" } } as any), queries);
      table.refreshData(["somethingElse"], jest.fn());
      expect(dispatch).not.toHaveBeenCalled();
    });
  });

  test("getProps lists the children values without the style", async () => {
    const t = await mountTable({ size: "small" });
    // the style controls read React contexts in their view functions, so the props can only be built while rendering
    const { result } = renderHook(() => t.table().getProps());
    expect(result.current.size).toBe("small");
    expect(result.current).not.toHaveProperty("style");
  });

  test("autoHeight follows the table height setting", async () => {
    const auto = await mountTable({ autoHeight: "auto" });
    expect(auto.table().autoHeight()).toBe(true);
    const fixed = await mountTable({ autoHeight: "fixed" });
    expect(fixed.table().autoHeight()).toBe(false);
  });
});

describe("a triggered action selects the row it came from first", () => {
  const trigger = (context: Record<string, unknown> | undefined) =>
    customAction({ type: "actionTriggered", context, func: () => Promise.resolve() } as any, false);
  const build = () => {
    const dispatch = jest.fn();
    const table: any = new TableLiteComp({ dispatch, value: {} } as any);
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

  test("an action that is not a trigger is passed on unchanged", () => {
    const { dispatch, table } = build();
    const other = changeChildAction("size", "small", false);
    table.dispatch(other);
    expect(dispatch.mock.calls.map(([a]) => a)).toEqual([other]);
  });
});
