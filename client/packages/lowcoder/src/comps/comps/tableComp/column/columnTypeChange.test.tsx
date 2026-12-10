import { evalAndReduce } from "comps/utils";
import { changeChildAction, wrapChildAction } from "lowcoder-core";
import { RenderComp as TableRenderComp } from "./tableColumnComp";
import { RenderComp as TableLiteRenderComp } from "comps/comps/tableLiteComp/column/tableColumnComp";

// Changing the type of a column in the property panel must reach the cells whose row already has an instance of its own.
// A row gets one when something is done in a cell of it (`withMultiContext` keeps those instances in `__map__`).

const ROW_KEY = "1";
const SELECTED_KEY = "0";
const NEW_TYPE = "link";
const OLD_TYPE = "text";
const cellParams = (row: number) => ({ currentCell: `v${row}`, currentRow: { a: `v${row}` }, currentIndex: row, currentOriginalIndex: row });

function columnRender(RenderComp: typeof TableRenderComp) {
  let comp: any = new RenderComp({
    dispatch: (action: any) => {
      comp = evalAndReduce(comp.reduce(action));
    },
    value: { compType: OLD_TYPE, comp: { text: "{{currentCell}}" } },
  } as any);
  comp = evalAndReduce(comp);
  // the table always renders the selected row (key "0", the first row unless another is selected): its comp shows the panel
  comp.getView()(cellParams(Number(SELECTED_KEY)), SELECTED_KEY);
  return {
    /** the comp that renders the cell of a row, as the table asks for it */
    cell: (key: string) => comp.getView()(cellParams(Number(key)), key),
    /** gives the row an instance of its own, as an interaction in the cell does: an edit that is not saved in the app */
    interact: (key: string) => {
      const row = comp.getView()(cellParams(Number(key)), key);
      row.dispatch(wrapChildAction("comp", changeChildAction("text", "{{currentCell}} edited", false)));
    },
    /** what the property panel of the selected column does when its type is picked */
    pickTypeInPanel: (type: string) => comp.getSelectedComp().getComp().getPropertyView().props.children[0].props.onChange(type),
    typeOf: (key: string) => comp.getView()(cellParams(Number(key)), key).children.compType.getView(),
    templateType: () => comp.getOriginalComp().getComp().children.compType.getView(),
  };
}

describe.each([["Table", TableRenderComp], ["Table Lite", TableLiteRenderComp]] as const)("%s: changing the type of a column in its property panel", (_name, RenderComp) => {
  test.each([[SELECTED_KEY], [ROW_KEY]])("reaches the row %s that was interacted with", (key) => {
    const column = columnRender(RenderComp as typeof TableRenderComp);
    column.cell(key); // the table renders the row
    column.interact(key);
    // before: the row has the old type
    expect(column.typeOf(key)).toEqual(OLD_TYPE);

    column.pickTypeInPanel(NEW_TYPE);

    console.log("template:", column.templateType(), "row", key, ":", column.typeOf(key));
    expect(column.templateType()).toEqual(NEW_TYPE);
    expect(column.typeOf(key)).toEqual(NEW_TYPE);
  });

  test("reaches a row that was never interacted with (control)", () => {
    const column = columnRender(RenderComp as typeof TableRenderComp);
    column.cell(ROW_KEY);

    column.pickTypeInPanel(NEW_TYPE);

    expect(column.typeOf(ROW_KEY)).toEqual(NEW_TYPE);
  });
});
