import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { changeChildAction } from "lowcoder-core";
import copy from "copy-to-clipboard";
import { messageInstance } from "lowcoder-design/src/components/GlobalInstances";
import { stubMatchMedia, stubElementSizes } from "test/browser.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { registerRestorer } from "test/teardown.test.helpers";
import { recordedEvents, firedEvents } from "test/tableComp/tableEvents.test.helpers";
import { bodyRows, col, headerTitles, mountTable, PEOPLE, Rendered, rowOf } from "test/tableComp/tableView.test.helpers";
import { saveDataAsFile } from "util/fileUtils";

jest.mock("copy-to-clipboard");
jest.mock("lowcoder-design/src/components/GlobalInstances", () => ({
  ...jest.requireActual("lowcoder-design/src/components/GlobalInstances"),
  messageInstance: { warning: jest.fn() },
}));
jest.mock("util/fileUtils", () => ({ ...jest.requireActual("util/fileUtils"), saveDataAsFile: jest.fn() }));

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

  test("hidden columns have no summary cell, and a check box or expand column gets an empty one each", async () => {
    const hidden = await mountTable(SUMMARY({ columns: SUMMARY().columns.map((c, i) => (i === 1 ? { ...c, hide: true } : c)) }));
    expect(summaryRows(hidden.view.container)[0]).toEqual(["Total"]);
    hidden.view.unmount();
    const multi = await mountTable(SUMMARY({ selection: { mode: "multiple" }, expansion: { expandable: true }, summaryRows: "1" }));
    expect(summaryRows(multi.view.container)[0]).toEqual(["", "", "Total", "xx"]);
  });

  test("dynamic columns restrict the summary to the configured columns", async () => {
    const t = await mountTable(SUMMARY({ dynamicColumn: true, dynamicColumnConfig: '["name"]', summaryRows: "1" }));
    expect(summaryRows(t.view.container)[0]).toEqual(["xx"]);
  });
});


describe("column resizing", () => {
  const FIXED = { data: JSON.stringify([{ id: 1, name: "a" }]), columns: [col("id", { autoWidth: "fixed", width: "100" }), col("name")] };

  test("dragging the handle of a header cell widens the column and fixes its width", async () => {
    const t = await mountTable(FIXED);
    const handles = t.view.container.querySelectorAll<HTMLElement>("thead th > span");
    expect(handles).toHaveLength(2);
    fireEvent.mouseDown(handles[0], { clientX: 100 });
    fireEvent.mouseMove(document, { clientX: 140 });
    fireEvent.mouseUp(document, { clientX: 140 });
    await waitFor(() => expect(t.table().children.columns.getView()[0].getView().width).toBe(140));
    expect(t.table().children.columns.getView()[0].getView().autoWidth).toBe("fixed");
  });

  test("a click on the handle does not sort the column", async () => {
    const t = await mountTable({ data: FIXED.data, columns: [col("id", { autoWidth: "fixed", width: "100", sortable: true }), col("name")] });
    const handle = t.view.container.querySelector<HTMLElement>("thead th > span") as HTMLElement;
    fireEvent.click(handle);
    await t.settle();
    expect(t.values().sortColumns).toEqual([]);
    fireEvent.click(within(t.view.container.querySelector("thead") as HTMLElement).getByText("id"));
    await waitFor(() => expect(t.values().sortColumns).toEqual([{ column: "id", desc: false }]));
  });

  test("a column without a title is not resizable", async () => {
    const t = await mountTable({ ...FIXED, expansion: { expandable: true } });
    // the expand column header has no title: it is a plain header cell without a handle
    const headers = t.view.container.querySelectorAll("thead th");
    expect(headers.length).toBe(3);
    expect(headers[0].querySelector("span.react-resizable-handle, th > span")).toBeNull();
  });
});


describe("row and cell styling", () => {
  const STYLED = {
    data: JSON.stringify([{ id: 1, name: "Alice" }, { id: 2, name: "Bob" }]),
    columns: [col("id"), col("name", { cellColor: { color: "{{currentCell === 'Bob' ? '#00ff00' : ''}}" } })],
    rowColor: { color: "{{currentRow.id === 1 ? '#ff0000' : ''}}" },
    rowHeight: { height: "{{currentRow.id === 2 ? '60px' : ''}}" },
  };
  const cellAt = (t: Rendered, row: string, column: number) => rowOf(t.view.container, row).querySelectorAll("td")[column];

  test("the row colour, cell colour and row height come from their expressions", async () => {
    const t = await mountTable(STYLED);
    expect(window.getComputedStyle(cellAt(t, "0", 0)).background).toContain("rgb(255, 0, 0)");
    expect(window.getComputedStyle(cellAt(t, "1", 0)).background).not.toContain("rgb(255, 0, 0)");
    // a cell colour wins over the row colour
    expect(window.getComputedStyle(cellAt(t, "1", 1)).background).toContain("rgb(0, 255, 0)");
    expect(window.getComputedStyle(cellAt(t, "0", 1)).background).toContain("rgb(255, 0, 0)");
    // the row height of the second row reaches the cell content
    expect(window.getComputedStyle(cellAt(t, "1", 0).firstElementChild as HTMLElement).minHeight).toBe("60px");
    expect(window.getComputedStyle(cellAt(t, "0", 0).firstElementChild as HTMLElement).minHeight).not.toBe("60px");
  });

  test("a loading table draws skeletons instead of the cells", async () => {
    const t = await mountTable({ ...STYLED, loading: "true" });
    expect(t.view.container.querySelectorAll("tbody .ant-skeleton").length).toBe(4);
    expect(bodyRows(t.view.container).flat().join("")).not.toContain("Alice");
  });
});

