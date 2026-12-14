import { ColumnComp } from "comps/comps/tableComp/column/tableColumnComp";
import { evalAndReduce } from "comps/utils";
import _ from "lodash";
import { changeValueAction, fromValue, wrapChildAction } from "lowcoder-core";
import { MemoryRouter } from "react-router-dom";
import { MockTableComp } from "./mockTableComp";
import { TableComp } from "./tableComp";
import { EMPTY_ROW } from "./tableConstants";

test("test column", () => {
  const columnData = {
    title: "name",
    // editable: true, // TODO: change to boolean
  };
  let comp = new ColumnComp({ value: columnData });
  comp = evalAndReduce(comp);
  const columnOutput = comp.getView();
  expect(columnOutput.title).toEqual(columnData.title);
  // expect(columnOutput.editable).toEqual(columnData.editable);
});

test("test column render", () => {
  const columnData = {
    render: {
      compType: "text" as const,
      comp: {
        text: "{{currentRow.id}}",
      },
    },
    // editable: true, // TODO: change to boolean
  };
  let comp = new ColumnComp({ value: columnData });
  comp = evalAndReduce(comp);
  const columnOutput = comp.getView();
  expect(
    (
      columnOutput
        .render(
          {
            currentCell: null,
            currentIndex: null,
            currentRow: { id: "hello" },
            currentOriginalIndex: null,
          },
          "0"
        )
        .getView()
        .view({}) as any
    ).props.normalView.props.value
  ).toEqual("hello");
  // FIXME: see what should be output if the input is wrong
  // expect(columnOutput.render()).toEqual("");
  // expect(columnOutput.render(null, "def")).toEqual("");
});

test("test table", async () => {
  // jest.setTimeout(1000);
  const tableData = {
    data: JSON.stringify([{ a: 1 }]),
    columns: [
      {
        dataIndex: "a",
        hide: true,
      },
      {
        title: "custom",
        dataIndex: "",
        isCustom: true,
      },
    ],
  };
  const exposingInfo: any = {
    query1: fromValue({ data: [{ q: 1 }] }),
    query2: fromValue({ data: [{ q2: 2 }] }),
  };
  let comp = new TableComp({
    dispatch: (action) => {
      comp = evalAndReduce(comp.reduce(action), exposingInfo);
    },
    value: tableData,
  });
  comp = evalAndReduce(comp);
  let columns = comp.children.columns.getView();
  expect(columns.length).toEqual(2);
  comp = evalAndReduce(comp.reduce(comp.changeChildAction("data", '[{"a":1, "c":2, "d":3}]')));
  await new Promise((r) => setTimeout(r, 20));
  columns = comp.children.columns.getView();
  expect(columns.length).toEqual(4);
  expect(columns[0].getView().dataIndex).toEqual("a");
  expect(columns[0].getView().hide).toBe(true);
  expect(columns[1].getView().title).toEqual("custom");
  expect(columns[2].getView().title).toEqual("c");
  expect(columns[3].getView().title).toEqual("d");
}, 1000);

// FIXME: add a single test for the click action of the table

function DebugContainer(props: any) {
  return (
    <MemoryRouter initialEntries={[{ pathname: "/", search: "?value=teresa_teng" }]}>
      {props.comp.getView()}
    </MemoryRouter>
  );
}

const MOCK_TABLE_COLUMNS = ["id", "name", "date", "department"];
const MOCK_TABLE_ROWS = 10;

test("test mock table render", () => {
  let comp = new MockTableComp({});
  comp = evalAndReduce(comp);
  expect(comp.children.columns.getView().map((c: any) => c.getView().dataIndex)).toEqual(MOCK_TABLE_COLUMNS);
  expect((comp.exposingValues as any)["displayData"]).toHaveLength(MOCK_TABLE_ROWS);
});

describe("a column whose own value is unchanged", () => {
  const TABLE = {
    data: JSON.stringify([{ id: 1, name: "a" }]),
    columns: [
      { dataIndex: "id", title: "id" },
      { dataIndex: "name", title: "name" },
    ],
  };
  const RENAMED_TITLE = "renamed";
  const FIRST_COLUMN = 0;
  const SECOND_COLUMN = 1;

  test("stays the same comp when another column changes", () => {
    const columnsOf = (table: any) => table.children.columns.getView();
    const before = evalAndReduce(new TableComp({ value: TABLE } as any));
    const after = evalAndReduce(
      before.reduce(
        wrapChildAction(
          "columns",
          wrapChildAction(String(SECOND_COLUMN), wrapChildAction("title", changeValueAction(RENAMED_TITLE, true)))
        )
      )
    );
    console.log("[tableComp] renamed column title", columnsOf(after)[SECOND_COLUMN].getView().title);
    expect(columnsOf(after)[SECOND_COLUMN].getView().title).toEqual(RENAMED_TITLE);
    expect(columnsOf(after)[FIRST_COLUMN]).toBe(columnsOf(before)[FIRST_COLUMN]);
    expect(evalAndReduce(after)).toBe(after);
  });
});

describe("the row shared by the cell color and tooltip contexts", () => {
  const SHOW_CELL = { compType: "text" as const, comp: { text: "{{currentCell}}" } };
  const WRITER = { color: "{{ (currentRow.leak = 'x', 'red') }}", tooltip: "{{ (currentRow.leak = 'x', 'tip') }}" };

  test("is one frozen object before any expression has read it", () => {
    expect(Object.isFrozen(EMPTY_ROW)).toBe(true);
  });

  test("is the row of every column, and a write into it is an expression error on that cell option only", () => {
    const first: any = evalAndReduce(new ColumnComp({ value: { title: "a", dataIndex: "a" } } as any));
    const writer: any = evalAndReduce(
      new ColumnComp({ value: { title: "w", dataIndex: "w", cellColor: { color: WRITER.color }, cellTooltip: { tooltip: WRITER.tooltip } } } as any)
    );
    const colorMessage = writer.children.cellColor.prevContextVal.color.msg;
    const tooltipMessage = writer.children.cellTooltip.prevContextVal.tooltip.msg;
    console.log("[column] shared row", first.children.cellColor.contextData.currentRow === EMPTY_ROW, colorMessage, tooltipMessage);
    expect(first.children.cellColor.contextData.currentRow).toBe(EMPTY_ROW);
    expect(writer.children.cellTooltip.contextData.currentRow).toBe(EMPTY_ROW);
    expect(colorMessage).toContain("not extensible");
    expect(tooltipMessage).toContain("not extensible");
    expect(Object.keys(EMPTY_ROW)).toEqual([]);
  });

  test("a write into it inside a table leaves the table, its rows and its other columns as they are", () => {
    const SIBLING = 0;
    const WRITING = 1;
    const table: any = evalAndReduce(
      new TableComp({
        value: {
          data: JSON.stringify([{ id: 1, name: "a" }]),
          columns: [
            { dataIndex: "id", title: "id", render: SHOW_CELL },
            { dataIndex: "name", title: "name", render: SHOW_CELL, cellColor: { color: WRITER.color }, cellTooltip: { tooltip: WRITER.tooltip } },
          ],
        },
      } as any)
    );
    const columns = table.children.columns.getView();
    const sibling: any = columns[SIBLING];
    const writing: any = columns[WRITING];
    const colorMessage = writing.children.cellColor.prevContextVal.color.msg;
    console.log("[table] columns", columns.length, "rows", table.exposingValues.displayData, "writer color", colorMessage);
    expect(columns).toHaveLength(2);
    expect(table.exposingValues.displayData).toEqual([{ id: 1, name: "a" }]);
    expect(colorMessage).toContain("not extensible");
    expect(writing.children.cellTooltip.prevContextVal.tooltip.msg).toContain("not extensible");
    expect(sibling.children.cellColor.contextData.currentRow).toBe(EMPTY_ROW);
    expect(sibling.children.cellColor.contextData.currentRow).not.toHaveProperty("leak");
    expect(sibling.children.cellColor.prevContextVal.color.msg ?? "").toBe("");
    expect(EMPTY_ROW).not.toHaveProperty("leak");
    expect(evalAndReduce(table)).toBe(table);
  });
});

test("test table data transform", () => {
  function getAndExpectTableData(expectDisplayDataLen: number, comp: any) {
    const exposingValues = comp.exposingValues;
    const displayData = exposingValues["displayData"];
    const data = comp.children.data.getView();
    const filteredData = comp.filterData;
    // Transform, sort, filter the raw data.
    expect(data.length).toEqual(3);
    expect(displayData.length).toEqual(expectDisplayDataLen);
    // displayData is keyed by the column titles and holds the visible columns only
    expect(displayData).toEqual(
      _.map(filteredData, (row: any) => ({ id: row.id, name: row.name, custom: row.ealekfg }))
    );
    return { transformedData: filteredData, data, displayData };
  }

  const tableData = {
    data: JSON.stringify([
      { id: 1, name: "gg" },
      { id: 5, name: "gg2" },
      { id: 3, name: "jjj" },
    ]),
    columns: [
      {
        title: "id",
        dataIndex: "id",
        isCustom: false,
        sortable: true,
        render: { compType: "text" as const, comp: { text: "{{currentCell}}" } },
      },
      {
        title: "name",
        dataIndex: "name",
        isCustom: false,
        render: { compType: "text" as const, comp: { text: "{{currentCell}}" } },
      },
      {
        title: "custom",
        dataIndex: "ealekfg",
        isCustom: true,
        render: {
          compType: "image" as const,
          comp: {
            src: "{{currentRow.id}}",
          },
        },
      },
    ],
  };
  let comp = new TableComp({
    dispatch: (action) => {
      comp = evalAndReduce(comp.reduce(action));
    },
    value: tableData,
  });
  comp = evalAndReduce(comp);
  // id sort
  comp = evalAndReduce(
    comp.reduce(
      comp.changeChildAction("sort", [
        {
          column: "id",
          desc: true,
        },
      ])
    )
  );
  let { transformedData, data, displayData } = getAndExpectTableData(3, comp);
  expect(transformedData.map((d: any) => d["id"])).toEqual([5, 3, 1]);
  // search
  comp = evalAndReduce(
    comp.reduce(
      comp.changeChildAction("searchText", "gg")
    )
  );
  getAndExpectTableData(2, comp);
  comp = evalAndReduce(comp.reduce(comp.changeChildAction("headerFilters", { name: ["gg2"] })));
  ({ transformedData } = getAndExpectTableData(1, comp));
  expect(transformedData.map((d: any) => d["name"])).toEqual(["gg2"]);
  comp = evalAndReduce(comp.reduce(comp.changeChildAction("headerFilters", {})));
  // filter
  comp = evalAndReduce(
    comp.reduce(
      comp.changeChildAction("toolbar", {
        showFilter: true,
        filter: {
          stackType: "and",
          filters: [
            {
              columnKey: "id",
              filterValue: "4",
              operator: "gt",
            },
            {
              columnKey: "id",
              filterValue: "5",
              operator: "lte",
            },
          ],
        },
      })
    )
  );
  getAndExpectTableData(1, comp);
});
