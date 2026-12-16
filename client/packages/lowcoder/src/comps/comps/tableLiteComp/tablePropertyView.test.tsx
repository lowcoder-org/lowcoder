import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { modalInstance } from "lowcoder-design/src/components/GlobalInstances";
import { trans } from "i18n";
import { sectionNames } from "lowcoder-design";
import { renderPropertyView } from "test/compHarness.test.helpers";
import { stubMatchMedia } from "test/browser.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { TableLiteComp } from "./tableComp";
import { col } from "./tableLite.test.helpers";

// the global modal API exists only under the app shell: the confirmation dialog is rendered from the config it is given
jest.mock("lowcoder-design/src/components/GlobalInstances", () => ({
  ...jest.requireActual("lowcoder-design/src/components/GlobalInstances"),
  modalInstance: { confirm: jest.fn() },
}));

const DATA = [{ id: 1, name: "Alice", team: "red" }];
const TABLE = { data: JSON.stringify(DATA), columns: [col("id"), col("name"), col("team", { hide: true })] };
// every ant select opened in this large panel costs seconds of jsdom style work: the tests that open one get a scoped timeout
const SELECT_TEST_TIMEOUT_MS = 60000;

type EditorMode = "logic" | "layout" | "both";

async function openPanel(value: Record<string, unknown> = {}, editorModeStatus: EditorMode = "both") {
  stubMatchMedia(false);
  const panel = await renderPropertyView(TableLiteComp as any, { ...TABLE, ...value }, { editorModeStatus });
  const table = () => panel.mounted.comp() as any;
  return { ...panel, table };
}

/** The input of the property control whose label is `label`. */
function controlInput(label: string): HTMLElement {
  let row: HTMLElement | null = screen.getByText(label).parentElement;
  while (row && !row.querySelector("button, input")) row = row.parentElement;
  return row!.querySelector("button, input") as HTMLElement;
}

/** The list item of a column in the column section. */
const columnItem = (container: HTMLElement, title: string) =>
  Array.from(container.querySelectorAll<HTMLElement>("span")).filter((s) => s.textContent === title && s.closest("[aria-describedby]")).pop()!;
const columnItems = (container: HTMLElement) =>
  Array.from(container.querySelectorAll<HTMLElement>('[aria-roledescription="sortable"]')).map((handle) => handle.nextElementSibling!.textContent!);
const hiddenOf = (t: any) => t.children.columns.getView().map((c: any) => c.getView().hide);

// fireEvent in this file: user-event checks `pointer-events` of every ancestor, which takes seconds in this large panel
async function chooseFromSelect(select: HTMLElement, optionText: string) {
  fireEvent.mouseDown(select.querySelector(".ant-select-selector") as HTMLElement);
  const option = await waitFor(() => {
    const found = Array.from(document.querySelectorAll<HTMLElement>(".ant-select-item-option")).find((o) => o.textContent === optionText);
    if (!found) throw new Error(`no option ${optionText}`);
    return found;
  });
  fireEvent.click(option);
}

describe("sections by editor mode", () => {
  const LOGIC = [trans("table.dataDesc"), sectionNames.interaction, "Summary", trans("prop.toolbar"), sectionNames.advanced, trans("prop.component")];
  const LAYOUT = [trans("prop.columns"), sectionNames.layout, trans("prop.pagination"), "Table Style", "Header Style", "Toolbar Style", "Row Style", "Column Style", "Summary Row Style"];

  test.each([
    { mode: "logic" as const, present: LOGIC, absent: LAYOUT },
    { mode: "layout" as const, present: LAYOUT, absent: LOGIC },
    { mode: "both" as const, present: [...LOGIC, ...LAYOUT], absent: [] as string[] },
  ])("the $mode mode shows its sections only", async ({ present, absent, mode }) => {
    const panel = await openPanel({}, mode);
    const text = panel.view.container.textContent!;
    present.forEach((name) => expect(text).toContain(name));
    absent.forEach((name) => expect(screen.queryAllByText(name)).toHaveLength(0));
  });
});

describe("settings that depend on other settings", () => {
  test("the summary row count shows only while the summary is on", async () => {
    const off = await openPanel({ showSummary: false }, "logic");
    expect(screen.queryByText(trans("table.totalSummaryRows"))).toBeNull();
    off.view.unmount();
    await openPanel({ showSummary: true }, "logic");
    expect(screen.getByText(trans("table.totalSummaryRows"))).toBeInTheDocument();
  });

  test("the dynamic column config shows only for dynamic columns", async () => {
    const off = await openPanel({ dynamicColumn: false }, "logic");
    expect(screen.queryByText(trans("table.dynamicColumnConfig"))).toBeNull();
    off.view.unmount();
    await openPanel({ dynamicColumn: true }, "logic");
    expect(screen.getByText(trans("table.dynamicColumnConfig"))).toBeInTheDocument();
  });

  test("the vertical scrollbar option is offered only for a table that is not auto height", async () => {
    const auto = await openPanel({ autoHeight: "auto" }, "layout");
    expect(screen.queryByText(trans("prop.showVerticalScrollbar"))).toBeNull();
    auto.view.unmount();
    await openPanel({ autoHeight: "fixed" }, "layout");
    expect(screen.getByText(trans("prop.showVerticalScrollbar"))).toBeInTheDocument();
  });

  test("the column separator of the toolbar shows only while the download icon is on", async () => {
    const off = await openPanel({ toolbar: { showDownload: false } }, "logic");
    expect(screen.queryByText(trans("table.columnSeparator"))).toBeNull();
    off.view.unmount();
    await openPanel({ toolbar: { showDownload: true } }, "logic");
    expect(screen.getByText(trans("table.columnSeparator"))).toBeInTheDocument();
  });

  test("the pagination offers the page size, or the size options when the size changer is on", async () => {
    const plain = await openPanel({ pagination: { showSizeChanger: false } }, "layout");
    expect(screen.getByText(trans("table.pageSize"))).toBeInTheDocument();
    expect(screen.queryByText(trans("table.pageSizeOptions"))).toBeNull();
    plain.view.unmount();
    await openPanel({ pagination: { showSizeChanger: true } }, "layout");
    expect(screen.getByText(trans("table.pageSizeOptions"))).toBeInTheDocument();
    expect(screen.queryByText(trans("table.pageSize"))).toBeNull();
  });

  test("toggling a setting in the panel changes the comp", async () => {
    const user = setupUser();
    const panel = await openPanel({ showSummary: false }, "logic");
    await user.click(controlInput(trans("table.showSummary")));
    await waitFor(() => expect(panel.table().children.showSummary.getView()).toBe(true));
    expect(screen.getByText(trans("table.totalSummaryRows"))).toBeInTheDocument();
  });
});

describe("column list", () => {
  test("lists the columns with their count, a permanently hidden one greyed", async () => {
    const panel = await openPanel({}, "layout");
    const container = panel.view.container;
    expect(container.textContent).toContain(`${trans("table.columnNum")} (3)`);
    expect(columnItems(container)).toEqual(["id", "name", "team"]);
    expect(columnItem(container, "team").style.color).toBe("rgb(139, 143, 163)");
    expect(columnItem(container, "id").style.color).toBe("");
  });

  test("the filter shows only the columns that are not hidden", async () => {
    const panel = await openPanel({}, "layout");
    const filter = panel.view.container.querySelectorAll<HTMLElement>(".ant-select")[0];
    await chooseFromSelect(filter, trans("table.visibleColumn"));
    await waitFor(() => expect(columnItems(panel.view.container).includes("team")).toBe(false));
    expect(columnItems(panel.view.container)).toEqual(["id", "name"]);
  }, SELECT_TEST_TIMEOUT_MS);

  test("add appends a custom column that the table keeps", async () => {
    const panel = await openPanel({}, "layout");
    fireEvent.click(within(panel.view.container).getByText(trans("addItem")));
    await waitFor(() => expect(panel.table().children.columns.getView()).toHaveLength(4));
    const added = panel.table().children.columns.getView()[3].getView();
    expect(added.isCustom).toBe(true);
    expect(added.title).toBe(trans("table.customColumn"));
    expect(panel.view.container.textContent).toContain(`${trans("table.columnNum")} (4)`);
  });

  test("the eye of a column hides it, the eye of the header every column", async () => {
    const panel = await openPanel({}, "layout");
    const eyes = () => Array.from(panel.view.container.querySelectorAll<SVGElement>("svg")).filter((s) => /Eye\.svg$/.test(s.textContent ?? ""));
    // header eye + one per column
    expect(eyes()).toHaveLength(4);
    fireEvent.click(eyes()[1] as unknown as HTMLElement);
    panel.mounted.flush();
    await waitFor(() => expect(hiddenOf(panel.table())).toEqual([true, false, true]));
    fireEvent.click(eyes()[0] as unknown as HTMLElement);
    panel.mounted.flush();
    await waitFor(() => expect(hiddenOf(panel.table())).toEqual([true, true, true]));
    // all hidden: the header shows a closed eye, and a click shows every column again. The click handler of the header eye
    // (HideIcon in tablePropertyView.tsx) is bound to the `hide` it was rendered with, so wait for the closed eye in the DOM:
    // the table state alone is updated before React has re-rendered the header, and a click in between hides the columns again
    await waitFor(() => expect(eyes()[0].textContent).toMatch(/closeEye\.svg$/));
    fireEvent.click(eyes()[0] as unknown as HTMLElement);
    panel.mounted.flush();
    await waitFor(() => expect(hiddenOf(panel.table())).toEqual([false, false, false]));
  }, SELECT_TEST_TIMEOUT_MS);

  test("a batch option is applied to every column by the header check box and to one column by its own", async () => {
    const panel = await openPanel({ columns: [col("id"), col("name"), col("team")] }, "layout");
    const container = panel.view.container;
    const batchSelect = () => container.querySelectorAll<HTMLElement>(".ant-select")[1];
    const checkboxes = () => Array.from(container.querySelectorAll<HTMLInputElement>("input.ant-checkbox-input"));
    const sortableOf = () => panel.table().children.columns.getView().map((c: any) => c.children.sortable.getView());
    await chooseFromSelect(batchSelect(), trans("table.sortable"));
    await waitFor(() => expect(checkboxes()).toHaveLength(4));
    expect(checkboxes().map((b) => b.checked)).toEqual([false, false, false, false]);
    fireEvent.click(checkboxes()[0]);
    panel.mounted.flush();
    await waitFor(() => expect(sortableOf()).toEqual([true, true, true]));
    await waitFor(() => expect(checkboxes().map((b) => b.checked)).toEqual([true, true, true, true]));
    fireEvent.click(checkboxes()[2]);
    panel.mounted.flush();
    await waitFor(() => expect(sortableOf()).toEqual([true, false, true]));
    // a mix of checked and unchecked columns shows the header box as indeterminate
    await waitFor(() => expect(container.querySelectorAll(".ant-checkbox-indeterminate").length).toBe(1));
  }, SELECT_TEST_TIMEOUT_MS);

  test("the auto width and align batch options write the matching values", async () => {
    const panel = await openPanel(
      { data: JSON.stringify([{ id: 1, name: "a" }]), columns: [col("id", { autoWidth: "fixed" }), col("name", { autoWidth: "fixed" })] },
      "layout"
    );
    const container = panel.view.container;
    const select = () => container.querySelectorAll<HTMLElement>(".ant-select")[1];
    await chooseFromSelect(select(), trans("table.autoWidth"));
    const box = () => container.querySelectorAll<HTMLInputElement>("input.ant-checkbox-input")[0];
    await waitFor(() => expect(box().checked).toBe(false));
    fireEvent.click(box());
    panel.mounted.flush();
    await waitFor(() => expect(panel.table().children.columns.getView().map((c: any) => c.children.autoWidth.getView())).toEqual(["auto", "auto"]));
    fireEvent.click(box());
    panel.mounted.flush();
    await waitFor(() => expect(panel.table().children.columns.getView().map((c: any) => c.children.autoWidth.getView())).toEqual(["fixed", "fixed"]));
    // align: the header offers the alignment for every column; choosing "right" writes it to all
    await chooseFromSelect(select(), trans("table.align"));
    const rightButton = await waitFor(() => {
      const items = container.querySelectorAll<HTMLElement>(".ant-segmented-item");
      if (items.length < 3) throw new Error("no alignment buttons");
      return items[2];
    });
    fireEvent.click(rightButton.querySelector("input") as HTMLElement);
    panel.mounted.flush();
    await waitFor(() => expect(panel.table().children.columns.getView().map((c: any) => c.children.align.getView())).toEqual(["right", "right"]));
  }, SELECT_TEST_TIMEOUT_MS);
});

describe("column editor", () => {
  const openColumn = async (panel: Awaited<ReturnType<typeof openPanel>>, title: string) => {
    fireEvent.click(columnItem(panel.view.container, title));
    return waitFor(() => {
      const found = document.querySelector<HTMLElement>(".ant-popover:not(.ant-popover-hidden)");
      if (!found) throw new Error("no column editor");
      return found;
    });
  };

  test("an item opens the editor of its column, with the normal view first", async () => {
    const panel = await openPanel({ columns: [col("id", { title: "Identifier" }), col("name")], data: JSON.stringify([{ id: 1, name: "a" }]) }, "layout");
    const editor = await openColumn(panel, "Identifier");
    expect(editor.textContent).toContain(trans("table.columnTitle"));
    expect(editor.textContent).toContain("Normal");
    expect(editor.textContent).toContain("Summary");
    // a data column cannot be deleted
    expect(within(editor).queryByText(trans("delete"))).toBeNull();
  }, SELECT_TEST_TIMEOUT_MS);

  test("the editor of a link column offers the link colours, a markdown column has no text size", async () => {
    const link = await openPanel(
      { columns: [col("id", { render: { compType: "link", comp: { text: "{{currentCell}}" } } })], data: JSON.stringify([{ id: 1 }]) },
      "layout"
    );
    const linkEditor = await openColumn(link, "id");
    expect(linkEditor.textContent).toContain("Link Style");
    expect(linkEditor.textContent).toContain("Hover text");
    link.view.unmount();
    const markdown = await openPanel(
      { columns: [col("id", { render: { compType: "markdown", comp: { text: "{{currentCell}}" } } })], data: JSON.stringify([{ id: 1 }]) },
      "layout"
    );
    const markdownEditor = await openColumn(markdown, "id");
    expect(markdownEditor.textContent).not.toContain("Link Style");
    expect(markdownEditor.textContent).not.toContain(trans("style.textSize"));
  }, SELECT_TEST_TIMEOUT_MS);

  test("a fixed width column offers its width, an auto width column does not", async () => {
    const fixed = await openPanel({ columns: [col("id", { autoWidth: "fixed" })], data: JSON.stringify([{ id: 1 }]) }, "layout");
    expect(within(await openColumn(fixed, "id")).queryByText(trans("prop.width"))).not.toBeNull();
    fixed.view.unmount();
    const auto = await openPanel({ columns: [col("id", { autoWidth: "auto" })], data: JSON.stringify([{ id: 1 }]) }, "layout");
    expect(within(await openColumn(auto, "id")).queryByText(trans("prop.width"))).toBeNull();
  }, SELECT_TEST_TIMEOUT_MS);

  test("the summary view offers one tab per summary row that is switched on", async () => {
    const panel = await openPanel({ summaryRows: "2", data: JSON.stringify([{ id: 1 }]), columns: [col("id")] }, "layout");
    const editor = await openColumn(panel, "id");
    fireEvent.click(within(editor).getByText("Summary"));
    await waitFor(() => expect(within(editor).getByText("Row 2")).toBeInTheDocument());
    expect(within(editor).queryByText("Row 3")).toBeNull();
    fireEvent.click(within(editor).getByText("Row 2"));
    expect(within(editor).getByText(trans("table.columnTooltip"))).toBeInTheDocument();
  }, SELECT_TEST_TIMEOUT_MS);

  test("a custom column can be deleted after a confirmation", async () => {
    const panel = await openPanel({ data: JSON.stringify([{ id: 1 }]), columns: [col("id"), col("c1", { isCustom: true, title: "Mine" })] }, "layout");
    const editor = await openColumn(panel, "Mine");
    const model = { destroy: jest.fn(), update: jest.fn() };
    (modalInstance.confirm as jest.Mock).mockReturnValue(model);
    fireEvent.click(within(editor).getByText(trans("delete")));
    expect(model.update).toHaveBeenCalledTimes(1);
    const dialog = render(<>{model.update.mock.calls[0][0].modalRender()}</>);
    expect(dialog.container.textContent).toContain(`${trans("table.confirmDeleteColumn")}Mine?`);
    fireEvent.click(within(dialog.container).getAllByText(trans("delete")).pop() as HTMLElement);
    await waitFor(() => expect(panel.table().children.columns.getView().map((c: any) => c.getView().dataIndex)).toEqual(["id"]));
  }, SELECT_TEST_TIMEOUT_MS);

  test("the refresh icon regenerates the columns from the remembered row example", async () => {
    const panel = await openPanel({ columns: [col("id"), col("legacy")], data: JSON.stringify([{ id: 1, name: "a" }]) }, "layout");
    await waitFor(() => expect(panel.table().children.dataRowExample.getView()).toEqual({ id: 1, name: "a" }));
    const refresh = Array.from(panel.view.container.querySelectorAll("svg")).find((s) => s.textContent === "icon-refresh.svg");
    expect(refresh).toBeDefined();
    fireEvent.click(refresh as unknown as HTMLElement);
    await waitFor(() => expect(panel.table().children.columns.getView().map((c: any) => c.getView().dataIndex)).toEqual(["id", "name"]));
  }, SELECT_TEST_TIMEOUT_MS);
});
