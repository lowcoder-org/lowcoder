import { render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { mountColumn, ColumnRender } from "test/tableComp/columnCell.test.helpers";
import {
  applyHeaderFilters,
  buildOriginIndex,
  calcColumnWidth,
  columnHide,
  columnsToAntdFormat,
  COL_MAX_WIDTH,
  COL_MIN_WIDTH,
  filterData,
  genSelectionParams,
  getColumnsAggr,
  OB_ROW_ORI_INDEX,
  onTableChange,
  RecordType,
  sortData,
  supportChildrenTree,
  transformDispalyData,
  tranToTableRecord,
} from "./tableUtils";
import { TableFilter } from "./tableToolbarComp";
import { EMPTY_ROW_KEY } from "./tableConstants";

const NO_FILTER: TableFilter = { stackType: "and", filters: [] };
const row = (index: number, values: Record<string, any>): RecordType => ({ ...values, [OB_ROW_ORI_INDEX]: String(index) } as RecordType);

describe("filterData", () => {
  const ROWS = [row(0, { name: "Alice", age: 30 }), row(1, { name: "Bob", age: 25 }), row(2, { name: "alicia", age: 41 })];
  const names = (rows: RecordType[]) => rows.map((r) => r.name);

  test("returns every row when there is no search text and no filter", () => {
    expect(filterData(ROWS, "", NO_FILTER, true)).toBe(ROWS);
  });

  test("searches every value, ignoring case", () => {
    expect(names(filterData(ROWS, "ALI", NO_FILTER, false))).toEqual(["Alice", "alicia"]);
    expect(names(filterData(ROWS, "41", NO_FILTER, false))).toEqual(["alicia"]);
    expect(filterData(ROWS, "nobody", NO_FILTER, false)).toEqual([]);
  });

  test("an AND filter keeps only rows that meet every condition", () => {
    const filter: TableFilter = {
      stackType: "and",
      filters: [
        { columnKey: "age", operator: "gt", filterValue: "26" },
        { columnKey: "name", operator: "contain", filterValue: "ali" },
      ],
    };
    expect(names(filterData(ROWS, "", filter, true))).toEqual(["Alice", "alicia"]);
    const narrower: TableFilter = { ...filter, filters: [...filter.filters, { columnKey: "age", operator: "lt", filterValue: "35" }] };
    expect(names(filterData(ROWS, "", narrower, true))).toEqual(["Alice"]);
  });

  test("an OR filter keeps the rows that meet any condition and drops the rest", () => {
    const filter: TableFilter = {
      stackType: "or",
      filters: [
        { columnKey: "name", operator: "equal", filterValue: "Bob" },
        { columnKey: "age", operator: "gte", filterValue: "41" },
      ],
    };
    expect(names(filterData(ROWS, "", filter, true))).toEqual(["Bob", "alicia"]);
  });

  test("the filter is ignored while the toolbar filter is switched off", () => {
    const filter: TableFilter = { stackType: "and", filters: [{ columnKey: "name", operator: "equal", filterValue: "Bob" }] };
    expect(filterData(ROWS, "", filter, false)).toBe(ROWS);
  });

  test("search and filter apply one after the other", () => {
    const filter: TableFilter = { stackType: "and", filters: [{ columnKey: "age", operator: "gt", filterValue: "35" }] };
    expect(names(filterData(ROWS, "ali", filter, true))).toEqual(["alicia"]);
  });
});

describe("applyHeaderFilters", () => {
  const ROWS = [row(0, { team: "red", n: 1 }), row(1, { team: "blue", n: 2 }), row(2, { team: null, n: 3 }), row(3, { n: 4 })];

  test("without header filters it returns the same array", () => {
    expect(applyHeaderFilters(ROWS, {})).toBe(ROWS);
    expect(applyHeaderFilters(ROWS, undefined as any)).toBe(ROWS);
  });

  test("keeps a row whose value equals any selected value, comparing as strings", () => {
    expect(applyHeaderFilters(ROWS, { team: ["red", "blue"] }).map((r) => r.n)).toEqual([1, 2]);
    expect(applyHeaderFilters(ROWS, { n: [3] }).map((r) => r.n)).toEqual([3]);
    expect(applyHeaderFilters(ROWS, { n: ["3"] }).map((r) => r.n)).toEqual([3]);
  });

  test("a missing or null cell matches only a null filter value", () => {
    expect(applyHeaderFilters(ROWS, { team: [null as any] }).map((r) => r.n)).toEqual([3, 4]);
    expect(applyHeaderFilters(ROWS, { team: ["red"] }).map((r) => r.n)).toEqual([1]);
  });

  test("an empty or non-array selection filters nothing; filters of different columns combine with AND", () => {
    expect(applyHeaderFilters(ROWS, { team: [] })).toHaveLength(ROWS.length);
    expect(applyHeaderFilters(ROWS, { team: "red" as any })).toHaveLength(ROWS.length);
    expect(applyHeaderFilters(ROWS, { team: ["red", "blue"], n: [2] }).map((r) => r.n)).toEqual([2]);
  });
});

describe("sortData", () => {
  const DATA = [{ name: "b", n: 2 }, { name: "A", n: 3 }, { name: "c", n: 2 }];
  const SORTABLE = { name: { sortable: true }, n: { sortable: true }, free: { sortable: false } };

  test("adds the original index to every row and keeps the order without a sorter", () => {
    const result = sortData(DATA, SORTABLE, []);
    expect(result.map((r) => r[OB_ROW_ORI_INDEX])).toEqual(["0", "1", "2"]);
    expect(result.map((r) => r.name)).toEqual(["b", "A", "c"]);
  });

  test("sorts strings case-insensitively, ascending and descending, and keeps the original index", () => {
    expect(sortData(DATA, SORTABLE, [{ column: "name" }]).map((r) => r.name)).toEqual(["A", "b", "c"]);
    const desc = sortData(DATA, SORTABLE, [{ column: "name", desc: true }]);
    expect(desc.map((r) => r.name)).toEqual(["c", "b", "A"]);
    expect(desc.map((r) => r[OB_ROW_ORI_INDEX])).toEqual(["2", "0", "1"]);
  });

  test("sorts by several columns in order, the first one wins", () => {
    const result = sortData(DATA, SORTABLE, [{ column: "n" }, { column: "name", desc: true }]);
    expect(result.map((r) => r.name)).toEqual(["c", "b", "A"]);
  });

  test("a sorter on a column that is not sortable is dropped and the other sorters still apply", () => {
    const result = sortData(DATA, SORTABLE, [{ column: "free" }, { column: "name", desc: true }]);
    expect(result.map((r) => r.name)).toEqual(["c", "b", "A"]);
  });

  // COV-DEF-090: a sorter that names no sortable column crashes instead of being ignored (plans/coverage-defects.md)
  describe("a sorter that names no sortable column", () => {
    // `free` holds values that would reorder the rows if the column were sorted
    const ROWS = [{ name: "b", free: 1 }, { name: "a", free: 3 }, { name: "c", free: 2 }];
    const COLUMNS = { name: { sortable: true }, free: { sortable: false } };

    test("a sorter on the sortable column of the same data sorts (precondition)", () => {
      expect(sortData(ROWS, COLUMNS, [{ column: "name" }]).map((r) => r.name)).toEqual(["a", "b", "c"]);
      expect(sortData(ROWS, COLUMNS, [{ column: "free" }, { column: "name" }]).map((r) => r.name)).toEqual(["a", "b", "c"]);
    });

    it.failing("COV-DEF-090 leaves the rows in their original order", () => {
      expect(sortData(ROWS, COLUMNS, [{ column: "free" }]).map((r) => r.name)).toEqual(["b", "a", "c"]);
    });
  });
});

describe("columnHide", () => {
  test.each([
    { hide: false, tempHide: false, enableColumnSetting: true, hidden: false },
    { hide: false, tempHide: true, enableColumnSetting: true, hidden: true },
    { hide: true, tempHide: false, enableColumnSetting: true, hidden: true },
    { hide: false, tempHide: true, enableColumnSetting: false, hidden: false },
    { hide: true, tempHide: false, enableColumnSetting: false, hidden: true },
  ])("hide=$hide tempHide=$tempHide columnSetting=$enableColumnSetting -> hidden=$hidden", ({ hidden, ...input }) => {
    expect(columnHide(input)).toBe(hidden);
  });
});

describe("record helpers", () => {
  test("buildOriginIndex joins the parent and the child index", () => {
    expect(buildOriginIndex("2", "5")).toBe("2-5");
  });

  test("tranToTableRecord numbers rows and nested children by path", () => {
    const record = tranToTableRecord({ name: "p", children: [{ name: "c0" }, { name: "c1", children: [{ name: "g" }] }] } as any, 3);
    expect(record[OB_ROW_ORI_INDEX]).toBe("3");
    const children = record.children as RecordType[];
    expect(children.map((c) => c[OB_ROW_ORI_INDEX])).toEqual(["3-0", "3-1"]);
    expect((children[1].children as RecordType[])[0][OB_ROW_ORI_INDEX]).toBe("3-1-0");
    expect(tranToTableRecord({ name: "plain", children: "not a list" } as any, 0)).toEqual({
      name: "plain",
      children: "not a list",
      [OB_ROW_ORI_INDEX]: "0",
    });
  });

  test("supportChildrenTree looks at the merged example of the first rows", () => {
    expect(supportChildrenTree([{ a: 1, children: [{ a: 2 }] }])).toBe(true);
    expect(supportChildrenTree([{ a: 1 }, { a: 2 }])).toBe(false);
    expect(supportChildrenTree([{ a: 1, children: "x" }] as any)).toBe(false);
    expect(supportChildrenTree([])).toBeFalsy();
  });

  test("genSelectionParams finds the row by its original index and numbers it by its position", () => {
    const rows = [row(4, { a: "x" }), row(7, { a: "y" })];
    expect(genSelectionParams(rows, "7")).toEqual({ currentRow: { a: "y" }, currentIndex: 1, currentOriginalIndex: 7 });
    expect(genSelectionParams(rows, "9")).toBeUndefined();
    expect(genSelectionParams(undefined as any, "0")).toBeUndefined();
  });

  test("calcColumnWidth sizes by the widest of title and cells, clamped to the limits", () => {
    expect(calcColumnWidth("id", [{ id: 1 }])).toBe(COL_MIN_WIDTH);
    expect(calcColumnWidth("name", [{ name: "abcdefghij" }, { name: "ab" }])).toBe(110);
    expect(calcColumnWidth("t", [{ t: "x".repeat(200) }])).toBe(COL_MAX_WIDTH);
    // a wide character counts double (a character of three bytes: length * 20)
    expect(calcColumnWidth("t", [{ t: "名前です" }])).toBe(4 * 20 + 10);
    // an empty or missing cell counts as the minimum width
    expect(calcColumnWidth("t", [{ t: "" }, {}])).toBe(COL_MIN_WIDTH + 10);
    expect(calcColumnWidth("title-longer-than-cells", [{ x: 1 }])).toBe("title-longer-than-cells".length * 10 + 10);
  });
});

describe("display data", () => {
  const TEXT: ColumnRender = { compType: "text", comp: { text: "{{currentCell}}" } };
  test("transformDispalyData renames the shown columns and recurses into children", () => {
    const rows = [
      { [OB_ROW_ORI_INDEX]: "0", id: 1, secret: "x", children: [{ [OB_ROW_ORI_INDEX]: "0-0", id: 2, secret: "y" }] },
      { [OB_ROW_ORI_INDEX]: "1", id: 3, secret: "z" },
    ] as any;
    expect(transformDispalyData(rows, { id: "Id" })).toEqual([
      { Id: 1, children: [{ Id: 2 }] },
      { Id: 3 },
    ]);
  });
});

describe("getColumnsAggr", () => {
  const withParams = (compType: string) => ({ wrap: () => ({ compType }) } as any);

  test("collects the unique non-empty values of a column, at most 100, in order", () => {
    const rows = Array.from({ length: 130 }, (_, i) => ({ v: i }));
    const aggr = getColumnsAggr([{ v: "a" }, { v: "a" }, { v: "" }, { v: null }, { v: undefined }, { v: "b" }, { v: { k: 1 } }, { v: { k: 1 } }] as any, { v: withParams("text") });
    expect(aggr.v.uniqueValues).toEqual(["a", "b", { k: 1 }]);
    expect(aggr.v.compType).toBe("text");
    expect((getColumnsAggr(rows as any, { v: withParams("number") }).v.uniqueValues as any[]).length).toBe(100);
  });

  test("a tag column lists the unique tags of the rows and of the pending edits, splitting comma separated text", () => {
    const rows = [{ t: "a, b" }, { t: ["b", "c"] }, { t: "" }, { t: 5 }, { t: "solo" }] as any;
    const aggr = getColumnsAggr(rows, { t: withParams("tag") }, { t: { "0": "z,  y ", "1": null, "2": ["a", "w"], "3": 7 } });
    expect(aggr.t.uniqueTags).toEqual(["a", "b", "c", "5", "solo", "z", "y", "w", "7"]);
  });

  test("a tag column without pending edits only reads the rows", () => {
    expect(getColumnsAggr([{ t: "x" }] as any, { t: withParams("tag") }).t.uniqueTags).toEqual(["x"]);
  });

  test("a status column splits the value into status and text, one entry per distinct text", () => {
    const rows = [{ s: "success Done" }, { s: "error Failed hard" }, { s: "warning Done" }, { s: "processing" }, { s: "default" }] as any;
    const aggr = getColumnsAggr(rows, { s: withParams("badgeStatus") });
    expect(aggr.s.uniqueStatus).toEqual([
      { status: "success", text: "Done" },
      { status: "error", text: "Failed hard" },
      { status: "processing", text: "" },
    ]);
  });
});

describe("columnsToAntdFormat", () => {
  const viewOf = (extra: Record<string, unknown>, render: ColumnRender = { compType: "text", comp: { text: "{{currentCell}}" } }) =>
    mountColumn(render, extra).column().getView();
  const noEvent = jest.fn();
  const format = (columns: any[], overrides: Partial<{ sort: any[]; setting: boolean; dynamic: boolean; config: string[]; aggr: any; filters: any }> = {}) =>
    columnsToAntdFormat(
      columns,
      overrides.sort ?? [],
      overrides.setting ?? false,
      "middle",
      overrides.dynamic ?? false,
      overrides.config ?? [],
      overrides.aggr ?? {},
      "single",
      noEvent,
      overrides.filters
    );

  test("maps the column settings onto the antd column", () => {
    const [column] = format([
      viewOf({
        title: "Name",
        dataIndex: "name",
        align: "center",
        width: "120",
        autoWidth: "fixed",
        fixed: "left",
        className: "cls",
        dataTestId: "tid",
        background: "#111111",
        linkColor: "#222222",
      }),
    ]);
    expect(column).toMatchObject({
      key: "name",
      dataIndex: "name",
      titleText: "Name",
      align: "center",
      width: 120,
      fixed: "left",
      columnClassName: "cls",
      columnDataTestId: "tid",
    });
    expect(column.style.background).toBe("#111111");
    expect(column.linkStyle.text).toBe("#222222");
  });

  test("an auto width column gets width 0 and a column with fixed 'close' is not fixed", () => {
    const [column] = format([viewOf({ dataIndex: "a", autoWidth: "auto", width: "300", fixed: "close" })]);
    expect(column.width).toBe(0);
    expect(column.fixed).toBe(false);
  });

  test("the title is empty when it is hidden, and a custom column without a data index is keyed by its position", () => {
    const columns = format([viewOf({ dataIndex: "a", showTitle: false }), viewOf({ dataIndex: "", isCustom: true, title: "Custom" })]);
    expect(columns[0].title).toBe("");
    expect(columns[1].key).toBe("custom-1");
    expect(columns[1].titleText).toBe("Custom");
  });

  test("hides hidden columns, and temporarily hidden ones only while the column setting is on", () => {
    const columns = [viewOf({ dataIndex: "a", hide: true }), viewOf({ dataIndex: "b", tempHide: true }), viewOf({ dataIndex: "c" })];
    expect(format(columns, { setting: false }).map((c) => c.key)).toEqual(["b", "c"]);
    expect(format(columns, { setting: true }).map((c) => c.key)).toEqual(["c"]);
  });

  test("fixed columns go to the edges and the rest keeps its order", () => {
    const columns = [viewOf({ dataIndex: "r", fixed: "right" }), viewOf({ dataIndex: "m" }), viewOf({ dataIndex: "l", fixed: "left" })];
    expect(format(columns).map((c) => c.key)).toEqual(["l", "m", "r"]);
  });

  test("a dynamic column config selects and orders the columns by data index, custom ones by title", () => {
    const columns = [viewOf({ dataIndex: "a" }), viewOf({ dataIndex: "b" }), viewOf({ dataIndex: "x", isCustom: true, title: "Cust" }), viewOf({ dataIndex: "z" })];
    expect(format(columns, { dynamic: true, config: ["Cust", "b", "a"] }).map((c) => c.key)).toEqual(["x", "b", "a"]);
    // an empty config selects nothing
    expect(format(columns, { dynamic: true, config: [] })).toHaveLength(4);
  });

  test("a sortable column carries its sort order, a date column compares as dates", () => {
    const columns = format(
      [
        viewOf({ dataIndex: "a", sortable: true }),
        viewOf({ dataIndex: "d", sortable: true }, { compType: "date", comp: {} }),
        viewOf({ dataIndex: "plain" }),
      ],
      { sort: [{ column: "a", desc: true }, { column: "d" }] }
    );
    const [a, d, plain] = columns as any[];
    expect(a.sortOrder).toBe("descend");
    expect(d.sortOrder).toBe("ascend");
    expect(a.sorter.compare).toBeUndefined();
    expect(a.sorter.multiple).toBeGreaterThan(d.sorter.multiple);
    expect(d.sorter.compare({ d: "2024-01-02" }, { d: "2024-01-01" })).toBeGreaterThan(0);
    expect(d.sorter.compare({ d: "2023-01-02" }, { d: "2024-01-01" })).toBeLessThan(0);
    expect(plain.sorter).toBeUndefined();
  });

  test("a filterable column offers its unique values and the selected ones", () => {
    const aggr = { a: { compType: "text", uniqueValues: ["x", 2] } };
    const [on, off, none] = format(
      [viewOf({ dataIndex: "a", filterable: true }), viewOf({ dataIndex: "a", filterable: false }), viewOf({ dataIndex: "b", filterable: true })],
      { aggr, filters: { a: ["x"] } }
    ) as any[];
    expect(on.filters).toEqual([{ text: "x", value: "x" }, { text: "2", value: 2 }]);
    expect(on.filteredValue).toEqual(["x"]);
    expect(on.filterMultiple).toBe(true);
    expect(off.filters).toBeUndefined();
    expect(none.filters).toBeUndefined();
    const [unselected] = format([viewOf({ dataIndex: "a", filterable: true })], { aggr }) as any[];
    expect(unselected.filteredValue).toBeNull();
  });

  test("the render function builds the cell of the row, editable for a new row or an editable column", () => {
    const [column] = format([viewOf({ dataIndex: "name", editable: true, title: "N", titleTooltip: "tip" })]);
    const record = { name: "x", [OB_ROW_ORI_INDEX]: "3" } as RecordType;
    const view = render(<MemoryRouter>{column.render!("x", record, 0) as any}</MemoryRouter>);
    expect(view.container.textContent).toBe("x");
    // the overlay that opens the editor exists only for an editable cell
    expect(view.container.querySelectorAll("div > div").length).toBeGreaterThan(1);
    view.unmount();

    const plain = format([viewOf({ dataIndex: "name" })])[0];
    const emptyRow = { name: "", [OB_ROW_ORI_INDEX]: `${EMPTY_ROW_KEY}_0` } as RecordType;
    const added = render(<MemoryRouter>{plain.render!("", emptyRow, 0) as any}</MemoryRouter>);
    const editableOverlay = added.container.querySelector("div > div:nth-child(2)");
    const readOnly = render(<MemoryRouter>{plain.render!("x", record, 0) as any}</MemoryRouter>);
    expect(editableOverlay).not.toBeNull();
    expect(readOnly.container.querySelector("div > div:nth-child(2)")).toBeNull();
  });

  test("the column title shows an editable marker for an editable column and a dotted tooltip underline", () => {
    const [plain, editable] = format([viewOf({ dataIndex: "a", title: "A", titleTooltip: "" }), viewOf({ dataIndex: "b", title: "B", titleTooltip: "why", editable: true })]);
    const plainView = render(<>{plain.title as any}</>);
    const editableView = render(<>{editable.title as any}</>);
    const span = (v: ReturnType<typeof render>) => v.container.querySelector("span") as HTMLElement;
    expect(span(plainView).textContent).toBe("A");
    expect(span(plainView).style.borderBottom).toBe("");
    expect(span(editableView).style.borderBottom).toBe("1px dotted");
    expect(editableView.container.querySelectorAll("svg").length).toBeGreaterThan(plainView.container.querySelectorAll("svg").length);
  });
});

describe("onTableChange", () => {
  const PAGINATION = {} as any;
  const COLUMN_A = { column: { dataIndex: "a" }, order: "ascend" } as any;
  const COLUMN_B = { column: { dataIndex: "b" }, order: "descend" } as any;
  const run = (filters: any, sorter: any, action: string) => {
    const dispatch = jest.fn();
    const onEvent = jest.fn();
    onTableChange(PAGINATION, filters, sorter, { action } as any, dispatch, onEvent);
    return { dispatch, onEvent };
  };
  const sortOf = (dispatch: jest.Mock) => dispatch.mock.calls[0][0].value;

  test("a single-column sort dispatches the column and its direction and fires sortChange", () => {
    const { dispatch, onEvent } = run({}, COLUMN_B, "sort");
    expect(dispatch).toHaveBeenCalledTimes(1);
    expect(dispatch.mock.calls[0][0].path).toEqual(["sort"]);
    expect(sortOf(dispatch)).toEqual([{ column: "b", desc: true }]);
    expect(onEvent).toHaveBeenCalledWith("sortChange");
  });

  test("a multi-column sort keeps the order of the sorters and skips cleared ones", () => {
    const { dispatch } = run({}, [COLUMN_A, { column: undefined, order: undefined }, COLUMN_B], "sort");
    expect(sortOf(dispatch)).toEqual([{ column: "a", desc: false }, { column: "b", desc: true }]);
  });

  test("clearing the sort dispatches an empty sort", () => {
    const { dispatch, onEvent } = run({}, { column: undefined }, "sort");
    expect(sortOf(dispatch)).toEqual([]);
    expect(onEvent).toHaveBeenCalledWith("sortChange");
  });

  test("a header filter change keeps only the columns with selected values and fires filterChange", () => {
    const { dispatch, onEvent } = run({ a: ["x", "y"], b: [], c: null, d: "str" }, [], "filter");
    expect(dispatch.mock.calls[0][0].path).toEqual(["headerFilters"]);
    expect(dispatch.mock.calls[0][0].value).toEqual({ a: ["x", "y"] });
    expect(onEvent).toHaveBeenCalledWith("filterChange");
  });

  test("other table actions dispatch nothing", () => {
    const { dispatch, onEvent } = run({}, [], "paginate");
    expect(dispatch).not.toHaveBeenCalled();
    expect(onEvent).not.toHaveBeenCalled();
  });
});
