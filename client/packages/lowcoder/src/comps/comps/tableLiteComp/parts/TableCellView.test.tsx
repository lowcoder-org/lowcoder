import { render, screen } from "@testing-library/react";
import { defaultTheme } from "@lowcoder-ee/constants/themeConstants";
import TableCellView from "./TableCellView";
import { OB_ROW_ORI_INDEX } from "../tableUtils";
import { styleRule } from "../tableLite.test.helpers";

const EMPTY_STYLE: any = {
  background: "",
  margin: "",
  text: "",
  border: "",
  radius: "",
  textSize: "",
  textWeight: "",
  fontFamily: "",
  fontStyle: "",
};
const LINK_STYLE: any = { text: "#111111", hoverText: "#222222", activeText: "#333333" };
const RECORD = { [OB_ROW_ORI_INDEX]: "7", name: "Alice" };

type Props = Partial<React.ComponentProps<typeof TableCellView>>;

function renderCell(props: Props = {}) {
  const rowColorFn = jest.fn(() => "");
  const rowHeightFn = jest.fn(() => "");
  const cellColorFn = jest.fn(() => "");
  const view = render(
    <table>
      <tbody>
        <tr>
          <TableCellView
            record={RECORD}
            title="name"
            rowIndex={3}
            rowColorFn={rowColorFn as any}
            rowHeightFn={rowHeightFn as any}
            cellColorFn={cellColorFn as any}
            columnsStyle={EMPTY_STYLE}
            columnStyle={EMPTY_STYLE}
            linkStyle={LINK_STYLE}
            {...props}
          >
            <div>cell content</div>
          </TableCellView>
        </tr>
      </tbody>
    </table>
  );
  const td = view.container.querySelector("td") as HTMLElement;
  return { view, td, rowColorFn, rowHeightFn, cellColorFn, props: props as any };
}
const ruleOf = (td: HTMLElement) => styleRule(td)!;
const contentRule = (td: HTMLElement) => styleRule(td, " >div")!;

describe("a cell without a record (the header of a group, a placeholder row)", () => {
  test("is a plain cell with its children and no styling", () => {
    const { td, rowColorFn } = renderCell({ record: undefined, "data-x": "kept" } as any);
    expect(td.textContent).toBe("cell content");
    expect(td.getAttribute("data-x")).toBe("kept");
    expect(styleRule(td)).toBeUndefined();
    expect(rowColorFn).not.toHaveBeenCalled();
  });
});

describe("the colour functions", () => {
  test("the row colour and height functions get the row, its position and original index and the column", () => {
    const { rowColorFn, rowHeightFn } = renderCell();
    const expected = { currentRow: RECORD, currentIndex: 3, currentOriginalIndex: "7", columnTitle: "name" };
    expect(rowColorFn).toHaveBeenCalledWith(expected);
    expect(rowHeightFn).toHaveBeenCalledWith(expected);
  });

  test("the cell colour function gets the cell value of its column and the row", () => {
    const { cellColorFn } = renderCell();
    expect(cellColorFn).toHaveBeenCalledWith({ currentCell: "Alice", currentRow: RECORD });
  });

  test("the cell colour wins over the row colour, which wins over the column background", () => {
    const all = renderCell({
      cellColorFn: (() => "#ff0000") as any,
      rowColorFn: (() => "#00ff00") as any,
      columnStyle: { ...EMPTY_STYLE, background: "#0000ff" },
    });
    expect(ruleOf(all.td).getPropertyValue("background")).toBe("#ff0000");
    all.view.unmount();
    const rowAndColumn = renderCell({ rowColorFn: (() => "#00ff00") as any, columnStyle: { ...EMPTY_STYLE, background: "#0000ff" } });
    expect(ruleOf(rowAndColumn.td).getPropertyValue("background")).toBe("#00ff00");
    rowAndColumn.view.unmount();
    const column = renderCell({ columnStyle: { ...EMPTY_STYLE, background: "#0000ff" } });
    expect(ruleOf(column.td).getPropertyValue("background")).toBe("#0000ff");
  });

  test("a cell without any colour inherits the background of its row", () => {
    expect(ruleOf(renderCell().td).getPropertyValue("background")).toBe("inherit");
  });
});

describe("style of the column against the style of all columns", () => {
  const COLUMN = { ...EMPTY_STYLE, margin: "1px", text: "#010101", border: "#020202", radius: "3px", textWeight: "100", fontFamily: "Col", fontStyle: "italic" };
  const ALL = { ...EMPTY_STYLE, margin: "9px", text: "#090909", border: "#080808", radius: "7px", textWeight: "900", fontFamily: "All", fontStyle: "normal" };

  test("margin, colour, border and radius come from the column first", () => {
    const { td } = renderCell({ columnStyle: COLUMN, columnsStyle: ALL });
    expect(contentRule(td).getPropertyValue("margin")).toBe("1px");
    expect(contentRule(td).getPropertyValue("color")).toBe("#010101");
    expect(ruleOf(td).getPropertyValue("border-color")).toBe("#020202");
    expect(ruleOf(td).getPropertyValue("border-radius")).toBe("3px");
  });

  test("weight, font family and font style of the style of all columns come first", () => {
    const { td } = renderCell({ columnStyle: COLUMN, columnsStyle: ALL });
    expect(contentRule(td).getPropertyValue("font-weight")).toBe("900");
    expect(contentRule(td).getPropertyValue("font-family")).toBe("All");
  });

  test("an empty setting falls back to the other style", () => {
    const { td } = renderCell({ columnStyle: EMPTY_STYLE, columnsStyle: ALL });
    expect(contentRule(td).getPropertyValue("margin")).toBe("9px");
    expect(contentRule(td).getPropertyValue("color")).toBe("#090909");
    expect(ruleOf(td).getPropertyValue("border-color")).toBe("#080808");
    const column = renderCell({ columnStyle: COLUMN, columnsStyle: EMPTY_STYLE });
    expect(contentRule(column.td).getPropertyValue("font-weight")).toBe("100");
    expect(contentRule(column.td).getPropertyValue("font-family")).toBe("Col");
  });

  test("the link colours come from the link style", () => {
    const { td } = renderCell();
    // the rule of the links of this very cell: one of the selectors of the rule is the cell class followed by `>div >a` and the state
    const linkColor = (state: string) => {
      const wanted = Array.from(td.classList).map((cls) => `.${cls} >div >a${state}`);
      for (const sheet of Array.from(document.styleSheets)) {
        for (const rule of Array.from((sheet as CSSStyleSheet).cssRules)) {
          if (rule instanceof CSSStyleRule && rule.selectorText.split(",").some((sel) => wanted.includes(sel.trim()))) {
            return rule.style.getPropertyValue("color");
          }
        }
      }
      return undefined;
    };
    expect(linkColor("")).toBe("#111111");
    expect(linkColor(":hover")).toBe("#222222");
    expect(linkColor(":active")).toBe("#333333");
  });
});

describe("alignment", () => {
  test.each([
    { align: "left" as const, flex: "flex-start" },
    { align: "center" as const, flex: "center" },
    { align: "right" as const, flex: "flex-end" },
  ])("$align text puts the content at $flex", ({ align, flex }) => {
    const { td } = renderCell({ customAlign: align });
    expect(ruleOf(td).getPropertyValue("text-align")).toBe(align);
    expect(contentRule(td).getPropertyValue("justify-content")).toBe(flex);
  });

  test("without an alignment the text is left", () => {
    const { td } = renderCell();
    expect(ruleOf(td).getPropertyValue("text-align")).toBe("left");
    expect(contentRule(td).getPropertyValue("justify-content")).toBe("flex-start");
  });
});

describe("table sizes", () => {
  test.each([
    { size: "small", padding: "1px 8px", font: "14px !important", minHeight: "14px", maxHeight: "28px" },
    { size: "middle", padding: "8px 8px", font: "16px !important", minHeight: "24px", maxHeight: "48px" },
    { size: "large", padding: "16px 16px", font: "18px !important", minHeight: "48px", maxHeight: "96px" },
  ])("$size: padding, default font size and row height limits", ({ size, padding, font, minHeight, maxHeight }) => {
    const { td } = renderCell({ tableSize: size, columnStyle: { ...EMPTY_STYLE, textSize: defaultTheme.textSize } });
    const rule = contentRule(td);
    expect(rule.getPropertyValue("padding")).toBe(padding);
    expect(rule.getPropertyValue("font-size")).toContain(font.split(" ")[0]);
    expect(rule.getPropertyValue("min-height")).toBe(minHeight);
    expect(rule.getPropertyValue("max-height")).toBe(maxHeight);
    expect(rule.getPropertyValue("overflow-y")).toBe("auto");
  });

  test("a row height setting replaces both limits", () => {
    const { td } = renderCell({ tableSize: "middle", rowHeightFn: (() => "60px") as any });
    expect(contentRule(td).getPropertyValue("min-height")).toBe("60px");
    expect(contentRule(td).getPropertyValue("max-height")).toBe("60px");
  });

  test("an auto height row has no maximum height and does not scroll", () => {
    const { td } = renderCell({ tableSize: "large", autoHeight: true });
    expect(contentRule(td).getPropertyValue("max-height")).toBe("");
    expect(contentRule(td).getPropertyValue("overflow-y")).toBe("");
  });

  test("a text size that is not the theme default is used as it is", () => {
    const { td } = renderCell({ tableSize: "small", columnStyle: { ...EMPTY_STYLE, textSize: "21px" } });
    expect(contentRule(td).getPropertyValue("font-size")).toContain("21px");
  });

  test("a cell without a table size has no size rules", () => {
    const { td } = renderCell();
    expect(contentRule(td).getPropertyValue("padding")).toBe("");
  });
});

describe("loading", () => {
  test("a skeleton replaces the content of every cell while the table loads", () => {
    const { td } = renderCell({ loading: true, tableSize: "middle" });
    expect(screen.queryByText("cell content")).toBeNull();
    expect(td.querySelector(".ant-skeleton")).not.toBeNull();
  });

  test.each(["small", "middle", "large"])("the skeleton of a %s table is drawn", (size) => {
    const { td } = renderCell({ loading: true, tableSize: size });
    expect(td.querySelector(".ant-skeleton-button")).not.toBeNull();
  });

  test("a cell that is not loading shows its content", () => {
    renderCell({ loading: false });
    expect(screen.getByText("cell content")).toBeInTheDocument();
  });
});
