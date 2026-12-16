import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { changeChildAction, changeValueAction, wrapChildAction } from "lowcoder-core";
import { EMPTY_ROW } from "comps/comps/tableComp/tableConstants";
import { evalAndReduce } from "comps/utils";
import { trans } from "i18n";
import { stubMatchMedia } from "test/browser.test.helpers";
import { EMPTY_APP_DSL, mountAppRoot } from "test/compHarness.test.helpers";
import { ColumnComp, newCustomColumn, newPrimaryColumn } from "./tableColumnComp";
import { cellParamsOf, mountColumn, MountedColumn } from "../tableLite.test.helpers";

const TEXT = { compType: "text", comp: { text: "{{currentCell}}" } };
const INITIAL_COLUMNS = [
  { label: "id", value: "{{currentRow.id}}" },
  { label: "name", value: "{{currentRow.name}}" },
];

describe("the column view", () => {
  test("carries the type of the column and the settings of the column", () => {
    const column = mountColumn(TEXT, { align: "right", sortable: true, width: 80, autoWidth: "fixed" });
    const view = column.column().getView();
    expect(view).toMatchObject({ columnType: "text", title: "Value", dataIndex: "value", align: "right", sortable: true, width: 80, autoWidth: "fixed" });
  });

  test("the type follows the type of the render comp", () => {
    expect(mountColumn({ compType: "tag", comp: { text: "a" } }).column().getView().columnType).toBe("tag");
    expect(mountColumn({ compType: "progress", comp: { text: "5" } }).column().getView().columnType).toBe("progress");
  });

  test("defaults: shown title, not hidden, not sortable, not filterable, close fixed, wrapped text", () => {
    const view = evalAndReduce(new ColumnComp({ value: { dataIndex: "a", title: "A" } } as any)).getView();
    expect(view).toMatchObject({
      showTitle: true,
      hide: false,
      sortable: false,
      filterable: false,
      fixed: "close",
      autoWidth: "auto",
      textWeight: "normal",
      fontFamily: "sans-serif",
      fontStyle: "normal",
      linkColor: "#3377FF",
    });
    expect(view.summaryColumns).toHaveLength(3);
  });

  test("a drag of the header gives the column a fixed width in one step", () => {
    const column = mountColumn(TEXT);
    column.column().getView().onWidthResize(140);
    expect(column.column().getView()).toMatchObject({ width: 140, autoWidth: "fixed" });
  });
});

describe("the column reduces", () => {
  test("a blank title is filled with the data index when the column value changes", () => {
    const dispatch = jest.fn();
    const column: any = new ColumnComp({ dispatch, value: { dataIndex: "value", title: "" } } as any);
    column.reduce(changeValueAction({ dataIndex: "value", title: "" }, false));
    expect(dispatch).toHaveBeenCalledWith(wrapChildAction("title", changeValueAction("value", true)));
  });

  test("a title that is set is not replaced", () => {
    const dispatch = jest.fn();
    const column: any = new ColumnComp({ dispatch, value: { dataIndex: "value", title: "Mine" } } as any);
    column.reduce(changeValueAction({ dataIndex: "value", title: "Mine" }, false));
    expect(dispatch).not.toHaveBeenCalled();
  });

  test("the cell colour and tooltip contexts are the shared empty row after every evaluation", () => {
    const column = mountColumn(TEXT, { cellColor: { color: "#ff0000" }, cellTooltip: { tooltip: "tip" } });
    const children: any = column.column().children;
    expect(children.cellColor.contextData.currentRow).toBe(EMPTY_ROW);
    expect(children.cellTooltip.contextData.currentRow).toBe(EMPTY_ROW);
    expect(children.cellTooltip.contextData.currentIndex).toBe(0);
  });

  test("the cell colour and tooltip functions answer for the cell they are given", () => {
    const column = mountColumn(TEXT, {
      cellColor: { color: "{{currentCell > 5 ? '#ff0000' : ''}}" },
      cellTooltip: { tooltip: "{{currentCell}} units" },
    });
    const view = column.column().getView();
    expect(view.cellColor({ currentCell: 9, currentRow: {} })).toBe("#FF0000");
    expect(view.cellColor({ currentCell: 1, currentRow: {} })).toBe("");
    expect((view.cellTooltip as any)({ currentCell: 9, currentRow: {}, currentIndex: 0 })).toBe("9 units");
  });
});

describe("editing is off in Table Lite", () => {
  test("the change set is empty and clearing it or the insert set does nothing", () => {
    const column = mountColumn(TEXT);
    expect(column.column().getChangeSet()).toEqual({});
    expect(() => column.column().dispatchClearChangeSet()).not.toThrow();
    expect(() => column.column().dispatchClearInsertSet()).not.toThrow();
    expect(column.column().getChangeSet()).toEqual({});
  });
});

describe("the exposing node", () => {
  test("holds the data index and the render function of the column", () => {
    const column = mountColumn(TEXT);
    const value = evalAndReduce(column.column() as any).exposingNode();
    expect(value).toBeDefined();
    expect(column.column().exposingNode().type).toBe("record");
  });
});

describe("new columns", () => {
  test("a custom column has a title, a generated key and is marked custom", () => {
    const first = newCustomColumn();
    const second = newCustomColumn();
    expect(first.title).toBe(trans("table.customColumn"));
    expect(first.isCustom).toBe(true);
    expect(first.dataIndex).toBeTruthy();
    expect(first.dataIndex).not.toBe(second.dataIndex);
  });

  test("a primary column keeps its key, takes the key as title unless given one, and has a fixed width", () => {
    expect(newPrimaryColumn("name", 120)).toEqual({
      title: "name",
      dataIndex: "name",
      isCustom: false,
      autoWidth: "fixed",
      width: "120",
      render: { compType: "text", comp: { text: "{{currentCell}}" } },
    });
    expect(newPrimaryColumn("tags", 80, "Tags", true).render).toEqual({ compType: "tag", comp: { text: "{{currentCell}}" } });
    expect(newPrimaryColumn("tags", 80, "Tags", true).title).toBe("Tags");
  });
});

describe("selection of the render", () => {
  test("a selection action moves the selected row of the render comp", () => {
    const column = mountColumn(TEXT);
    column.column().dispatch(ColumnComp.setSelectionAction("5"));
    expect((column.column().children.render as any).getSelection()).toBe("5");
  });
});

describe("the property view", () => {
  async function renderPanel(column: MountedColumn, viewMode = "normal", summaryRowIndex = 0) {
    stubMatchMedia(false);
    const app = await mountAppRoot(EMPTY_APP_DSL);
    // the table gives the cell its candidate columns; the panel reads them from the selected row's parameters
    column.column().getView().render({ ...cellParamsOf("x"), initialColumns: INITIAL_COLUMNS } as any, "0");
    const view = render(app.wrap(() => column.column().propertyView("0", viewMode, summaryRowIndex)));
    return { view };
  }
  const has = (text: string) => screen.queryAllByText(text).length > 0;

  test("the normal view lists the settings of the column", async () => {
    await renderPanel(mountColumn(TEXT, { autoWidth: "fixed" }));
    [
      trans("table.columnTitle"),
      trans("table.columnTitleTooltip"),
      trans("table.dataMapping"),
      trans("table.showTitle"),
      trans("table.sortable"),
      "Filterable",
      trans("prop.hide"),
      trans("table.align"),
      trans("table.fixedColumn"),
      trans("table.autoWidth"),
      trans("prop.width"),
      "Column Style",
      "Identifiers",
      trans("prop.className"),
      trans("prop.dataTestId"),
    ].forEach((label) => expect(has(label)).toBe(true));
  });

  test("the width is offered only for a fixed width column", async () => {
    const auto = await renderPanel(mountColumn(TEXT, { autoWidth: "auto" }));
    expect(has(trans("prop.width"))).toBe(false);
    auto.view.unmount();
    await renderPanel(mountColumn(TEXT, { autoWidth: "fixed" }));
    expect(has(trans("prop.width"))).toBe(true);
  });

  test("the link types offer the link style and a link has no text colour of its own", async () => {
    const link = await renderPanel(mountColumn({ compType: "link", comp: { text: "{{currentCell}}" } }));
    expect(has("Link Style")).toBe(true);
    expect(has("Hover text")).toBe(true);
    expect(has("Active text")).toBe(true);
    // "Text" labels the colour of the link style and the colour of the column style, which a link column does not have;
    // the type "Text" of a text column is written in the type drop-down as well
    expect(screen.queryAllByText(trans("text"))).toHaveLength(1);
    link.view.unmount();
    const links = await renderPanel(mountColumn({ compType: "links", comp: {} }));
    expect(has("Link Style")).toBe(true);
    expect(screen.queryAllByText(trans("text"))).toHaveLength(2);
    links.view.unmount();
    await renderPanel(mountColumn(TEXT));
    expect(has("Link Style")).toBe(false);
    expect(screen.queryAllByText(trans("text"))).toHaveLength(2);
  });

  test("a markdown column has no text size", async () => {
    const markdown = await renderPanel(mountColumn({ compType: "markdown", comp: { text: "{{currentCell}}" } }));
    expect(has(trans("style.textSize"))).toBe(false);
    markdown.view.unmount();
    await renderPanel(mountColumn(TEXT));
    expect(has(trans("style.textSize"))).toBe(true);
  });

  test("the summary view shows the settings of the summary cell of the chosen row only", async () => {
    await renderPanel(mountColumn(TEXT), "summary", 1);
    expect(has(trans("table.columnTitle"))).toBe(false);
    expect(has(trans("table.columnTooltip"))).toBe(true);
    expect(has("Column Style")).toBe(true);
  });

  async function chooseMapping(optionText: string) {
    // label, wrapper, row: the third parent holds the select of that control only
    const row = screen.getByText(trans("table.dataMapping")).parentElement!.parentElement!.parentElement!;
    fireEvent.mouseDown(row.querySelector(".ant-select-selector") as HTMLElement);
    const option = await waitFor(() => {
      const found = Array.from(document.querySelectorAll<HTMLElement>(".ant-select-item-option")).find((o) => o.textContent === optionText);
      if (!found) throw new Error(`no option ${optionText}`);
      return found;
    });
    fireEvent.click(option);
  }

  test("choosing a data mapping sets the text of a text column and keeps its type", async () => {
    const column = mountColumn(TEXT);
    await renderPanel(column);
    await chooseMapping("name");
    const render = column.column().children.render.getSelectedComp().getComp().toJsonValue() as any;
    expect(render.compType).toBe("text");
    expect(render.comp.text).toBe("{{currentRow.name}}");
  });

  test("choosing a data mapping sets the source of an image column", async () => {
    const column = mountColumn({ compType: "image", comp: { src: "{{currentCell}}" } });
    await renderPanel(column);
    await chooseMapping("id");
    const render = column.column().children.render.getSelectedComp().getComp().toJsonValue() as any;
    expect(render.compType).toBe("image");
    expect(render.comp.src).toBe("{{currentRow.id}}");
  });
});

describe("a column built by the table", () => {
  test("keeps the change of its own children outside the other columns", () => {
    const first = mountColumn(TEXT);
    const second = mountColumn(TEXT);
    first.column().dispatch(wrapChildAction("sortable", changeValueAction(true, false)));
    first.column().children.sortable.dispatchChangeValueAction(true);
    expect(first.column().getView().sortable).toBe(true);
    expect(second.column().getView().sortable).toBe(false);
    first.column().dispatch(changeChildAction("hide", true, false));
    expect(first.column().getView().hide).toBe(true);
  });
});
