import { fireEvent, render } from "@testing-library/react";
import { MemoryRouter, Route } from "react-router-dom";
import { stubMatchMedia } from "test/browser.test.helpers";
import { ResizeableTable } from "./ResizeableTable";
import { OB_ROW_ORI_INDEX } from "./tableUtils";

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

function renderTable(props: Record<string, unknown> = {}, route = "/") {
  stubMatchMedia(false);
  const onCellClick = jest.fn();
  const view = render(
    <MemoryRouter initialEntries={[route]}>
      <Route path={["/apps/:applicationId/:viewMode", "/"]}>
        <ResizeableTable<any>
          columns={[column("a"), column("b")]}
          dataSource={DATA}
          rowKey={OB_ROW_ORI_INDEX}
          viewModeResizable={false}
          visibleResizables={false}
          rowColorFn={(() => "") as any}
          rowHeightFn={(() => "") as any}
          columnsStyle={STYLE}
          rowStyle={{} as any}
          onCellClick={onCellClick}
          {...(props as any)}
        />
      </Route>
    </MemoryRouter>
  );
  return { view, onCellClick, handles: () => view.container.querySelectorAll<HTMLElement>("thead th > span") };
}

describe("the header", () => {
  test("shows the title of every column with a resize handle, in the editor", () => {
    const t = renderTable();
    expect(Array.from(t.view.container.querySelectorAll("thead th")).map((th) => th.textContent)).toEqual(["A", "B"]);
    expect(t.handles()).toHaveLength(2);
  });

  test("a published app has no handles unless viewModeResizable is on", () => {
    expect(renderTable({}, "/apps/app1/view").handles()).toHaveLength(0);
    expect(renderTable({}, "/apps/app1/preview").handles()).toHaveLength(0);
    expect(renderTable({ viewModeResizable: true }, "/apps/app1/view").handles()).toHaveLength(2);
  });

  test("the editor route keeps its handles whatever viewModeResizable says", () => {
    expect(renderTable({}, "/apps/app1/edit").handles()).toHaveLength(2);
  });

  test("a column without a title has no handle", () => {
    const t = renderTable({ columns: [column("a", { titleText: undefined }), column("b")] });
    expect(t.handles()).toHaveLength(1);
  });

  test("the column and header classes and test ids come from the column", () => {
    const t = renderTable({ columns: [column("a", { columnClassName: "col-a", columnDataTestId: "id-a" })] });
    expect(t.view.container.querySelector("th.col-a")).not.toBeNull();
    expect(t.view.container.querySelector('th[data-testid="id-a"]')).not.toBeNull();
    expect(t.view.container.querySelector("td.col-a")).not.toBeNull();
    expect(t.view.container.querySelector('td[data-testid="id-a"]')).not.toBeNull();
  });
});

describe("resizing", () => {
  const colWidths = (container: HTMLElement) => Array.from(container.querySelectorAll<HTMLElement>("colgroup col")).map((c) => c.style.width);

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
    // the column width is the one the table was given again once the drag is over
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

describe("cells", () => {
  test("a click on a cell reports the title and the data index of its column", () => {
    const t = renderTable();
    fireEvent.click(t.view.container.querySelectorAll("tbody tr.ant-table-row")[1].querySelectorAll("td")[1]);
    expect(t.onCellClick).toHaveBeenCalledWith("b-title", "b");
  });
});
