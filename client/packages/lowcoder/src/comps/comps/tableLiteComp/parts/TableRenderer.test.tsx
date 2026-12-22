import { render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { stubMatchMedia } from "test/browser.test.helpers";
import TableRenderer from "./TableRenderer";
import { OB_ROW_ORI_INDEX } from "../tableUtils";

const STYLE: any = { background: "", margin: "", text: "", border: "", radius: "", textSize: "", textWeight: "", fontFamily: "", fontStyle: "" };
const ROW_STYLE: any = { background: "", alternateBackground: "", selectedRowBackground: "", hoverRowBackground: "", border: "", borderWidth: "", borderStyle: "" };
const HEADER_STYLE: any = {};

const column = (dataIndex: string, width?: number): any => ({
  key: dataIndex,
  dataIndex,
  title: dataIndex,
  titleText: dataIndex,
  width,
  style: STYLE,
  linkStyle: { text: "", hoverText: "", activeText: "" },
  cellColorFn: () => "",
});
const rows = (n: number) => Array.from({ length: n }, (_x, i) => ({ a: `a${i}`, [OB_ROW_ORI_INDEX]: String(i) }));

function renderRenderer(props: Record<string, unknown> = {}) {
  stubMatchMedia(false);
  return render(
    <MemoryRouter>
      <TableRenderer<any>
        mode="AUTO"
        heights={{ bodyHeight: undefined, canVirtualize: false }}
        virtualizationConfig={{ enabled: false, itemHeight: 40, threshold: 50 }}
        columns={[column("a", 100), column("b", 30), column("c")]}
        dataSource={rows(3)}
        rowKey={OB_ROW_ORI_INDEX}
        viewModeResizable={false}
        rowColorFn={(() => "") as any}
        rowHeightFn={(() => "") as any}
        columnsStyle={STYLE}
        onCellClick={() => {}}
        style={STYLE}
        headerStyle={HEADER_STYLE}
        rowStyle={ROW_STYLE}
        showHeader
        {...(props as any)}
      />
    </MemoryRouter>
  );
}
const bodyHeightOf = (container: HTMLElement) => (container.querySelector(".ant-table-body") as HTMLElement | null)?.style.maxHeight ?? "";
const scrollWidthOf = (container: HTMLElement) => (container.querySelector("table") as HTMLElement).style.width;

describe("auto mode", () => {
  test("draws every row and scrolls horizontally over the sum of the column widths", () => {
    const { container } = renderRenderer();
    expect(container.querySelectorAll("tbody tr.ant-table-row")).toHaveLength(3);
    // 100 and 30 as given, the minimum width (55) for the column without one
    expect(scrollWidthOf(container)).toBe("185px");
  });

  test("the scroll width is the sum of the given widths when every column has one", () => {
    const { container } = renderRenderer({ columns: [column("a", 100), column("b", 30), column("c", 70)] });
    expect(scrollWidthOf(container)).toBe("200px");
  });

  test("a column whose width is not a positive number counts with the minimum width", () => {
    const { container } = renderRenderer({ columns: [column("a", 0), column("b", -5), column("c", 100)] });
    expect(scrollWidthOf(container)).toBe("210px");
  });

  test("never virtualizes, whatever the heights say", () => {
    const { container } = renderRenderer({
      heights: { bodyHeight: 800, canVirtualize: true },
      virtualizationConfig: { enabled: true, itemHeight: 40, threshold: 50 },
      dataSource: rows(80),
    });
    expect(container.querySelector(".ant-table-tbody-virtual")).toBeNull();
  });
});

describe("fixed mode", () => {
  const FIXED = { mode: "FIXED" as const };

  test("without any room for a body it draws the table the auto way", () => {
    const { container } = renderRenderer({ ...FIXED, heights: { bodyHeight: 0, canVirtualize: false } });
    expect(container.querySelectorAll("tbody tr.ant-table-row")).toHaveLength(3);
    expect(bodyHeightOf(container)).toBe("");
    const missing = renderRenderer({ ...FIXED, heights: { canVirtualize: false } });
    expect(missing.container.querySelectorAll("tbody tr.ant-table-row")).toHaveLength(3);
  });

  test("with room but without virtualization it draws all rows, scrolling horizontally only", () => {
    const { container } = renderRenderer({ ...FIXED, heights: { bodyHeight: 300, canVirtualize: true }, dataSource: rows(80) });
    expect(container.querySelector(".ant-table-tbody-virtual")).toBeNull();
    expect(container.querySelectorAll("tbody tr.ant-table-row")).toHaveLength(80);
  });

  test("virtual only when the virtualization is enabled and the heights allow it", () => {
    const enabled = { enabled: true, itemHeight: 40, threshold: 50 };
    const virtual = renderRenderer({ ...FIXED, heights: { bodyHeight: 300, canVirtualize: true }, virtualizationConfig: enabled, dataSource: rows(80) });
    expect(virtual.container.querySelector(".ant-table-tbody-virtual")).not.toBeNull();
    const drawn = virtual.container.querySelectorAll(".ant-table-tbody-virtual .ant-table-row").length;
    expect(drawn).toBeGreaterThan(0);
    expect(drawn).toBeLessThan(80);
    virtual.unmount();
    const tooShort = renderRenderer({ ...FIXED, heights: { bodyHeight: 300, canVirtualize: false }, virtualizationConfig: enabled, dataSource: rows(80) });
    expect(tooShort.container.querySelector(".ant-table-tbody-virtual")).toBeNull();
  });
});

describe("an unknown mode", () => {
  test("is drawn like the auto mode", () => {
    const { container } = renderRenderer({ mode: "SOMETHING" });
    expect(container.querySelectorAll("tbody tr.ant-table-row")).toHaveLength(3);
    expect(scrollWidthOf(container)).toBe("185px");
  });
});
