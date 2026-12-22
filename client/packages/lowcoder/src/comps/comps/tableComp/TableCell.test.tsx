import { fireEvent, render } from "@testing-library/react";
import { useContext } from "react";
import { defaultTheme } from "@lowcoder-ee/constants/themeConstants";
import { TableCellView } from "./TableCell";
import { TableCellContext } from "./tableContext";
import { OB_ROW_ORI_INDEX } from "./tableUtils";

/** Every css rule of the document whose selector names a class of `element`, as text. */
function cssOf(element: Element): string {
  const classes = Array.from(element.classList);
  return Array.from(document.styleSheets)
    .flatMap((sheet) => Array.from(sheet.cssRules))
    .map((rule) => rule.cssText)
    .filter((text) => classes.some((cls) => text.includes(`.${cls}`)))
    .join("\n");
}

const COLUMN_STYLE: any = { background: "", margin: "", text: "", border: "", radius: "", textSize: "", textWeight: "", fontFamily: "", fontStyle: "" };
const COLUMNS_STYLE: any = { margin: "1px", text: "#111111", border: "#222222", radius: "3px", textSize: "15px", textWeight: "bold", fontFamily: "serif", fontStyle: "italic" };
const LINK_STYLE: any = { text: "#0000ff", hoverText: "#00ff00", activeText: "#ff0000" };
const RECORD: any = { id: 7, [OB_ROW_ORI_INDEX]: "3" };

type Props = Partial<React.ComponentProps<typeof TableCellView>>;

function cell(props: Props = {}) {
  const rowColorFn = jest.fn(() => "");
  const rowHeightFn = jest.fn(() => "");
  const cellColorFn = jest.fn(() => "");
  const view = render(
    <table>
      <tbody>
        <tr>
          <TableCellView
            record={RECORD}
            title="id"
            rowIndex={2}
            rowColorFn={rowColorFn as any}
            rowHeightFn={rowHeightFn as any}
            cellColorFn={cellColorFn as any}
            columnsStyle={COLUMNS_STYLE}
            columnStyle={COLUMN_STYLE}
            rowStyle={{}}
            linkStyle={LINK_STYLE}
            tableSize="middle"
            {...props}
          >
            <span>content</span>
          </TableCellView>
        </tr>
      </tbody>
    </table>
  );
  const td = view.container.querySelector("td") as HTMLElement;
  return { view, td, css: () => cssOf(td), rowColorFn, rowHeightFn, cellColorFn };
}

describe("the colour functions", () => {
  test("get the row, its position, its original index and the column", () => {
    const { rowColorFn, rowHeightFn, cellColorFn } = cell();
    const rowArgs = { currentRow: RECORD, currentIndex: 2, currentOriginalIndex: "3", columnTitle: "id" };
    expect(rowColorFn).toHaveBeenCalledWith(rowArgs);
    expect(rowHeightFn).toHaveBeenCalledWith(rowArgs);
    expect(cellColorFn).toHaveBeenCalledWith({ currentCell: 7, currentRow: RECORD });
  });

  test("the cell colour wins over the row colour, which wins over the column background", () => {
    const withColors = (cellColor: string, rowColor: string, background: string) =>
      cell({
        cellColorFn: (() => cellColor) as any,
        rowColorFn: (() => rowColor) as any,
        columnStyle: { ...COLUMN_STYLE, background },
      }).css();
    expect(withColors("#010101", "#020202", "#030303")).toContain("background: #010101");
    expect(withColors("", "#020202", "#030303")).toContain("background: #020202");
    expect(withColors("", "", "#030303")).toContain("background: #030303");
    expect(withColors("", "", "")).toContain("background: inherit");
  });
});

describe("style precedence", () => {
  test("the column style wins for margin, text, border, radius and text size; the table's column style fills the gaps", () => {
    const own = cell({ columnStyle: { ...COLUMN_STYLE, margin: "9px", text: "#999999", border: "#888888", radius: "9px", textSize: "20px" }, tableSize: "small" }).css();
    expect(own).toContain("margin: 9px");
    expect(own).toContain("color: #999999");
    expect(own).toContain("border-color: #888888");
    expect(own).toContain("border-radius: 9px");
    expect(own).toContain("font-size: 20px !important");
    const shared = cell({ tableSize: "small" }).css();
    expect(shared).toContain("margin: 1px");
    expect(shared).toContain("color: #111111");
    expect(shared).toContain("border-color: #222222");
    expect(shared).toContain("border-radius: 3px");
    expect(shared).toContain("font-size: 15px !important");
  });

  test("the table's column style wins for weight, family and font style", () => {
    const css = cell({ columnStyle: { ...COLUMN_STYLE, textWeight: "300", fontFamily: "mono", fontStyle: "normal" }, tableSize: "middle" }).css();
    expect(css).toContain("font-weight: bold");
    expect(css).toContain("font-family: serif");
    expect(css).toContain("font-style: italic !important");
  });
});

describe("table sizes", () => {
  test.each([
    { tableSize: "small", fontSize: "14px", minHeight: "14px", maxHeight: "28px" },
    { tableSize: "middle", fontSize: "16px", minHeight: "24px", maxHeight: "48px" },
    { tableSize: "large", fontSize: "18px", minHeight: "48px", maxHeight: "96px" },
  ])("$tableSize: default text size $fontSize, min height $minHeight, scrolls up to $maxHeight", ({ tableSize, fontSize, minHeight, maxHeight }) => {
    const css = cell({ tableSize, columnStyle: { ...COLUMN_STYLE }, columnsStyle: { ...COLUMNS_STYLE, textSize: defaultTheme.textSize } }).css();
    expect(css).toContain(`font-size: ${fontSize} !important`);
    expect(css).toContain(`min-height: ${minHeight}`);
    expect(css).toContain(`max-height: ${maxHeight}`);
    expect(css).toContain("overflow-y: auto");
  });

  test("a row height from the expression replaces the default heights", () => {
    const css = cell({ tableSize: "small", rowHeightFn: (() => "60px") as any }).css();
    expect(css).toContain("min-height: 60px");
    expect(css).toContain("max-height: 60px");
  });

  test("an auto height table does not cap the height", () => {
    const css = cell({ tableSize: "middle", autoHeight: true }).css();
    expect(css).not.toContain("max-height");
    expect(cell({ tableSize: "large", autoHeight: true }).css()).not.toContain("max-height");
    expect(cell({ tableSize: "small", autoHeight: true }).css()).not.toContain("max-height");
  });
});

describe("alignment", () => {
  test.each([
    ["left", "flex-start"],
    ["center", "center"],
    ["right", "flex-end"],
  ] as const)("%s", (align, justify) => {
    const css = cell({ customAlign: align }).css();
    expect(css).toContain(`text-align: ${align}`);
    expect(css).toContain(`justify-content: ${justify}`);
  });

  test("defaults to left", () => {
    expect(cell().css()).toContain("text-align: left");
  });
});

describe("links", () => {
  test("take the colours of the link style", () => {
    const css = cell().css();
    expect(css).toContain("color: #0000ff");
    expect(css).toContain("color: #00ff00");
    expect(css).toContain("color: #ff0000");
  });
});

describe("states", () => {
  test("a loading cell shows a skeleton instead of its content", () => {
    const { td } = cell({ loading: true });
    expect(td.querySelector(".ant-skeleton")).not.toBeNull();
    expect(td.textContent).not.toContain("content");
  });

  test("without a record the cell is a plain td with its content", () => {
    const { td } = cell({ record: undefined as any });
    expect(td.textContent).toBe("content");
    expect(td.className).toBe("");
  });

  test("a child can switch the cell to editing, which hides the expand icon", () => {
    function Toggle() {
      const { isEditing, setIsEditing } = useContext(TableCellContext);
      return <button onClick={() => setIsEditing(!isEditing)}>{String(isEditing)}</button>;
    }
    const view = render(
      <table>
        <tbody>
          <tr>
            <TableCellView
              record={RECORD}
              title="id"
              rowIndex={0}
              rowColorFn={(() => "") as any}
              rowHeightFn={(() => "") as any}
              cellColorFn={(() => "") as any}
              columnsStyle={COLUMNS_STYLE}
              columnStyle={COLUMN_STYLE}
              rowStyle={{}}
              linkStyle={LINK_STYLE}
            >
              <Toggle />
            </TableCellView>
          </tr>
        </tbody>
      </table>
    );
    const td = view.container.querySelector("td") as HTMLElement;
    expect(cssOf(td)).toContain("display: initial");
    fireEvent.click(view.getByRole("button"));
    expect(view.getByRole("button").textContent).toBe("true");
    expect(cssOf(td)).toContain("display: none");
    expect(cssOf(td)).toContain("margin: 0px");
  });
});
