// loaded first, as the application does: the comp modules import each other in a cycle
import "comps/queries/queryComp";
import { act, render, renderHook, RenderResult } from "@testing-library/react";
import { ReactNode } from "react";
import { MemoryRouter } from "react-router-dom";
import { evalAndReduce } from "comps/utils";
import { EMPTY_APP_DSL, mountAppRoot, renderCompView } from "test/compHarness.test.helpers";
import { stubElementSizes, stubMatchMedia } from "test/browser.test.helpers";
import { JSONValue } from "util/jsonTypes";
import { ColumnComp } from "./column/tableColumnComp";
import { TableLiteComp } from "./tableComp";

// Helper of the Table (Lite) tests (phase 11). Own copy: the Table tests of phase 3 keep theirs under `test/tableComp/`
// and this phase does not import them (separate ownership).
//
// Limits: no real layout in jsdom, so `stubElementSizes()` gives elements a size only where a test asks for one; the
// table is drawn inside an editor (the toolbar reads the editor state for its query list).

export const col = (dataIndex: string, extra: Record<string, unknown> = {}) => ({
  dataIndex,
  title: dataIndex,
  render: { compType: "text", comp: { text: "{{currentCell}}" } },
  ...extra,
});

export const PEOPLE = [
  { id: 1, name: "Alice", team: "red" },
  { id: 2, name: "Bob", team: "blue" },
  { id: 3, name: "Carol", team: "red" },
  { id: 4, name: "Dan", team: "blue" },
  { id: 5, name: "Eve", team: "red" },
];

export type RenderedTable = Awaited<ReturnType<typeof mountTable>>;

/** Renders the real `TableLiteComp` through the production instance hook, inside an editor. */
export async function mountTable(value: Record<string, unknown> = {}, options: { readOnly?: boolean } = {}) {
  stubMatchMedia(false);
  stubElementSizes();
  const app = await mountAppRoot(EMPTY_APP_DSL);
  const rendered = await renderCompView(
    TableLiteComp as any,
    { data: JSON.stringify(PEOPLE), columns: [col("id"), col("name"), col("team")], ...value },
    { editor: { state: app.editorState(), store: app.store }, ...options }
  );
  const table = () => rendered.comp() as any;
  return { ...rendered, table, values: () => table().exposingValues as Record<string, any> };
}

/** The text of every body row, cell by cell. */
export const bodyRows = (container: HTMLElement) =>
  Array.from(container.querySelectorAll<HTMLElement>("tbody tr.ant-table-row")).map((tr) =>
    Array.from(tr.querySelectorAll("td")).map((td) => td.textContent)
  );
export const headerTitles = (container: HTMLElement) =>
  Array.from(container.querySelectorAll("thead th")).map((th) => th.textContent);
export const rowOf = (container: HTMLElement, key: string) =>
  container.querySelector<HTMLElement>(`tbody tr[data-row-key="${key}"]`)!;

/** A lite column comp built and evaluated from `value`. */
export function buildColumn(value: Record<string, unknown>): ColumnComp {
  return evalAndReduce(new ColumnComp({ value } as any)) as ColumnComp;
}

export const COLUMN_DATA_INDEX = "value";
export type CellParams = {
  currentCell: JSONValue | undefined;
  currentRow: Record<string, JSONValue>;
  currentIndex: number;
  currentOriginalIndex: number | string;
};

export function cellParamsOf(currentCell: JSONValue | undefined, row?: Record<string, JSONValue>): CellParams {
  return {
    currentCell,
    currentRow: row ?? { [COLUMN_DATA_INDEX]: currentCell as JSONValue },
    currentIndex: 0,
    currentOriginalIndex: 0,
  };
}

/** A lite column of the given render type, with its dispatch wired back into the helper (an edit reduces the column). */
export function mountColumn(renderValue: { compType: string; comp: Record<string, unknown> }, extra: Record<string, unknown> = {}) {
  let column: ColumnComp = new ColumnComp({
    dispatch: (action: any) => {
      column = evalAndReduce(column.reduce(action)) as ColumnComp;
    },
    value: { title: "Value", dataIndex: COLUMN_DATA_INDEX, render: renderValue, ...extra },
  } as any);
  column = evalAndReduce(column) as ColumnComp;
  return {
    column: () => column,
    rowComp: (params: CellParams, key: string = "0") => column.getView().render(params, key),
  };
}
export type MountedColumn = ReturnType<typeof mountColumn>;

/**
 * Renders the cell node of a mounted column. The node is built INSIDE the host component, on every render: the view of
 * some types reads a style control, whose `getView` uses a hook. `cellProps` is what the table passes to the cell.
 */
export function renderCell(
  mounted: MountedColumn,
  params: CellParams,
  cellProps: Record<string, unknown> = {},
  key: string = "0"
): RenderResult & { rerenderCell: () => void } {
  function Host() {
    return <>{mounted.rowComp(params, key).getView().view(cellProps as any) as ReactNode}</>;
  }
  const wrap = () => (
    <MemoryRouter>
      <Host />
    </MemoryRouter>
  );
  const result = render(wrap());
  return { ...result, rerenderCell: () => result.rerender(wrap()) };
}

/** `displayValue` of a mounted column, read inside a render (the type comp's view may read a style control). */
export function displayValueOf(mounted: MountedColumn, params: CellParams, key: string = "0") {
  return renderHook(() => mounted.rowComp(params, key).getView().value).result.current;
}

/** Flushes pending React work scheduled outside a user event (timers are the caller's business). */
export async function flushReact() {
  await act(async () => {});
}

/**
 * The declarations styled-components wrote for `element`: the rule whose selector is exactly one of its generated classes
 * (plus `suffix`, e.g. " > div"). jsdom's `getComputedStyle` does not weigh specificity or `!important`, so a test that
 * asks "which colour does this cell get from its component" reads the component's own rule instead.
 */
export function styleRule(element: Element, suffix = ""): CSSStyleDeclaration | undefined {
  const selectors = Array.from(element.classList).map((cls) => `.${cls}${suffix}`);
  for (const sheet of Array.from(document.styleSheets)) {
    for (const rule of Array.from((sheet as CSSStyleSheet).cssRules)) {
      if (rule instanceof CSSStyleRule && selectors.includes(rule.selectorText)) {
        return rule.style;
      }
    }
  }
  return undefined;
}
