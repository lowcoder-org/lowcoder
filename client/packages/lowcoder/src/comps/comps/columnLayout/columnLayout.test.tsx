import { screen } from "@testing-library/react";
import { trans } from "i18n";
import { sectionNames } from "lowcoder-design";
import { renderPropertyView } from "test/compHarness.test.helpers";
import {
  appDsl,
  gridItem,
  declaredStyle,
  presentTexts,
  renderApp,
  simpleContainerData,
} from "comps/comps/containerComp/containerFixtures.test.helpers";
import { ColumnLayoutComp } from "./columnLayout";
import { ColumnLayoutComp as ColumnLayoutFromIndex } from "./index";

const LAYOUT_ID = "col1";

function columnValue(overrides: Record<string, unknown> = {}) {
  return {
    columns: {
      manual: [
        { id: 0, key: "left", label: "Left" },
        { id: 1, key: "right", label: "Right" },
        { id: 2, key: "gone", label: "Gone", hidden: "true" },
      ],
    },
    containers: {
      0: simpleContainerData([{ id: "a", name: "leftText", text: "LEFT-CONTENT" }]),
      1: simpleContainerData([{ id: "b", name: "rightText", text: "RIGHT-CONTENT" }]),
      2: simpleContainerData([{ id: "c", name: "goneText", text: "GONE-CONTENT" }]),
    },
    ...overrides,
  };
}

async function renderColumns(overrides: Record<string, unknown> = {}, readOnly = false) {
  const rendered = await renderApp(appDsl([gridItem(LAYOUT_ID, "columnLayout", "columns1", columnValue(overrides))]), { readOnly });
  await screen.findByText("LEFT-CONTENT");
  return rendered;
}

/** The grid-template-columns that the layout was rendered with. */
function gridColumns() {
  return declaredStyle(screen.getByText("LEFT-CONTENT"), "grid-template-columns");
}

describe("column layout view", () => {
  it("is exported from its index", () => {
    expect(ColumnLayoutFromIndex).toBe(ColumnLayoutComp);
  });

  it.each([false, true])("renders the visible columns' comps and skips hidden columns (readOnly=%s)", async (readOnly) => {
    await renderColumns({}, readOnly);
    expect(screen.getByText("RIGHT-CONTENT")).toBeTruthy();
    expect(screen.queryByText("GONE-CONTENT")).toBeNull();
  });

  it("uses the column template as the grid columns when no column has a minimum width", async () => {
    await renderColumns({ templateColumns: "2fr 1fr" });
    expect(gridColumns()).toBe("2fr 1fr");
  });

  it("wraps flexible columns in minmax() with the column's minimum width", async () => {
    await renderColumns({
      templateColumns: "1fr 200px 50%",
      columns: { manual: [
        { id: 0, key: "left", label: "Left", minWidth: "100px" },
        { id: 1, key: "right", label: "Right", minWidth: "80px" },
        { id: 2, key: "third", label: "Third", minWidth: "10px" },
      ] },
    });
    expect(gridColumns()).toBe("minmax(100px, 1fr) minmax(80px, 200px) minmax(10px, 50%)");
  });

  it("leaves keywords, functions without spaces and unknown tokens as they are even with a minimum width", async () => {
    await renderColumns({
      templateColumns: "auto fit-content(200px) foo",
      columns: { manual: [
        { id: 0, key: "left", label: "Left", minWidth: "100px" },
        { id: 1, key: "right", label: "Right", minWidth: "100px" },
        { id: 2, key: "third", label: "Third", minWidth: "100px" },
      ] },
    });
    expect(gridColumns()).toBe("auto fit-content(200px) foo");
  });

  describe("a template with a function that contains spaces, with a minimum width on its column", () => {
    let columns: string | undefined;

    beforeEach(async () => {
      await renderColumns({
        templateColumns: "calc(50% - 10px) 7fr",
        columns: { manual: [
          { id: 0, key: "left", label: "Left", minWidth: "100px" },
          { id: 1, key: "right", label: "Right" },
        ] },
      });
      columns = gridColumns();
    });

    it("precondition: the template reached the grid, with its unaffected 7fr track", () => {
      expect(columns).toContain("7fr");
    });

    // COV-DEF-152: a column template with a function that contains spaces is split inside the function (plans/coverage-defects.md)
    it.failing("COV-DEF-152 keeps the function whole, as the code comment says functions are never wrapped", () => {
      expect(columns).toBe("calc(50% - 10px) 7fr");
    });
  });

  it("leaves a column without a minimum width as it is", async () => {
    await renderColumns({
      templateColumns: "1fr 1fr",
      columns: { manual: [
        { id: 0, key: "left", label: "Left", minWidth: "100px" },
        { id: 1, key: "right", label: "Right" },
      ] },
    });
    expect(gridColumns()).toBe("minmax(100px, 1fr) 1fr");
  });

  it("keeps a template with repeat() unchanged", async () => {
    await renderColumns({
      templateColumns: "repeat(2, 1fr)",
      columns: { manual: [
        { id: 0, key: "left", label: "Left", minWidth: "100px" },
        { id: 1, key: "right", label: "Right", minWidth: "100px" },
      ] },
    });
    expect(gridColumns()).toBe("repeat(2, 1fr)");
  });

  it("an empty template declares no grid columns", async () => {
    await renderColumns({ templateColumns: "" });
    expect(gridColumns()).toBeUndefined();
  });

  it("applies the row template and the gaps", async () => {
    await renderColumns({ templateRows: "50px 1fr", rowGap: "7px", columnGap: "9px" });
    const text = screen.getByText("LEFT-CONTENT");
    expect(declaredStyle(text, "grid-template-rows")).toBe("50px 1fr");
    expect(declaredStyle(text, "row-gap")).toBe("7px");
    expect(declaredStyle(text, "column-gap")).toBe("9px");
  });
});

describe("column layout property view", () => {
  const LABELS = {
    basic: trans("responsiveLayout.column"),
    layout: trans("responsiveLayout.columnsLayout"),
    style: sectionNames.columnStyle,
    interaction: trans("prop.mainScrollbar"),
  };

  it.each([
    ["logic", { basic: true, layout: false, style: false }],
    ["layout", { basic: true, layout: true, style: true }],
    ["both", { basic: true, layout: true, style: true }],
  ] as const)("in %s mode it shows the sections of that mode", async (editorModeStatus, expected) => {
    await renderPropertyView(ColumnLayoutComp, columnValue({ autoHeight: "fixed" }) as any, { editorModeStatus });
    const present = presentTexts({ basic: LABELS.basic, layout: LABELS.layout, style: LABELS.style });
    console.log(`[columnLayout] mode ${editorModeStatus}: ${JSON.stringify(present)}`);
    expect(present).toEqual(expected);
  });

  it("offers the main scrollbar only while the height is fixed", async () => {
    const fixed = await renderPropertyView(ColumnLayoutComp, columnValue({ autoHeight: "fixed" }) as any, { editorModeStatus: "layout" });
    expect(presentTexts({ scrollbar: LABELS.interaction }).scrollbar).toBe(true);
    fixed.view.unmount();
    await renderPropertyView(ColumnLayoutComp, columnValue({ autoHeight: "auto" }) as any, { editorModeStatus: "layout" });
    expect(presentTexts({ scrollbar: LABELS.interaction }).scrollbar).toBe(false);
  });
});
