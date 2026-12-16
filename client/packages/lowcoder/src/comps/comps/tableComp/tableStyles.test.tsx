import { render } from "@testing-library/react";
import { defaultTheme } from "@lowcoder-ee/constants/themeConstants";
import { BackgroundWrapper, genLinerGradient, TableWrapper } from "./tableStyles";

/** Every css rule of the document whose selector names a class of `element`, as text. */
function cssOf(element: Element): string {
  const classes = Array.from(element.classList);
  return Array.from(document.styleSheets)
    .flatMap((sheet) => Array.from(sheet.cssRules))
    .map((rule) => rule.cssText)
    .filter((text) => classes.some((cls) => text.includes(`.${cls}`)))
    .join("\n");
}

const TABLE_STYLE: any = {
  background: "#101010",
  radius: "4px",
  padding: "3px",
  margin: "2px 6px",
  borderStyle: "solid",
  borderWidth: "1px",
  border: "#202020",
};
const HEADER_STYLE: any = {
  headerBackground: "#303030",
  border: "#404040",
  borderWidth: "2px",
  headerText: "#505050",
  margin: "1px",
  textSize: "13px",
  textWeight: "bold",
  fontFamily: "serif",
  fontStyle: "italic",
};
const ROW_STYLE: any = {
  background: "#111111",
  alternateBackground: "#222222",
  selectedRowBackground: "#333333",
  hoverRowBackground: "#444444",
};

const wrapper = (props: Record<string, unknown> = {}) => {
  const view = render(
    <TableWrapper
      $style={TABLE_STYLE}
      $headerStyle={HEADER_STYLE}
      $toolbarStyle={{} as any}
      $rowStyle={ROW_STYLE}
      $toolbarPosition="below"
      $fixedHeader={false}
      $fixedToolbar={false}
      $visibleResizables={false}
      {...(props as any)}
    />
  );
  return cssOf(view.container.firstElementChild as Element);
};

describe("genLinerGradient", () => {
  test("turns a colour into a flat gradient so that it can sit over a background image", () => {
    expect(genLinerGradient("#ff0000")).toBe("linear-gradient(#ff0000, #ff0000)");
    expect(genLinerGradient("rgba(0, 0, 0, 0.5)")).toBe("linear-gradient(rgba(0, 0, 0, 0.5), rgba(0, 0, 0, 0.5))");
  });

  test("leaves a value that is not a colour (an image or a gradient) as it is", () => {
    expect(genLinerGradient("linear-gradient(red, blue)")).toBe("linear-gradient(red, blue)");
    expect(genLinerGradient("url(x.png)")).toBe("url(x.png)");
  });
});

describe("BackgroundWrapper", () => {
  const css = (props: Record<string, unknown> = {}) => {
    const view = render(
      <BackgroundWrapper
        $style={TABLE_STYLE}
        $tableAutoHeight={false}
        $showHorizontalScrollbar={false}
        $showVerticalScrollbar={false}
        $fixedToolbar={false}
        {...(props as any)}
      />
    );
    return cssOf(view.container.firstElementChild as Element);
  };

  test("takes the table style", () => {
    const text = css();
    expect(text).toContain("background: #101010 !important");
    expect(text).toContain("border-radius: 4px !important");
    expect(text).toContain("padding: 3px !important");
    expect(text).toContain("border-style: solid !important");
    expect(text).toContain("border-width: 1px !important");
    expect(text).toContain("border-color: #202020 !important");
  });

  test("the height leaves room for the vertical margin", () => {
    // margin "2px 6px": 2px above and below
    expect(css()).toContain("height: calc(100% - (2px + 2px))");
    expect(css({ $style: { ...TABLE_STYLE, margin: "10px 0px" } })).toContain("height: calc(100% - (10px + 10px))");
  });

  test("the scrollbars that are off are hidden, those that are on are not", () => {
    const off = css();
    expect(off).toContain("div.simplebar-horizontal");
    expect(off).toContain("div.simplebar-vertical");
    const horizontalOnly = css({ $showHorizontalScrollbar: true });
    expect(horizontalOnly).toContain("overflow: auto !important");
    expect(horizontalOnly).not.toContain("div.simplebar-horizontal");
    expect(horizontalOnly).toContain("div.simplebar-vertical");
    const verticalOnly = css({ $showVerticalScrollbar: true });
    expect(verticalOnly).toContain("div.simplebar-horizontal");
    expect(verticalOnly).not.toContain("div.simplebar-vertical");
  });

  test("a fixed toolbar lets the scroll area size itself", () => {
    expect(css({ $fixedToolbar: true })).toContain("height: auto");
    expect(css({ $fixedToolbar: false })).not.toContain("height: auto");
  });
});

describe("TableWrapper", () => {
  test("styles the header with the header style, and rows with the row style", () => {
    const text = wrapper();
    expect(text).toContain("background: #303030");
    expect(text).toContain("color: #505050");
    expect(text).toContain("font-family: serif");
    expect(text).toContain("font-style: italic");
    expect(text).toContain("font-weight: bold");
    expect(text).toContain("linear-gradient(#111111, #111111)");
    expect(text).toContain("linear-gradient(#222222, #222222)");
    expect(text).toContain("linear-gradient(#333333, #333333)");
  });

  test("the hover background applies only when it is not transparent", () => {
    expect(wrapper()).toContain("linear-gradient(#444444, #444444) !important");
    expect(wrapper({ $rowStyle: { ...ROW_STYLE, hoverRowBackground: "transparent" } })).not.toContain("#444444");
  });

  test("a fixed header sticks to the top", () => {
    expect(wrapper({ $fixedHeader: true })).toMatch(/position: (-webkit-)?sticky/);
    expect(wrapper({ $fixedHeader: false })).not.toMatch(/position: (-webkit-)?sticky/);
  });

  test("the vertical row border follows the setting", () => {
    expect(wrapper({ $showRowGridBorder: true })).toContain("border-inline-end: 2px solid #404040 !important");
    expect(wrapper({ $showRowGridBorder: false })).toContain("border-inline-end: none !important");
  });

  test("the horizontal row border can be switched off", () => {
    expect(wrapper({ $showHRowGridBorder: false })).toContain("border-bottom: 0px");
    expect(wrapper({ $showHRowGridBorder: true })).not.toMatch(/tbody > tr > td\s*\{[^}]*border-bottom: 0px/);
  });

  test("the header padding follows the table size", () => {
    expect(wrapper({ $tableSize: "small" })).toContain("min-height: 14px");
    expect(wrapper({ $tableSize: "large" })).toContain("min-height: 48px");
    expect(wrapper({ $tableSize: "middle" })).toContain("padding: 8px 8px");
  });

  test("the resize marks of the header show only when the resizers are visible", () => {
    expect(wrapper({ $visibleResizables: true })).toContain("width: 1px !important");
    expect(wrapper({ $visibleResizables: false })).toContain("width: 0px !important");
  });

  test("the virtual scrollbars show only for a virtual table with that scrollbar", () => {
    const both = wrapper({ $isVirtual: true, $showVerticalScrollbar: true, $showHorizontalScrollbar: false });
    expect(both).toMatch(/virtual-scrollbar-vertical[^}]*\{[^}]*display: block !important/);
    expect(both).toMatch(/virtual-scrollbar-horizontal[^}]*\{[^}]*display: none !important/);
    const flat = wrapper({ $isVirtual: false, $showVerticalScrollbar: true, $showHorizontalScrollbar: true });
    expect(flat).not.toContain("display: block !important");
  });

  test("the sorter arrows are grey for the default header text and take any other header text colour", () => {
    expect(wrapper({ $headerStyle: { ...HEADER_STYLE, headerText: defaultTheme.textDark } })).toContain("color: #bfbfbf");
    expect(wrapper({ $headerStyle: { ...HEADER_STYLE, headerText: "#123456" } })).not.toContain("#bfbfbf");
  });
});
