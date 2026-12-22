import { fireEvent, waitFor } from "@testing-library/react";
import { setupUser } from "test/user.test.helpers";
import { restoreProperty } from "test/teardown.test.helpers";
import { saveDataAsFile } from "util/fileUtils";
import { bodyRows, col, mountTable, PEOPLE, rowOf, styleRule } from "./tableLite.test.helpers";
jest.mock("util/fileUtils", () => ({ ...jest.requireActual("util/fileUtils"), saveDataAsFile: jest.fn() }));

// the data of the tests that list columns by hand: a key without a column makes the table add the column
const ID_NAME = JSON.stringify(PEOPLE.map(({ id, name }) => ({ id, name })));

describe("summary rows", () => {
  const SUMMARY = (extra: Record<string, unknown> = {}) => ({
    showSummary: true,
    summaryRows: "2",
    data: JSON.stringify(PEOPLE.map(({ id, name }) => ({ id, name }))),
    columns: [
      col("id", {
        summaryColumns: [
          { render: { compType: "text", comp: { text: "Total" } }, align: "right", cellColor: "#ff0000", cellTooltip: "sum" },
          { render: { compType: "text", comp: { text: "Average" } } },
          {},
        ],
      }),
      col("name", { summaryColumns: [{ render: { compType: "text", comp: { text: "{{'x'.repeat(2)}}" } } }, {}, {}] }),
    ],
    ...extra,
  });
  const summaryRows = (container: HTMLElement) =>
    Array.from(container.querySelectorAll("tfoot tr")).map((tr) => Array.from(tr.querySelectorAll("td")).map((td) => td.textContent));

  test("draws the configured number of summary rows with the text of each summary cell", async () => {
    const t = await mountTable(SUMMARY());
    expect(summaryRows(t.view.container)).toEqual([["Total", "xx"], ["Average", ""]]);
  });

  test("a summary cell has its alignment and colour", async () => {
    const t = await mountTable(SUMMARY());
    const cell = t.view.container.querySelector("tfoot tr td") as HTMLElement;
    expect(window.getComputedStyle(cell.firstElementChild as HTMLElement).justifyContent).toBe("flex-end");
    expect(window.getComputedStyle(cell).background).toContain("rgb(255, 0, 0)");
  });

  test("no summary is drawn while it is off", async () => {
    const t = await mountTable(SUMMARY({ showSummary: false }));
    expect(t.view.container.querySelector("tfoot")).toBeNull();
  });

  test("hidden columns have no summary cell, and the check box column gets an empty one", async () => {
    const hidden = await mountTable(SUMMARY({ columns: SUMMARY().columns.map((c, i) => (i === 1 ? { ...c, hide: true } : c)) }));
    expect(summaryRows(hidden.view.container)[0]).toEqual(["Total"]);
    hidden.view.unmount();
    const multi = await mountTable(SUMMARY({ selection: { mode: "multiple" }, summaryRows: "1" }));
    expect(summaryRows(multi.view.container)[0]).toEqual(["", "Total", "xx"]);
  });

  test("the padding of a summary cell follows the size of the table", async () => {
    const paddingOf = async (size: string) => {
      const t = await mountTable(SUMMARY({ size, summaryRows: "1" }));
      const cell = t.view.container.querySelector("tfoot tr td") as HTMLElement;
      const padding = styleRule(cell, " >div")?.getPropertyValue("padding");
      t.view.unmount();
      return padding;
    };
    expect(await paddingOf("small")).toBe("1px 8px");
    expect(await paddingOf("middle")).toBe("8px 8px");
    expect(await paddingOf("large")).toBe("16px 16px");
  });

  test("a summary cell of a table with a fixed row height scrolls instead of growing", async () => {
    const t = await mountTable(SUMMARY({ size: "middle", autoHeight: "fixed", summaryRows: "1" }));
    const cell = t.view.container.querySelector("tfoot tr td") as HTMLElement;
    expect(styleRule(cell, " >div")?.getPropertyValue("max-height")).toBe("48px");
  });

  test("dynamic columns restrict the summary to the configured columns", async () => {
    const t = await mountTable(SUMMARY({ dynamicColumn: true, dynamicColumnConfig: '["name"]', summaryRows: "1" }));
    expect(summaryRows(t.view.container)[0]).toEqual(["xx"]);
  });
});

describe("cell colours", () => {
  const COLUMNS = [col("id", { background: "#0000ff" }), col("name", { cellColor: { color: "{{currentCell === 'Bob' ? '#ff0000' : ''}}" } })];
  const backgroundOf = (cell: Element) => styleRule(cell)?.getPropertyValue("background");
  const cells = (container: HTMLElement, key: string) => Array.from(rowOf(container, key).querySelectorAll("td"));

  test("a cell colour beats the row colour, which beats the colour of the column", async () => {
    const t = await mountTable({ data: ID_NAME, columns: COLUMNS, rowColor: { color: "{{currentIndex === 1 || currentIndex === 2 ? '#00ff00' : ''}}" } });
    // row 1 (Bob): the cell colour of the name column wins, the id cell has the row colour
    const [idBob, nameBob] = cells(t.view.container, "1");
    expect(backgroundOf(nameBob)).toBe("#FF0000");
    expect(backgroundOf(idBob)).toBe("#00FF00");
    // row 2 (Carol): the row colour wins over the column colour
    const [idCarol, nameCarol] = cells(t.view.container, "2");
    expect(backgroundOf(idCarol)).toBe("#00FF00");
    expect(backgroundOf(nameCarol)).toBe("#00FF00");
    // row 0 (Alice): no row colour, the id cell has the colour of its column, the name cell takes the row's
    const [idAlice, nameAlice] = cells(t.view.container, "0");
    expect(backgroundOf(idAlice)).toBe("#0000FF");
    expect(backgroundOf(nameAlice)).toBe("inherit");
  });

  test("the row colour function gets the row and the column it is asked for", async () => {
    const t = await mountTable({ rowColor: { color: "{{currentRow.team === 'blue' && columnTitle === 'name' ? '#ff00ff' : ''}}" } });
    const [id, name] = cells(t.view.container, "1");
    expect(backgroundOf(name)).toBe("#FF00FF");
    expect(backgroundOf(id)).toBe("inherit");
  });
});

describe("row height", () => {
  const minHeightOf = (container: HTMLElement) => {
    const cell = rowOf(container, "0").querySelector("td") as HTMLElement;
    return styleRule(cell, " >div")?.getPropertyValue("min-height") ?? "";
  };

  let tall: Awaited<ReturnType<typeof mountTable>>;
  beforeEach(async () => {
    tall = await mountTable({ size: "middle", rowHeight: { height: "60px" } });
  });

  test("the row height setting is evaluated and the cells have their own rule (precondition of COV-DEF-279)", () => {
    expect(bodyRows(tall.view.container)).toHaveLength(5);
    expect(tall.table().children.rowHeight.children.height.getView()).toBe("60px");
    expect(styleRule(rowOf(tall.view.container, "0").querySelector("td") as Element, " >div")).toBeDefined();
  });

  // COV-DEF-279: the cell never gets the table size, so the row height setting has no effect (plans/coverage-defects.md)
  it.failing("COV-DEF-279 gives the cells the height of the row height setting", () => {
    expect(minHeightOf(tall.view.container)).toBe("60px");
  });
});

describe("column resizing", () => {
  const FIXED = { data: JSON.stringify([{ id: 1, name: "a" }]), columns: [col("id", { autoWidth: "fixed", width: "100" }), col("name")] };
  const colWidths = (container: HTMLElement) => Array.from(container.querySelectorAll<HTMLElement>("colgroup col")).map((c) => c.style.width);

  test("dragging the handle of a header cell widens the column and fixes its width", async () => {
    const t = await mountTable(FIXED);
    const handles = t.view.container.querySelectorAll<HTMLElement>("thead th > span");
    expect(handles).toHaveLength(2);
    expect(colWidths(t.view.container)[0]).toBe("100px");
    fireEvent.mouseDown(handles[0], { clientX: 100 });
    fireEvent.mouseMove(document, { clientX: 140 });
    expect(colWidths(t.view.container)[0]).toBe("140px");
    fireEvent.mouseUp(document, { clientX: 140 });
    await waitFor(() => expect(t.table().children.columns.getView()[0].getView().width).toBe(140));
    expect(t.table().children.columns.getView()[0].getView().autoWidth).toBe("fixed");
  });
});

describe("tree data", () => {
  const TREE = [
    { id: 1, name: "root", children: [{ id: 11, name: "child a" }, { id: 12, name: "child b" }] },
    { id: 2, name: "leaf" },
  ];

  test("rows with children can be expanded in place, and the children are rows of the table", async () => {
    const user = setupUser();
    const t = await mountTable({ data: JSON.stringify(TREE), columns: [col("id"), col("name")] });
    expect(bodyRows(t.view.container).map((r) => r[1])).toEqual(["root", "leaf"]);
    await user.click(t.view.container.querySelector(".ant-table-row-expand-icon") as HTMLElement);
    await t.settle();
    expect(bodyRows(t.view.container).map((r) => r[1])).toEqual(["root", "child a", "child b", "leaf"]);
    expect(rowOf(t.view.container, "0-1")).not.toBeNull();
  });

  test("data without children has no tree icon", async () => {
    const t = await mountTable({ data: JSON.stringify([{ id: 1, name: "a" }]), columns: [col("id"), col("name")] });
    expect(t.view.container.querySelector(".ant-table-row-expand-icon")).toBeNull();
  });
});

describe("a fixed height table", () => {
  const rowsOf = (n: number) => Array.from({ length: n }, (_x, i) => ({ id: i, name: `n${i}` }));
  const HEIGHT_PX = 900;

  function stubClientHeight(height: number) {
    restoreProperty(Element.prototype, "clientHeight", Object.getOwnPropertyDescriptor(Element.prototype, "clientHeight"));
    Object.defineProperty(Element.prototype, "clientHeight", { configurable: true, get: () => height });
  }
  const fixedTable = (rows: number, extra: Record<string, unknown> = {}) =>
    mountTable({ data: JSON.stringify(rowsOf(rows)), columns: [col("id"), col("name")], autoHeight: "fixed", pagination: { pageSize: "80" }, ...extra });

  test("draws a virtual table when the container is tall enough and there are 50 rows", async () => {
    stubClientHeight(HEIGHT_PX);
    const t = await fixedTable(50);
    await waitFor(() => expect(t.view.container.querySelector(".ant-table-tbody-virtual")).not.toBeNull());
  });

  test("draws an ordinary table below 50 rows, whatever the height", async () => {
    stubClientHeight(HEIGHT_PX);
    const t = await fixedTable(49);
    await t.settle();
    expect(t.view.container.querySelector(".ant-table-tbody-virtual")).toBeNull();
    expect(bodyRows(t.view.container)).toHaveLength(49);
  });

  test("draws an ordinary table when the container is too short to virtualize", async () => {
    stubClientHeight(100);
    const t = await fixedTable(60);
    await t.settle();
    expect(t.view.container.querySelector(".ant-table-tbody-virtual")).toBeNull();
    expect(bodyRows(t.view.container)).toHaveLength(60);
  });

  test("a container that has no height yet still draws the rows", async () => {
    stubClientHeight(0);
    const t = await fixedTable(60);
    await t.settle();
    expect(bodyRows(t.view.container)).toHaveLength(60);
  });

  test("the toolbar space of a fixed toolbar is taken from the height of the body", async () => {
    // 140 pixels: 100 for the body only without the 48 of the toolbar
    stubClientHeight(141 + 48 - 1);
    const sticky = await fixedTable(60, { toolbar: { fixedToolbar: true, position: "below" } });
    await sticky.settle();
    expect(sticky.view.container.querySelector(".ant-table-tbody-virtual")).toBeNull();
    sticky.view.unmount();
    const loose = await fixedTable(60, { toolbar: { fixedToolbar: false } });
    await waitFor(() => expect(loose.view.container.querySelector(".ant-table-tbody-virtual")).not.toBeNull());
  });
});

