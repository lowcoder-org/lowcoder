import { fireEvent, render, waitFor, within } from "@testing-library/react";
import { evalAndReduce } from "comps/utils";
import { MemoryRouter } from "react-router-dom";
import { createEditorStore, EditorStoreProvider } from "comps/editorStore";
import { changeChildAction, changeValueAction, wrapChildAction } from "lowcoder-core";
import { cellParamsOf, mountColumn } from "test/tableComp/columnCell.test.helpers";
import { EMPTY_ROW_KEY } from "../tableConstants";
import { ColumnComp, newCustomColumn, newPrimaryColumn } from "./tableColumnComp";
import { SummaryColumnComp } from "./tableSummaryColumnComp";

const wrap = (node: React.ReactNode) => (
  <MemoryRouter>
    <EditorStoreProvider store={createEditorStore()}>{node}</EditorStoreProvider>
  </MemoryRouter>
);

const TEXT = { compType: "text", comp: { text: "{{currentCell}}" } };
const INITIAL_COLUMNS = [
  { label: "name", value: "{{currentRow.name}}" },
  { label: "Select with handlebars", value: "{{currentCell}}" },
];

const edit = (mounted: ReturnType<typeof mountColumn>, rowKey: string, value: string | null) =>
  mounted.rowComp(cellParamsOf("x"), rowKey).dispatch(wrapChildAction("comp", changeChildAction("changeValue", value, false)));

describe("column data helpers", () => {
  test("newPrimaryColumn describes a data column with a fixed width and a text or tag renderer", () => {
    expect(newPrimaryColumn("age", 90)).toEqual({
      title: "age",
      dataIndex: "age",
      isCustom: false,
      autoWidth: "fixed",
      width: "90",
      render: { compType: "text", comp: { text: "{{currentCell}}" } },
    });
    expect(newPrimaryColumn("tags", 90, "Tags", true)).toMatchObject({ title: "Tags", render: { compType: "tag" } });
  });

  test("newCustomColumn gives every custom column its own data index", () => {
    const [a, b] = [newCustomColumn(), newCustomColumn()];
    expect(a).toMatchObject({ isCustom: true });
    expect(a.dataIndex).toBeTruthy();
    expect(a.dataIndex).not.toBe(b.dataIndex);
  });
});

describe("ColumnComp", () => {
  test("a column that gets a value but has no title takes its data index as the title", () => {
    const dispatched: any[] = [];
    const column: any = new ColumnComp({ dispatch: (a: any) => dispatched.push(a), value: { dataIndex: "age", title: "" } } as any);
    column.reduce(changeValueAction({ dataIndex: "age", title: "" } as any, false));
    expect(dispatched).toEqual([changeChildAction("title", "age", true)]);
  });

  test("a column with a title keeps it", () => {
    const dispatched: any[] = [];
    const column: any = new ColumnComp({ dispatch: (a: any) => dispatched.push(a), value: { dataIndex: "age", title: "Age" } } as any);
    column.reduce(changeValueAction({ dataIndex: "age", title: "Age" } as any, false));
    expect(dispatched).toEqual([]);
  });

  test("editable is true only for a type with an editor", () => {
    expect(mountColumn(TEXT, { editable: true }).column().getView().editable).toBe(true);
    expect(mountColumn({ compType: "links", comp: {} }, { editable: true }).column().getView().editable).toBe(false);
    expect(mountColumn(TEXT, { editable: true }).column().getView().columnType).toBe("text");
  });

  test("the width callback fixes the width of the column", () => {
    const mounted = mountColumn(TEXT, { autoWidth: "auto" });
    mounted.column().getView().onWidthResize(180);
    expect(mounted.column().getView()).toMatchObject({ width: 180, autoWidth: "fixed" });
  });

  test("exposes the data index and the renderer of the column", () => {
    const node: any = mountColumn(TEXT).column().exposingNode();
    expect(Object.keys(node.children).sort()).toEqual(["dataIndex", "render"]);
  });

  describe("the change set", () => {
    test("lists the edited value per row and the cleared edits are null", () => {
      const mounted = mountColumn({ compType: "text", comp: { text: "{{currentCell}}" } }, { editable: true });
      edit(mounted, "0", "A");
      edit(mounted, "1", "B");
      expect(mounted.changeSet()).toEqual({ "0": "A", "1": "B" });
      edit(mounted, "1", null);
      expect(mounted.changeSet()).toEqual({ "0": "A", "1": null });
    });

    test("dispatchClearChangeSet removes every edit", async () => {
      const mounted = mountColumn(TEXT, { editable: true });
      edit(mounted, "0", "A");
      mounted.column().dispatchClearChangeSet();
      await waitFor(() => expect(Object.values(mounted.changeSet()).every((v) => v == null)).toBe(true));
    });

    test("dispatchClearInsertSet clears only the rows that were inserted", () => {
      const mounted = mountColumn(TEXT, { editable: true });
      edit(mounted, "0", "A");
      edit(mounted, `${EMPTY_ROW_KEY}_0`, "New");
      expect(mounted.changeSet()).toEqual({ "0": "A", [`${EMPTY_ROW_KEY}_0`]: "New" });
      mounted.column().dispatchClearInsertSet();
      expect(mounted.changeSet()).toEqual({ "0": "A", [`${EMPTY_ROW_KEY}_0`]: null });
    });
  });
});

describe("column property view", () => {
  const panel = (mounted: ReturnType<typeof mountColumn>, mode: string) => {
    // the table renders the selected row with the data mapping choices of its columns
    mounted.rowComp({ ...cellParamsOf("x", { name: "n", value: "x" }), initialColumns: INITIAL_COLUMNS } as any, "0");
    return render(wrap(mounted.column().propertyView("0", mode, 0)));
  };

  test("the normal view lists the settings of a column", () => {
    const view = panel(mountColumn(TEXT, { title: "Value" }), "normal");
    ["Title", "Sortable", "Hide", "Column Style", "Identifiers"].forEach((label) => expect(view.container.textContent).toContain(label));
    expect(view.container.textContent).not.toContain("Link Style");
  });

  test("the width input shows only for a fixed width, and the link colours only for a link column", () => {
    expect(within(panel(mountColumn(TEXT, { autoWidth: "auto" }), "normal").container).queryByText("Width")).toBeNull();
    const fixed = panel(mountColumn({ compType: "link", comp: {} }, { autoWidth: "fixed" }), "normal");
    expect(within(fixed.container).getByText("Width")).toBeInTheDocument();
    expect(fixed.container.textContent).toContain("Link Style");
    expect(fixed.container.textContent).toContain("Hover text");
  });

  test("the summary view shows the summary column of the chosen row", () => {
    const view = panel(mountColumn(TEXT), "summary");
    expect(view.container.textContent).not.toContain("Identifiers");
    expect(view.container.textContent).toContain("Column Style");
  });

  test("choosing a data mapping writes it as the text of the column, or as the source of an image", async () => {
    const mounted = mountColumn(TEXT);
    const view = panel(mounted, "normal");
    const select = Array.from(view.container.querySelectorAll<HTMLElement>(".ant-select")).find((s) => s.textContent?.includes("Select with handlebars") || s.querySelector("input"))!;
    fireEvent.mouseDown(select.querySelector(".ant-select-selector") as HTMLElement);
    const option = await waitFor(() => {
      const found = Array.from(document.querySelectorAll<HTMLElement>(".ant-select-item-option")).filter((o) => o.textContent === "name").pop();
      if (!found) throw new Error("no mapping option");
      return found;
    });
    fireEvent.click(option);
    await waitFor(() => expect(mounted.column().getView().render).toBeDefined());
    expect((mounted.column().children.render.getSelectedComp().getComp().toJsonValue() as any).comp.text).toBe("{{currentRow.name}}");

    const image = mountColumn({ compType: "image", comp: { src: "{{currentCell}}" } });
    const imageView = panel(image, "normal");
    const imageSelect = imageView.container.querySelector(".ant-select") as HTMLElement;
    fireEvent.mouseDown(imageSelect.querySelector(".ant-select-selector") as HTMLElement);
    const imageOption = await waitFor(() => {
      const found = Array.from(document.querySelectorAll<HTMLElement>(".ant-select-item-option")).filter((o) => o.textContent === "name").pop();
      if (!found) throw new Error("no mapping option");
      return found;
    });
    fireEvent.click(imageOption);
    await waitFor(() => expect((image.column().children.render.getSelectedComp().getComp().toJsonValue() as any).comp.src).toBe("{{currentRow.name}}"));
  }, 60000);
});

describe("SummaryColumnComp", () => {
  const summary = (value: Record<string, unknown> = {}) => {
    let comp: any = new SummaryColumnComp({ dispatch: (a: any) => (comp = evalAndReduce(comp.reduce(a))), value: { dataIndex: "age", ...value } } as any);
    comp = evalAndReduce(comp);
    return () => comp;
  };

  test("reports the type of its renderer", () => {
    expect(summary({ render: { compType: "number", comp: {} } })().getView().columnType).toBe("number");
    expect(summary()().getView().columnType).toBe("text");
  });

  test("exposes the data index and the renderer", () => {
    const node: any = summary()().exposingNode();
    expect(Object.keys(node.children).sort()).toEqual(["dataIndex", "render"]);
  });

  test("the property view lists the style of the summary cell, with link colours for a link", () => {
    const text = render(wrap(summary({ render: TEXT })().propertyView("0")));
    expect(text.container.textContent).toContain("Column Style");
    expect(text.container.textContent).not.toContain("Link Style");
    const link = render(wrap(summary({ render: { compType: "link", comp: {} } })().propertyView("0")));
    expect(link.container.textContent).toContain("Link Style");
    expect(link.container.textContent).toContain("Hover text");
    const image = render(wrap(summary({ render: { compType: "image", comp: { src: "x.png" } } })().propertyView("0")));
    expect(image.container.textContent).toContain("Column Style");
  });

  test("lists the edits per row and clears them", () => {
    const get = summary();
    const row = get().getView().render({ currentCell: "x", currentRow: {}, currentIndex: 0, currentOriginalIndex: 0 } as any, "0");
    row.dispatch(wrapChildAction("comp", changeChildAction("changeValue", "A", false)));
    expect(get().getChangeSet()).toEqual({ age: { "0": "A" } });
    get().dispatchClearChangeSet();
    expect(get().getChangeSet().age["0"]).toBeNull();
  });
});
