import { render, screen } from "@testing-library/react";
import { changeChildAction } from "lowcoder-core";
import { __COLUMN_DISPLAY_VALUE_FN } from "./column/columnTypeCompBuilder";
import { RawColumnType } from "./column/tableColumnComp";
import {
  buildOriginIndex,
  calcColumnWidth,
  COL_MAX_WIDTH,
  COL_MIN_WIDTH,
  columnHide,
  columnsToAntdFormat,
  filterData,
  genSelectionParams,
  getColumnsAggr,
  getOriDisplayData,
  OB_ROW_ORI_INDEX,
  onTableChange,
  sortData,
  supportChildrenTree,
  tranToTableRecord,
  transformDispalyData,
} from "./tableUtils";
import { buildColumn } from "./tableLite.test.helpers";

const ORI = OB_ROW_ORI_INDEX;

describe("columnHide", () => {
  test.each([
    { hide: false, tempHide: false, enableColumnSetting: true, expected: false },
    { hide: true, tempHide: false, enableColumnSetting: true, expected: true },
    { hide: false, tempHide: true, enableColumnSetting: true, expected: true },
    { hide: false, tempHide: true, enableColumnSetting: false, expected: false },
    { hide: true, tempHide: true, enableColumnSetting: false, expected: true },
  ])("hide=$hide tempHide=$tempHide columnSetting=$enableColumnSetting hides: $expected", ({ expected, ...input }) => {
    expect(columnHide(input)).toBe(expected);
  });
});

describe("filterData (exported helper of the toolbar search, no production caller in Table Lite)", () => {
  const ROWS: any[] = [
    { [ORI]: "0", name: "Alice", note: null, n: 7 },
    { [ORI]: "1", name: "Bob", note: "Has ALICE inside", n: 8 },
    { [ORI]: "2", name: "Carol", note: undefined, n: 70 },
  ];
  const NO_FILTER = { filters: [], stackType: "and" };
  const equalsOperator = { filter: (wanted: unknown, actual: unknown) => wanted === actual };
  const filterOf = (columnKey: string, filterValue: unknown) => ({ columnKey, filterValue, operator: equalsOperator });

  test("without a search value and without filters returns the very same rows", () => {
    expect(filterData(ROWS, "", NO_FILTER, true)).toBe(ROWS);
  });

  test("the search is case-insensitive, covers every value and survives null and undefined cells", () => {
    expect(filterData(ROWS, "alice", NO_FILTER, false).map((r) => r.name)).toEqual(["Alice", "Bob"]);
    expect(filterData(ROWS, "7", NO_FILTER, false).map((r) => r.name)).toEqual(["Alice", "Carol"]);
  });

  test("a search without a match returns no rows", () => {
    expect(filterData(ROWS, "zzz", NO_FILTER, false)).toEqual([]);
  });

  test("filters are ignored while showFilter is off", () => {
    expect(filterData(ROWS, "", { filters: [filterOf("name", "Bob")], stackType: "and" }, false)).toBe(ROWS);
  });

  test("stack type 'and' keeps rows that meet every condition", () => {
    const filter = { filters: [filterOf("name", "Bob"), filterOf("n", 8)], stackType: "and" };
    expect(filterData(ROWS, "", filter, true).map((r) => r.name)).toEqual(["Bob"]);
    const conflicting = { filters: [filterOf("name", "Bob"), filterOf("n", 7)], stackType: "and" };
    expect(filterData(ROWS, "", conflicting, true)).toEqual([]);
  });

  test("stack type 'or' keeps rows that meet one condition", () => {
    const filter = { filters: [filterOf("name", "Bob"), filterOf("n", 70)], stackType: "or" };
    expect(filterData(ROWS, "", filter, true).map((r) => r.name)).toEqual(["Bob", "Carol"]);
    expect(filterData(ROWS, "", { filters: [filterOf("name", "nobody")], stackType: "or" }, true)).toEqual([]);
  });

  test("an unknown stack type keeps every row", () => {
    expect(filterData(ROWS, "", { filters: [filterOf("name", "nobody")], stackType: "xor" }, true)).toEqual(ROWS);
  });

  test("a search and a filter apply one after the other", () => {
    const filter = { filters: [filterOf("n", 8)], stackType: "and" };
    expect(filterData(ROWS, "alice", filter, true).map((r) => r.name)).toEqual(["Bob"]);
  });
});

describe("sortData", () => {
  const ROWS = [
    { id: 2, name: "bob", team: "x" },
    { id: 1, name: "Carol", team: "y" },
    { id: 3, name: "alice", team: "x" },
  ];
  const SORTABLE = { id: { sortable: true }, name: { sortable: true }, team: { sortable: false } };

  test("adds the origin index to every row and keeps the order without a sorter", () => {
    const result = sortData(ROWS, SORTABLE, []);
    expect(result.map((r) => r[ORI])).toEqual(["0", "1", "2"]);
    expect(result.map((r) => r.id)).toEqual([2, 1, 3]);
    expect(ROWS[0]).not.toHaveProperty(ORI);
  });

  test("sorts numbers ascending and descending, keeping the origin index of each row", () => {
    expect(sortData(ROWS, SORTABLE, [{ column: "id", desc: false }]).map((r) => [r.id, r[ORI]])).toEqual([
      [1, "1"],
      [2, "0"],
      [3, "2"],
    ]);
    expect(sortData(ROWS, SORTABLE, [{ column: "id", desc: true }]).map((r) => r.id)).toEqual([3, 2, 1]);
  });

  test("compares strings without regard to case", () => {
    expect(sortData(ROWS, SORTABLE, [{ column: "name" }]).map((r) => r.name)).toEqual(["alice", "bob", "Carol"]);
  });

  test("a sorter on a column that is not sortable is dropped while another sorter still applies (precondition of COV-DEF-276)", () => {
    // honouring team (ascending) would put the two "x" rows, ids 2 and 3, before the "y" row, id 1
    expect(sortData(ROWS, SORTABLE, [{ column: "team", desc: false }, { column: "id" }]).map((r) => r.id)).toEqual([1, 2, 3]);
    expect(sortData(ROWS, SORTABLE, [{ column: "ghost" }, { column: "id" }]).map((r) => r.id)).toEqual([1, 2, 3]);
    expect(sortData(ROWS, SORTABLE, [{ desc: true }, { column: "id" }]).map((r) => r.id)).toEqual([1, 2, 3]);
  });

  // COV-DEF-276: a sorter that names no sortable column crashes instead of being ignored (plans/coverage-defects.md)
  describe.each([
    ["a column that is not sortable", [{ column: "team", desc: true }]],
    ["a column that does not exist", [{ column: "ghost" }]],
    ["no column", [{ desc: true }]],
  ])("a sorter naming %s", (_name, sorter) => {
    it.failing("COV-DEF-276 leaves the rows in their original order", () => {
      expect(sortData(ROWS, SORTABLE, sorter).map((r) => r.id)).toEqual([2, 1, 3]);
    });
  });

  test("sorts by several columns in the order given", () => {
    const result = sortData(
      [
        { id: 1, team: "b" },
        { id: 2, team: "a" },
        { id: 3, team: "b" },
      ],
      { id: { sortable: true }, team: { sortable: true } },
      [{ column: "team" }, { column: "id", desc: true }]
    );
    expect(result.map((r) => r.id)).toEqual([2, 3, 1]);
  });
});

describe("tranToTableRecord and buildOriginIndex", () => {
  test("joins parent and child index with a dash", () => {
    expect(buildOriginIndex("2", "5")).toBe("2-5");
  });

  test("a flat row gets its origin index as a string", () => {
    expect(tranToTableRecord({ a: 1 }, 4)).toEqual({ a: 1, [ORI]: "4" });
  });

  test("children are converted recursively with a path index", () => {
    const result = tranToTableRecord({ a: 1, children: [{ a: 2, children: [{ a: 3 }] }, { a: 4 }] }, "1");
    expect(result).toEqual({
      a: 1,
      [ORI]: "1",
      children: [
        { a: 2, [ORI]: "1-0", children: [{ a: 3, [ORI]: "1-0-0" }] },
        { a: 4, [ORI]: "1-1" },
      ],
    });
  });

  test("a children key that is not an array is kept as plain data", () => {
    expect(tranToTableRecord({ children: "none" }, 0)).toEqual({ children: "none", [ORI]: "0" });
  });
});

/** The shape `getOriDisplayData` reads from a column: `render.wrap(params).comp[__COLUMN_DISPLAY_VALUE_FN](comp)`. */
function displayColumn(dataIndex: string, display: (params: any) => unknown) {
  return {
    dataIndex,
    render: {
      wrap: (params: any) => ({ comp: { [__COLUMN_DISPLAY_VALUE_FN]: () => display(params) } }),
    } as any,
  };
}

describe("getOriDisplayData", () => {
  const ROWS: any[] = [
    { [ORI]: "0", id: 10, name: "a" },
    { [ORI]: "1", id: 11, name: "b" },
    { [ORI]: "2", id: 12, name: "c" },
  ];

  test("builds one display row per record with the value each column displays", () => {
    const result = getOriDisplayData(ROWS, 10, [displayColumn("id", (p) => p.currentCell * 2), displayColumn("name", (p) => p.currentCell.toUpperCase())]);
    expect(result).toEqual([
      { [ORI]: "0", id: 20, name: "A" },
      { [ORI]: "1", id: 22, name: "B" },
      { [ORI]: "2", id: 24, name: "C" },
    ]);
  });

  test("the column sees the row without the origin index, its position on the page and its original index", () => {
    const seen: any[] = [];
    getOriDisplayData(ROWS, 2, [displayColumn("id", (p) => (seen.push(p), p.currentCell))]);
    expect(seen.map((p) => [p.currentIndex, p.currentOriginalIndex])).toEqual([
      [0, "0"],
      [1, "1"],
      [0, "2"],
    ]);
    expect(seen[0].currentRow).toEqual({ id: 10, name: "a" });
  });

  test("a column that displays null leaves the key out", () => {
    const result = getOriDisplayData(ROWS, 10, [displayColumn("id", () => null), displayColumn("name", (p) => p.currentCell)]);
    expect(result[0]).toEqual({ [ORI]: "0", name: "a" });
    expect(result[0]).not.toHaveProperty("id");
  });

  test("children rows are converted with the same columns", () => {
    const rows: any[] = [{ [ORI]: "0", id: 1, children: [{ [ORI]: "0-0", id: 2 }] }];
    const result = getOriDisplayData(rows, 10, [displayColumn("id", (p) => p.currentCell)]);
    expect(result).toEqual([{ [ORI]: "0", id: 1, children: [{ [ORI]: "0-0", id: 2 }] }]);
  });
});

describe("transformDispalyData", () => {
  test("renames the keys by title and drops the origin index", () => {
    expect(transformDispalyData([{ [ORI]: "0", id: 1 }], { id: "Identifier" })).toEqual([{ Identifier: 1 }]);
  });

  test("an empty title falls back to the key", () => {
    expect(transformDispalyData([{ id: 1 }], { id: "" })).toEqual([{ id: 1 }]);
  });

  test("children are renamed too", () => {
    const result = transformDispalyData([{ id: 1, children: [{ [ORI]: "0-0", id: 2 }] }], { id: "Identifier" });
    expect(result).toEqual([{ Identifier: 1, children: [{ Identifier: 2 }] }]);
  });

  // COV-DEF-277: a key that has no entry in the title dictionary (a hidden column) is kept (plans/coverage-defects.md)
  it.failing("COV-DEF-277 keeps only the columns of the dictionary", () => {
    expect(transformDispalyData([{ [ORI]: "0", id: 1, hiddenColumn: 2 }], { id: "Identifier" })).toEqual([{ Identifier: 1 }]);
  });
});

describe("getColumnsAggr", () => {
  const withParams = (compType: string) => ({ wrap: () => ({ compType }) }) as any;

  test("collects the unique non-empty tags of a tag column", () => {
    const data = [{ t: "a" }, { t: "b" }, { t: "a" }, { t: "" }, { t: null }];
    const aggr = getColumnsAggr(data, { t: withParams("tag") });
    expect(aggr.t.compType).toBe("tag");
    expect(aggr.t.uniqueTags).toEqual(["a", "b"]);
  });

  test("splits a status column value into its status and its text, unique by text", () => {
    const data = [{ s: "success Done" }, { s: "error Failed badly" }, { s: "success Done" }, { s: "warning" }];
    const aggr = getColumnsAggr(data, { s: withParams("badgeStatus") });
    expect(aggr.s.uniqueStatus).toEqual([
      { status: "success", text: "Done" },
      { status: "error", text: "Failed badly" },
      { status: "warning", text: "" },
    ]);
  });

  test("every column gets its distinct values, without null and undefined, deep-compared", () => {
    const data = [{ v: 1 }, { v: 1 }, { v: null }, {}, { v: { a: 1 } }, { v: { a: 1 } }, { v: 0 }];
    const aggr = getColumnsAggr(data, { v: withParams("text") });
    expect(aggr.v.uniqueValues).toEqual([1, { a: 1 }, 0]);
    expect(aggr.v).not.toHaveProperty("uniqueTags");
  });

  test("the distinct values are capped at 100", () => {
    const data = Array.from({ length: 150 }, (_x, i) => ({ v: i }));
    const aggr = getColumnsAggr(data, { v: withParams("number") });
    expect((aggr.v.uniqueValues as any[]).length).toBe(100);
    expect((aggr.v.uniqueValues as any[])[99]).toBe(99);
  });
});

describe("columnsToAntdFormat", () => {
  const onEvent = jest.fn();
  const convert = (
    columns: RawColumnType[],
    options: { sort?: any[]; columnSetting?: boolean; dynamic?: boolean; dynamicConfig?: string[]; aggr?: any; filters?: any } = {}
  ) =>
    columnsToAntdFormat(
      columns,
      options.sort ?? [],
      options.columnSetting ?? false,
      "middle",
      options.dynamic ?? false,
      options.dynamicConfig ?? [],
      options.aggr ?? {},
      onEvent,
      options.filters
    );
  const column = (value: Record<string, unknown>) =>
    buildColumn({ title: value.dataIndex, render: { compType: "text", comp: { text: "{{currentCell}}" } }, ...value }).getView();

  test("maps the column settings to the table column", () => {
    const [result] = convert([
      column({ dataIndex: "a", title: "A", align: "right", autoWidth: "fixed", width: 120, fixed: "left", className: "cls", dataTestId: "tid" }),
    ]);
    expect(result).toMatchObject({
      key: "a",
      titleText: "A",
      dataIndex: "a",
      align: "right",
      width: 120,
      fixed: "left",
      columnClassName: "cls",
      columnDataTestId: "tid",
    });
  });

  test("an auto width column has no width, a fixed one has it, and 'close' means not fixed", () => {
    const [auto, fixed] = convert([
      column({ dataIndex: "a", autoWidth: "auto", width: 99, fixed: "close" }),
      column({ dataIndex: "b", autoWidth: "fixed", width: 99, fixed: "right" }),
    ]);
    expect(auto.width).toBeUndefined();
    expect(auto.fixed).toBe(false);
    expect(fixed.width).toBe(99);
    expect(fixed.fixed).toBe("right");
  });

  test("a column is dropped when hidden, and a column set to temporary hide only while the column setting is on", () => {
    const hidden = column({ dataIndex: "h", hide: true });
    const temp = { ...column({ dataIndex: "t" }), tempHide: true };
    expect(convert([hidden, temp]).map((c) => c.key)).toEqual(["t"]);
    expect(convert([hidden, temp], { columnSetting: true }).map((c) => c.key)).toEqual([]);
  });

  test("the title is shown only when showTitle is on, with a dotted underline for a tooltip", () => {
    const shown = convert([column({ dataIndex: "a", title: "Shown", titleTooltip: "tip" })])[0];
    const hiddenTitle = convert([column({ dataIndex: "b", showTitle: false })])[0];
    expect(hiddenTitle.title).toBe("");
    render(<>{shown.title as any}</>);
    const span = screen.getByText("Shown");
    expect(span.style.borderBottom).toBe("1px dotted");
  });

  test("a title without a tooltip has no underline", () => {
    const [plain] = convert([column({ dataIndex: "a", title: "Plain" })]);
    render(<>{plain.title as any}</>);
    expect(screen.getByText("Plain").style.borderBottom).toBe("");
  });

  test("dynamic columns keep only the configured ones, in the configured order, custom ones by title", () => {
    const columns = [
      column({ dataIndex: "a" }),
      column({ dataIndex: "b" }),
      column({ dataIndex: "x1", title: "Custom", isCustom: true }),
      column({ dataIndex: "c" }),
    ];
    expect(convert(columns, { dynamic: true, dynamicConfig: ["c", "Custom", "a"] }).map((c) => c.key)).toEqual(["c", "x1", "a"]);
    expect(convert(columns, { dynamic: true, dynamicConfig: [] }).map((c) => c.key)).toEqual(["a", "b", "x1", "c"]);
    expect(convert(columns, { dynamic: false, dynamicConfig: ["c"] }).map((c) => c.key)).toEqual(["a", "b", "x1", "c"]);
  });

  test("fixed columns go to the edges whatever the dynamic order says", () => {
    const columns = [
      column({ dataIndex: "r", fixed: "right" }),
      column({ dataIndex: "m" }),
      column({ dataIndex: "l", fixed: "left" }),
    ];
    expect(convert(columns).map((c) => c.key)).toEqual(["l", "m", "r"]);
  });

  test("a sortable column carries the sorter priority and the current sort order", () => {
    const columns = [column({ dataIndex: "a", sortable: true }), column({ dataIndex: "b", sortable: true }), column({ dataIndex: "c" })];
    const result = convert(columns, { sort: [{ column: "b", desc: true }, { column: "a", desc: false }] });
    expect((result[0] as any).sortOrder).toBe("ascend");
    expect((result[1] as any).sortOrder).toBe("descend");
    expect((result[0] as any).sorter.multiple).toBeGreaterThan((result[1] as any).sorter.multiple);
    expect(result[2]).not.toHaveProperty("sorter");
    expect((result[0] as any).showSorterTooltip).toBe(false);
  });

  test("date and dateTime columns compare by timestamp, others leave the comparison to the table", () => {
    const date = column({ dataIndex: "d", sortable: true, render: { compType: "date", comp: { text: "{{currentCell}}" } } });
    const dateTime = column({ dataIndex: "t", sortable: true, render: { compType: "dateTime", comp: { text: "{{currentCell}}" } } });
    const text = column({ dataIndex: "x", sortable: true });
    const [d, t, x] = convert([date, dateTime, text]);
    // "2021-5-01" is after "2021-12-01" as text and before it as a date
    const early = { d: "2021-5-01", t: "2021-5-01 10:00:00" };
    const late = { d: "2021-12-01", t: "2021-12-01 09:00:00" };
    expect((d as any).sorter.compare(early, late)).toBeLessThan(0);
    expect((d as any).sorter.compare(late, early)).toBeGreaterThan(0);
    expect((t as any).sorter.compare(early, late)).toBeLessThan(0);
    expect((x as any).sorter.compare).toBeUndefined();
  });

  test("a filterable column offers its tags, else its distinct values, as filters, with the controlled selection", () => {
    const columns = [column({ dataIndex: "t", filterable: true }), column({ dataIndex: "v", filterable: true }), column({ dataIndex: "n", filterable: true })];
    const aggr = {
      t: { compType: "tag", uniqueTags: ["a", "b"], uniqueValues: ["ignored"] },
      v: { compType: "text", uniqueValues: [1, null] },
      n: { compType: "text", uniqueValues: [] },
    };
    const result = convert(columns, { aggr, filters: { t: ["a"] } }) as any[];
    expect(result[0].filters).toEqual([{ text: "a", value: "a" }, { text: "b", value: "b" }]);
    expect(result[0].filteredValue).toEqual(["a"]);
    expect(result[0].filterSearch).toBe(true);
    expect(result[0].filterMultiple).toBe(true);
    expect(result[1].filters).toEqual([{ text: "1", value: 1 }, { text: "null", value: null }]);
    expect(result[1].filteredValue).toBeNull();
    expect(result[2]).not.toHaveProperty("filters");
  });

  test("a column that is not filterable has no filter props even when candidates exist", () => {
    const [result] = convert([column({ dataIndex: "a" })], { aggr: { a: { compType: "text", uniqueValues: [1] } } });
    expect(result).not.toHaveProperty("filters");
  });

  test("at most 100 filter candidates are offered", () => {
    const uniqueValues = Array.from({ length: 130 }, (_x, i) => i);
    const [result] = convert([column({ dataIndex: "a", filterable: true })], { aggr: { a: { compType: "text", uniqueValues } } }) as any[];
    expect(result.filters).toHaveLength(100);
  });

  test("the cell render function gets the row without its origin index and the table settings", () => {
    const probe = { compType: "text", comp: { text: "{{currentCell}}|{{JSON.stringify(currentRow)}}|{{currentIndex}}|{{currentOriginalIndex}}" } };
    const [result] = convert([column({ dataIndex: "a", textOverflow: "ellipsis", render: probe })]) as any[];
    const record = { a: "cell", b: 2, [ORI]: "3" };
    render(<>{result.render("cell", record, 5)}</>);
    // the origin index is the number of the record, and it is not part of the row the cell sees
    expect(screen.getByText('cell|{"a":"cell","b":2}|5|3')).toBeInTheDocument();
  });
});

describe("onTableChange", () => {
  const dispatch = jest.fn();
  const onTableEvent = jest.fn();
  const call = (extra: any, sorter: any = [], filters: any = {}) =>
    onTableChange({} as any, filters, sorter, extra, dispatch as any, onTableEvent as any);

  test("a single sorter becomes the sort value and raises sortChange", () => {
    call({ action: "sort" }, { column: { dataIndex: "name" }, order: "descend" });
    expect(dispatch).toHaveBeenCalledWith(changeChildAction("sort", [{ column: "name", desc: true }], true));
    expect(onTableEvent).toHaveBeenCalledWith("sortChange");
  });

  test("several sorters keep their order, and a cleared sorter (no column) is skipped", () => {
    call({ action: "sort" }, [
      { column: { dataIndex: "a" }, order: "ascend" },
      { column: undefined, order: undefined },
      { column: { dataIndex: "b" }, order: "descend" },
    ]);
    expect(dispatch).toHaveBeenCalledWith(
      changeChildAction("sort", [{ column: "a", desc: false }, { column: "b", desc: true }], true)
    );
  });

  test("clearing the only sorter sets an empty sort", () => {
    call({ action: "sort" }, { column: undefined, order: undefined });
    expect(dispatch).toHaveBeenCalledWith(changeChildAction("sort", [], true));
    expect(onTableEvent).toHaveBeenCalledWith("sortChange");
  });

  test("filters keep the columns that have selected values and raise filterChange", () => {
    call({ action: "filter" }, [], { a: ["x", "y"], b: null, c: [] });
    expect(dispatch).toHaveBeenCalledWith(changeChildAction("headerFilters", { a: ["x", "y"] }, true));
    expect(onTableEvent).toHaveBeenCalledWith("filterChange");
  });

  test("clearing every filter dispatches an empty filter state", () => {
    call({ action: "filter" }, [], { a: null });
    expect(dispatch).toHaveBeenCalledWith(changeChildAction("headerFilters", {}, true));
  });

  test("a paginate action does nothing", () => {
    call({ action: "paginate" });
    expect(dispatch).not.toHaveBeenCalled();
    expect(onTableEvent).not.toHaveBeenCalled();
  });
});

describe("calcColumnWidth", () => {
  test("never narrower than the minimum", () => {
    expect(calcColumnWidth("a", [{ a: "b" }])).toBe(COL_MIN_WIDTH);
    expect(calcColumnWidth("a", [])).toBe(COL_MIN_WIDTH);
  });

  test("ten pixels per ascii character of the widest cell, plus ten", () => {
    // 12 characters: 120 + 10
    expect(calcColumnWidth("a", [{ a: "abcdefghijkl" }, { a: "ab" }])).toBe(130);
  });

  test("twenty pixels per character of a multi-byte string", () => {
    // 5 characters of 3 bytes: 100 + 10
    expect(calcColumnWidth("a", [{ a: "日本語日本" }])).toBe(110);
  });

  test("the title can be the widest part", () => {
    // title of 14 characters: 140 + 10
    expect(calcColumnWidth("averyverylongtt", [{ averyverylongtt: "x" }])).toBe(160);
  });

  test("a falsy cell counts as the minimum width and numbers are measured as text", () => {
    expect(calcColumnWidth("n", [{ n: 0 }, { n: null }, { n: 123456 }])).toBe(70);
  });

  test("never wider than the maximum", () => {
    expect(calcColumnWidth("a", [{ a: "x".repeat(200) }])).toBe(COL_MAX_WIDTH);
  });
});

describe("genSelectionParams", () => {
  const ROWS: any[] = [
    { [ORI]: "4", id: 1 },
    { [ORI]: "7", id: 2 },
  ];

  test("describes the selected row by its position and original index", () => {
    expect(genSelectionParams(ROWS, "7")).toEqual({ currentRow: { id: 2 }, currentIndex: 1, currentOriginalIndex: 7 });
  });

  test("a selection that is not in the rows gives nothing", () => {
    expect(genSelectionParams(ROWS, "9")).toBeUndefined();
    expect(genSelectionParams([], "0")).toBeUndefined();
  });

  test("missing rows give nothing", () => {
    expect(genSelectionParams(undefined as any, "0")).toBeUndefined();
  });
});

describe("supportChildrenTree", () => {
  test("is true when the first row has a children array", () => {
    expect(supportChildrenTree([{ a: 1, children: [] }])).toBe(true);
  });

  test("is false for rows without children, an empty table and a children value that is not an array", () => {
    expect(supportChildrenTree([{ a: 1 }])).toBe(false);
    expect(supportChildrenTree([])).toBeFalsy();
    expect(supportChildrenTree([{ children: "x" }])).toBe(false);
  });
});
