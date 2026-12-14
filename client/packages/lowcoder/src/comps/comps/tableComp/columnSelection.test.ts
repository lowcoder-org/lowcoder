// loaded first, as the application does: the comp modules import each other in a cycle
import "comps/queries/queryComp";
import { ColumnComp } from "comps/comps/tableComp/column/tableColumnComp";
import { evalAndReduce } from "comps/utils";
import { userSelectableColumns } from "./columnSelection";

/** Which columns the table's column chooser offers. */
const column = (value: Record<string, unknown>) => evalAndReduce(new ColumnComp({ value: value as any }));
const offered = (columns: ReturnType<typeof column>[]) => {
  const titles = userSelectableColumns(columns).map((c) => c.getView().title);
  console.log("[columnSelection] offered", titles);
  return titles;
};

describe("userSelectableColumns", () => {
  test("keeps the visible columns in order and drops a hidden one", () => {
    expect(offered([column({ title: "a" }), column({ title: "hidden", hide: true }), column({ title: "b" })])).toEqual(["a", "b"]);
  });

  test("keeps a column the user has hidden in the chooser", () => {
    expect(offered([column({ title: "a", tempHide: true })])).toEqual(["a"]);
  });

  test("reads a bound hide expression through its value", () => {
    expect(offered([column({ title: "bound-hidden", hide: "{{ 1 < 2 }}" }), column({ title: "bound-shown", hide: "{{ 1 > 2 }}" })])).toEqual([
      "bound-shown",
    ]);
  });
});
