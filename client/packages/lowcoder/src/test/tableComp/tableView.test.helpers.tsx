import { mountAppRoot, EMPTY_APP_DSL, renderCompView } from "test/compHarness.test.helpers";
import { stubMatchMedia, stubElementSizes } from "test/browser.test.helpers";
import { TableComp } from "comps/comps/tableComp/tableComp";

// Helper of the mounted-table tests (phase 3): renders the real `TableComp` through the production instance hook, inside
// an editor (the toolbar reads the editor state). Split over several suites because the jsdom style sheet grows with
// every table that is drawn, and each lookup of a computed style gets slower with it.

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

export type Rendered = Awaited<ReturnType<typeof mountTable>>;

export async function mountTable(value: Record<string, unknown> = {}, options: { readOnly?: boolean } = {}) {
  stubMatchMedia(false);
  stubElementSizes();
  const app = await mountAppRoot(EMPTY_APP_DSL);
  const rendered = await renderCompView(
    TableComp as any,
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
export const headerTitles = (container: HTMLElement) => Array.from(container.querySelectorAll("thead th")).map((th) => th.textContent);
export const rowOf = (container: HTMLElement, key: string) => container.querySelector<HTMLElement>(`tbody tr[data-row-key="${key}"]`)!;
