import { render } from "@testing-library/react";
import styled from "styled-components";
import { TableHeaderStyleType, TableStyleType } from "comps/controls/styleControlConstants";
import { defaultTheme } from "@lowcoder-ee/constants/themeConstants";
import { PrimaryColor } from "constants/style";
import { getTableBaseStyles } from "./tableBaseStyles";
import { getTableHeaderStyles } from "./tableHeaderStyles";

/** Every rule styled-components wrote for the probe: selector (without the generated class) and its declarations. */
function rulesOf(element: Element): Array<{ selector: string; style: CSSStyleDeclaration }> {
  const classes = Array.from(element.classList).map((cls) => `.${cls}`);
  const rules: Array<{ selector: string; style: CSSStyleDeclaration }> = [];
  for (const sheet of Array.from(document.styleSheets)) {
    for (const rule of Array.from((sheet as CSSStyleSheet).cssRules)) {
      if (!(rule instanceof CSSStyleRule)) continue;
      const cls = classes.find((c) => rule.selectorText.startsWith(c));
      if (cls) rules.push({ selector: rule.selectorText.slice(cls.length).trim().replace(/\s*>\s*/g, ">"), style: rule.style });
    }
  }
  return rules;
}

const findRule = (rules: ReturnType<typeof rulesOf>, selector: string) =>
  rules.find((r) => r.selector === selector.replace(/\s*>\s*/g, ">"))?.style;

const HEADER_STYLE = {
  headerBackground: "#112233",
  border: "#445566",
  borderWidth: "2px",
  headerText: "#778899",
  margin: "3px",
  textSize: "17px",
  textWeight: "700",
  fontFamily: "Courier",
  fontStyle: "italic",
} as unknown as TableHeaderStyleType;

function renderHeader(style: TableHeaderStyleType, visibleResizables: boolean) {
  const Probe = styled.div`
    ${getTableHeaderStyles(style, visibleResizables)}
  `;
  const { container, unmount } = render(<Probe />);
  const rules = rulesOf(container.firstElementChild as Element);
  unmount();
  return rules;
}

describe("getTableHeaderStyles", () => {
  const HEADER_ROW = ".ant-table > .ant-table-container table > .ant-table-thead > tr";
  const HEADER_CELL = `${HEADER_ROW} > th`;

  it("paints the header row and lets the cells show it through", () => {
    const rules = renderHeader(HEADER_STYLE, true);
    expect(findRule(rules, HEADER_ROW)?.background).toBe("#112233");
    expect(findRule(rules, HEADER_CELL)?.background).toBe("transparent");
  });

  it("gives the header cells the border and text of the style", () => {
    const cell = findRule(renderHeader(HEADER_STYLE, true), HEADER_CELL);
    expect(cell?.getPropertyValue("border-color")).toBe("#445566");
    expect(cell?.getPropertyValue("border-width")).toBe("2px");
    expect(cell?.color).toBe("#778899");
  });

  it("draws the column separator only when the columns can be resized", () => {
    const separator = (visible: boolean) => findRule(renderHeader(HEADER_STYLE, visible), `${HEADER_CELL}::before`);
    expect(separator(true)?.width).toBe("1px");
    expect(separator(false)?.width).toBe("0px");
  });

  it("keeps the sort arrows readable: grey on the default dark text, the header text colour otherwise", () => {
    const sorter = (headerText: string) =>
      findRule(renderHeader({ ...HEADER_STYLE, headerText } as TableHeaderStyleType, true), `${HEADER_CELL} > .ant-table-column-sorters > .ant-table-column-sorter`)?.color;
    expect(sorter(defaultTheme.textDark)).toBe("#bfbfbf");
    expect(sorter("#778899")).toBe("#778899");
  });

  it("darkens the header of a sortable column on hover", () => {
    const hover = findRule(renderHeader(HEADER_STYLE, true), `${HEADER_CELL}.ant-table-column-has-sorters:hover`);
    expect(hover?.getPropertyValue("background-color")).toBe("#0B1520");
  });
});

describe("getTableBaseStyles", () => {
  const style = { background: "#abcdef" } as unknown as TableStyleType;
  const rules = () => {
    const Probe = styled.div`
      ${getTableBaseStyles(style)}
    `;
    const { container, unmount } = render(<Probe />);
    const found = rulesOf(container.firstElementChild as Element);
    unmount();
    return found;
  };

  it("takes the table background from the style", () => {
    expect(findRule(rules(), ".ant-table")?.background).toBe("#abcdef");
  });

  it("colours the expand icon with the primary colour", () => {
    expect(findRule(rules(), ".ant-table-row-expand-icon")?.color).toBe(PrimaryColor);
  });

  it("moves the expand icon of a smaller table up to the middle of its shorter rows", () => {
    const all = rules();
    const top = (size: string) => findRule(all, `.ant-table${size} .ant-table-cell-with-append .ant-table-row-expand-icon`)?.top;
    expect(top("")).toBe("18px");
    expect(top(".ant-table-middle")).toBe("14px");
    expect(top(".ant-table-small")).toBe("10px");
  });
});
