import { act, screen, waitFor } from "@testing-library/react";
import { trans } from "i18n";
import { renderPropertyView } from "test/compHarness.test.helpers";
import {
  appDsl,
  FIXTURE_ELEMENT_WIDTH_PX,
  gridItem,
  presentTexts,
  renderApp,
  simpleContainerData,
} from "comps/comps/containerComp/containerFixtures.test.helpers";
import { ResponsiveLayoutComp } from "./responsiveLayout";
import { ResponsiveLayoutComp as ResponsiveLayoutFromIndex } from "./index";

const LAYOUT_ID = "resp1";
const COLUMN_COUNT = 4;
const DESKTOP_MIN_WIDTH_PX = 1024;
const TABLET_MIN_WIDTH_PX = 768;

function responsiveValue(overrides: Record<string, unknown> = {}) {
  const manual = [];
  const containers: Record<string, unknown> = {};
  for (let id = 0; id < COLUMN_COUNT; id++) {
    manual.push({ id, key: `col${id}`, label: `Col ${id}` });
    containers[id] = simpleContainerData([{ id: `t${id}`, name: `colText${id}`, text: `COLUMN-${id}` }]);
  }
  return { columns: { manual }, containers, ...overrides };
}

async function renderResponsive(overrides: Record<string, unknown> = {}, readOnly = false) {
  const rendered = await renderApp(appDsl([gridItem(LAYOUT_ID, "responsiveLayout", "resp", responsiveValue(overrides))]), { readOnly });
  await screen.findByText("COLUMN-0");
  return rendered;
}

/** The text of each column, row by row. */
function rows() {
  return Array.from(document.querySelectorAll(".ant-row")).map((row) =>
    Array.from(row.querySelectorAll(".lowcoder-text")).map((text) => text.textContent)
  );
}

/** The element the layout observes for its own width. */
const host = () => screen.getByText("COLUMN-0").closest(".ant-row")!.parentElement!;

describe("responsive layout view", () => {
  it("is exported from its index", () => {
    expect(ResponsiveLayoutFromIndex).toBe(ResponsiveLayoutComp);
  });

  it.each([false, true])("renders the visible columns and not the hidden one (readOnly=%s)", async (readOnly) => {
    const value = responsiveValue();
    (value.columns.manual[3] as any).hidden = "true";
    await renderResponsive(value, readOnly);
    expect(screen.getByText("COLUMN-2")).toBeTruthy();
    expect(screen.queryByText("COLUMN-3")).toBeNull();
  });

  it("splits the columns into rows of the tablet count at the element's width (the element is 800px wide)", async () => {
    expect(FIXTURE_ELEMENT_WIDTH_PX).toBeGreaterThanOrEqual(TABLET_MIN_WIDTH_PX);
    expect(FIXTURE_ELEMENT_WIDTH_PX).toBeLessThan(DESKTOP_MIN_WIDTH_PX);
    await renderResponsive({ columnPerRowLG: "4", columnPerRowMD: "3", columnPerRowSM: "1" });
    await waitFor(() => expect(rows()).toEqual([["COLUMN-0", "COLUMN-1", "COLUMN-2"], ["COLUMN-3"]]));
  });

  it("uses the desktop count when the element is wide, and the mobile count when it is narrow", async () => {
    const { sizes } = await renderResponsive({ columnPerRowLG: "2", columnPerRowMD: "3", columnPerRowSM: "1" });
    sizes.resize(host(), 1200);
    await waitFor(() => expect(rows()).toEqual([["COLUMN-0", "COLUMN-1"], ["COLUMN-2", "COLUMN-3"]]));
    sizes.resize(host(), 500);
    await waitFor(() => expect(rows()).toEqual([["COLUMN-0"], ["COLUMN-1"], ["COLUMN-2"], ["COLUMN-3"]]));
  });

  it.each([
    [DESKTOP_MIN_WIDTH_PX, 1],
    [DESKTOP_MIN_WIDTH_PX - 1, 2],
    [TABLET_MIN_WIDTH_PX, 2],
    [TABLET_MIN_WIDTH_PX - 1, 4],
  ])("at an element width of %ipx the four columns are in %i row(s)", async (width, expectedRows) => {
    const { sizes } = await renderResponsive({ columnPerRowLG: "4", columnPerRowMD: "2", columnPerRowSM: "1" });
    sizes.resize(host(), width);
    await waitFor(() => expect(rows()).toHaveLength(expectedRows));
  });

  it("without row break all columns stay in one row, whatever the width", async () => {
    const { sizes } = await renderResponsive({ rowBreak: false, columnPerRowSM: "1" });
    sizes.resize(host(), 300);
    await act(async () => {});
    expect(rows()).toEqual([["COLUMN-0", "COLUMN-1", "COLUMN-2", "COLUMN-3"]]);
  });

  it("without the component width it ignores the element's width and uses the screen's", async () => {
    const { sizes } = await renderResponsive({ useComponentWidth: false, columnPerRowLG: "4", columnPerRowMD: "2", columnPerRowSM: "1" });
    await waitFor(() => expect(rows().length).toBeGreaterThan(0));
    const before = rows();
    sizes.resize(host(), 300);
    await act(async () => {});
    expect(rows()).toEqual(before);
  });
});

describe("responsive layout property view", () => {
  const LABELS = {
    basic: trans("responsiveLayout.column"),
    interaction: trans("prop.mainScrollbar"),
    rowLayout: trans("responsiveLayout.rowLayout"),
    columnsLayout: trans("responsiveLayout.columnsLayout"),
    rowStyle: trans("responsiveLayout.rowStyle"),
    columnStyle: trans("responsiveLayout.columnStyle"),
  };
  const probe = () => presentTexts({ basic: LABELS.basic, rowLayout: LABELS.rowLayout, columnsLayout: LABELS.columnsLayout, rowStyle: LABELS.rowStyle, columnStyle: LABELS.columnStyle });

  it.each([
    ["logic", { basic: true, rowLayout: false, columnsLayout: false, rowStyle: false, columnStyle: false }],
    ["layout", { basic: true, rowLayout: true, columnsLayout: true, rowStyle: true, columnStyle: true }],
    ["both", { basic: true, rowLayout: true, columnsLayout: true, rowStyle: true, columnStyle: true }],
  ] as const)("in %s mode it shows the sections of that mode", async (editorModeStatus, expected) => {
    await renderPropertyView(ResponsiveLayoutComp, responsiveValue() as any, { editorModeStatus });
    console.log(`[responsiveLayout] mode ${editorModeStatus}: ${JSON.stringify(probe())}`);
    expect(probe()).toEqual(expected);
  });

  it("offers the main scrollbar only while the height is fixed", async () => {
    const fixed = await renderPropertyView(ResponsiveLayoutComp, responsiveValue({ autoHeight: "fixed" }) as any, { editorModeStatus: "layout" });
    expect(presentTexts({ scrollbar: LABELS.interaction }).scrollbar).toBe(true);
    fixed.view.unmount();
    await renderPropertyView(ResponsiveLayoutComp, responsiveValue({ autoHeight: "auto" }) as any, { editorModeStatus: "layout" });
    expect(presentTexts({ scrollbar: LABELS.interaction }).scrollbar).toBe(false);
  });
});
