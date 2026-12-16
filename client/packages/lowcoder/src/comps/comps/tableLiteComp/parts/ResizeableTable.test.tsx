import { fireEvent, render } from "@testing-library/react";
import { MemoryRouter, Route } from "react-router-dom";
import { stubMatchMedia } from "test/browser.test.helpers";
import ResizeableTable from "./ResizeableTable";
import { OB_ROW_ORI_INDEX } from "../tableUtils";
import { styleRule } from "../tableLite.test.helpers";

// ResizeableTable is not imported by the table (the table draws through BaseTable, see TableRenderer); it is a complete
// component of its own and is tested as one.

const STYLE: any = { background: "", margin: "", text: "", border: "", radius: "", textSize: "", textWeight: "", fontFamily: "", fontStyle: "" };
const LINK_STYLE: any = { text: "", hoverText: "", activeText: "" };

const column = (dataIndex: string, extra: Record<string, unknown> = {}): any => ({
  key: dataIndex,
  dataIndex,
  title: dataIndex.toUpperCase(),
  titleText: `${dataIndex}-title`,
  width: 100,
  style: STYLE,
  linkStyle: LINK_STYLE,
  cellColorFn: () => "",
  ...extra,
});

const DATA = [
  { a: "a0", b: "b0", [OB_ROW_ORI_INDEX]: "0" },
  { a: "a1", b: "b1", [OB_ROW_ORI_INDEX]: "1" },
];

function renderTable(props: Record<string, unknown> = {}, route = "/apps/app1/edit") {
  stubMatchMedia(false);
  const onCellClick = jest.fn();
  const view = render(
    <MemoryRouter initialEntries={[route]}>
      <Route path="/apps/:applicationId/:viewMode">
        <ResizeableTable<any>
          columns={[column("a"), column("b")]}
          dataSource={DATA}
          rowKey={OB_ROW_ORI_INDEX}
          viewModeResizable={false}
          rowColorFn={(() => "") as any}
          rowHeightFn={(() => "") as any}
          columnsStyle={STYLE}
          onCellClick={onCellClick}
          {...(props as any)}
        />
      </Route>
    </MemoryRouter>
  );
  return { view, onCellClick, handles: () => view.container.querySelectorAll<HTMLElement>("thead th > span") };
}
const colWidths = (container: HTMLElement) => Array.from(container.querySelectorAll<HTMLElement>("colgroup col")).map((c) => c.style.width);

describe("the table", () => {
  test("shows the title of every column and a row per record", () => {
    const t = renderTable();
    expect(Array.from(t.view.container.querySelectorAll("thead th")).map((th) => th.textContent)).toEqual(["A", "B"]);
    expect(Array.from(t.view.container.querySelectorAll("tbody tr.ant-table-row")).map((tr) => tr.textContent)).toEqual(["a0b0", "a1b1"]);
    expect(t.handles()).toHaveLength(2);
  });

  test("the column and header classes and test ids come from the column", () => {
    const t = renderTable({ columns: [column("a", { columnClassName: "col-a", columnDataTestId: "id-a" })] });
    expect(t.view.container.querySelector("th.col-a")).not.toBeNull();
    expect(t.view.container.querySelector('th[data-testid="id-a"]')).not.toBeNull();
    expect(t.view.container.querySelector("td.col-a")).not.toBeNull();
    expect(t.view.container.querySelector('td[data-testid="id-a"]')).not.toBeNull();
  });

  test("a column without a width has the minimum width of 55", () => {
    const t = renderTable({ columns: [column("a", { width: undefined }), column("b", { width: 0 })] });
    expect(colWidths(t.view.container)).toEqual(["55px", "55px"]);
  });

  test("the cells get the table size it is given", () => {
    const small = renderTable({ size: "small" });
    const cell = small.view.container.querySelector("tbody tr.ant-table-row td") as HTMLElement;
    expect(styleRule(cell, " >div")?.getPropertyValue("padding")).toBe("1px 8px");
    small.view.unmount();
    const large = renderTable({ size: "large" });
    expect(styleRule(large.view.container.querySelector("tbody tr.ant-table-row td") as HTMLElement, " >div")?.getPropertyValue("padding")).toBe("16px 16px");
  });

  test("a click on a cell reports the title and the data index of its column", () => {
    const t = renderTable();
    fireEvent.click(t.view.container.querySelectorAll("tbody tr.ant-table-row")[1].querySelectorAll("td")[1]);
    expect(t.onCellClick).toHaveBeenCalledWith("b-title", "b");
  });

  test("the loading setting puts a skeleton in every cell", () => {
    const t = renderTable({ customLoading: true });
    expect(t.view.container.querySelectorAll("td .ant-skeleton")).toHaveLength(4);
  });
});

describe("resizing", () => {
  test("the column follows the drag, and the final width is handed to the column on release", () => {
    const onWidthResize = jest.fn();
    const t = renderTable({ columns: [column("a", { onWidthResize }), column("b")] });
    const [first] = Array.from(t.handles());
    fireEvent.mouseDown(first, { clientX: 100 });
    fireEvent.mouseMove(document, { clientX: 130 });
    expect(colWidths(t.view.container)[0]).toBe("130px");
    expect(onWidthResize).not.toHaveBeenCalled();
    fireEvent.mouseUp(document, { clientX: 130 });
    expect(onWidthResize).toHaveBeenCalledWith(130);
    expect(colWidths(t.view.container)[0]).toBe("100px");
  });

  test("a column that does not care about its width can still be dragged", () => {
    const t = renderTable();
    const [first] = Array.from(t.handles());
    fireEvent.mouseDown(first, { clientX: 10 });
    fireEvent.mouseMove(document, { clientX: 40 });
    expect(colWidths(t.view.container)[0]).toBe("130px");
    expect(() => fireEvent.mouseUp(document, { clientX: 40 })).not.toThrow();
    expect(colWidths(t.view.container)[0]).toBe("100px");
  });
});

describe("fixed height and virtual scrolling", () => {
  const manyRows = (n: number) => Array.from({ length: n }, (_x, i) => ({ a: `a${i}`, b: `b${i}`, [OB_ROW_ORI_INDEX]: String(i) }));
  const TALL_PX = 400;

  test("rows are drawn the ordinary way when the height is not fixed", () => {
    const t = renderTable({ dataSource: manyRows(60), containerHeight: TALL_PX });
    expect(t.view.container.querySelector(".ant-table-tbody-virtual")).toBeNull();
    expect(t.view.container.querySelectorAll("tbody tr.ant-table-row")).toHaveLength(60);
  });

  test("a fixed height table scrolls vertically inside the height it is given", () => {
    const t = renderTable({ dataSource: manyRows(10), isFixedHeight: true, containerHeight: TALL_PX });
    expect(t.view.container.querySelector(".ant-table-body")).not.toBeNull();
    expect((t.view.container.querySelector(".ant-table-body") as HTMLElement).style.maxHeight).toBe(`${TALL_PX}px`);
    expect(t.view.container.querySelector(".ant-table-tbody-virtual")).toBeNull();
  });

  test("a fixed height table with 50 rows is virtual, with 49 it is not", () => {
    const virtual = renderTable({ dataSource: manyRows(50), isFixedHeight: true, containerHeight: TALL_PX });
    expect(virtual.view.container.querySelector(".ant-table-tbody-virtual")).not.toBeNull();
    virtual.view.unmount();
    const plain = renderTable({ dataSource: manyRows(49), isFixedHeight: true, containerHeight: TALL_PX });
    expect(plain.view.container.querySelector(".ant-table-tbody-virtual")).toBeNull();
  });

  test("a fixed height table that has no height yet has no vertical scroll", () => {
    const t = renderTable({ dataSource: manyRows(10), isFixedHeight: true });
    expect((t.view.container.querySelector(".ant-table-body") as HTMLElement | null)?.style.maxHeight ?? "").toBe("");
  });

  test("a table without data has no virtual rows", () => {
    const t = renderTable({ dataSource: undefined, isFixedHeight: true, containerHeight: TALL_PX });
    expect(t.view.container.querySelector(".ant-table-tbody-virtual")).toBeNull();
  });
});
