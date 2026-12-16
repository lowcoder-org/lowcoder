import { evalAndReduce } from "comps/utils";
import { reduceInContext } from "comps/utils/reduceContext";
import { ColumnListComp, tableDataRowExample } from "./tableColumnListComp";
import { col } from "../tableLite.test.helpers";

type ListValue = Array<Record<string, unknown>>;

/** A column list whose dispatches reduce it again, as the container of the table does. */
function mountList(value: ListValue) {
  let list: any = new ColumnListComp({
    dispatch: (action: any) => {
      list = evalAndReduce(list.reduce(action));
    },
    value,
  } as any);
  list = evalAndReduce(list);
  const dataIndexes = () => list.getView().map((c: any) => c.getView().dataIndex);
  return { list: () => list as ColumnListComp & Record<string, any>, dataIndexes };
}

const ID_NAME = [col("id"), col("name")];

describe("tableDataRowExample", () => {
  test("is nothing for no rows", () => {
    expect(tableDataRowExample([])).toBeUndefined();
    expect(tableDataRowExample(undefined as any)).toBeUndefined();
  });

  test("is nothing for rows that are strings (an array in text form)", () => {
    expect(tableDataRowExample(["[1, 2]"] as any)).toBeUndefined();
  });

  test("merges the keys of the first 50 rows, the first value of a key wins", () => {
    expect(tableDataRowExample([{ a: 1 }, { a: 2, b: 3 }, { c: 4 }])).toEqual({ a: 1, b: 3, c: 4 });
  });

  test("keys that only appear after the first 50 rows are not in the example", () => {
    const rows: any[] = Array.from({ length: 50 }, () => ({ a: 1 }));
    rows.push({ late: 1 });
    expect(tableDataRowExample(rows)).toEqual({ a: 1 });
  });

  test("a row key that is null or undefined is still a key of the example", () => {
    expect(tableDataRowExample([{ a: null }, { a: 5, b: undefined }])).toEqual({ a: null, b: undefined });
  });
});

describe("a change of the table data", () => {
  const dataChanged = (m: ReturnType<typeof mountList>, rowExample: Record<string, unknown>, data: any[] = [rowExample], extra: Record<string, unknown> = {}) =>
    m.list().dispatch(m.list().dataChangedAction({ rowExample: rowExample as any, doGeneColumn: true, dynamicColumn: false, data, ...extra }));

  test("adds a column for every key of the data that has none, titled by the key and in key order", () => {
    const m = mountList(ID_NAME);
    dataChanged(m, { id: 1, name: "a", team: "x", age: 3 });
    expect(m.dataIndexes()).toEqual(["id", "name", "team", "age"]);
    const added = m.list().getView()[2].getView();
    expect(added).toMatchObject({ title: "team", autoWidth: "fixed", isCustom: false });
    expect(added.width).toBeGreaterThan(0);
  });

  test("deletes the columns whose key is gone but keeps the custom columns", () => {
    const m = mountList([...ID_NAME, col("old"), col("mine", { isCustom: true })]);
    dataChanged(m, { id: 1, name: "a" });
    expect(m.dataIndexes()).toEqual(["id", "name", "mine"]);
  });

  test("deletes a column named children, whose data is the tree of rows, and adds none for it", () => {
    const m = mountList([col("id"), col("children")]);
    dataChanged(m, { id: 1, children: [{ id: 2 }] }, [{ id: 1, children: [{ id: 2 }] }]);
    expect(m.dataIndexes()).toEqual(["id"]);
  });

  test("a key named children that is not a tree gets a column", () => {
    const m = mountList([col("id")]);
    dataChanged(m, { id: 1, children: "text" }, [{ id: 1, children: "text" }]);
    expect(m.dataIndexes()).toEqual(["id", "children"]);
  });

  test("a data change that does not ask for new columns leaves the columns alone", () => {
    const m = mountList(ID_NAME);
    dataChanged(m, { other: 1 }, [{ other: 1 }], { doGeneColumn: false });
    expect(m.dataIndexes()).toEqual(["id", "name"]);
  });

  test("rows without keys or without an example leave the columns alone", () => {
    const m = mountList(ID_NAME);
    dataChanged(m, {});
    dataChanged(m, undefined as any, []);
    expect(m.dataIndexes()).toEqual(["id", "name"]);
  });

  test("columns that already match the data are not touched", () => {
    const m = mountList(ID_NAME);
    const before = m.list();
    dataChanged(m, { id: 1, name: "a" });
    expect(m.list().getView()[0]).toBe(before.getView()[0]);
    expect(m.dataIndexes()).toEqual(["id", "name"]);
  });

  test("a published app generates no columns unless the columns are dynamic", () => {
    const readOnly = mountList(ID_NAME);
    reduceInContext({ readOnly: true }, () => dataChanged(readOnly, { id: 1, name: "a", team: "x" }));
    expect(readOnly.dataIndexes()).toEqual(["id", "name"]);
    const dynamic = mountList(ID_NAME);
    reduceInContext({ readOnly: true }, () => dataChanged(dynamic, { id: 1, name: "a", team: "x" }, undefined, { dynamicColumn: true }));
    expect(dynamic.dataIndexes()).toEqual(["id", "name", "team"]);
  });
});

describe("filtered values", () => {
  test("are set on the columns whose data index is named, the others are left alone", () => {
    const m = mountList([col("id"), col("name"), col("team")]);
    m.list().dispatch(m.list().setFilteredValuesAction({ name: ["a", "b"], ghost: ["x"] }));
    expect(m.list().getView().map((c: any) => c.children.filteredValue.getView())).toEqual([[], ["a", "b"], []]);
  });

  test("a value that is missing sets an empty list", () => {
    const m = mountList([col("id", { filteredValue: ["x"] })]);
    m.list().dispatch(m.list().setFilteredValuesAction({ id: undefined as any }));
    expect(m.list().getView()[0].children.filteredValue.getView()).toEqual([]);
  });

  test("names that match no column change nothing", () => {
    const m = mountList(ID_NAME);
    const before = m.list();
    expect(before.reduce(before.setFilteredValuesAction({ ghost: ["x"] }))).toBe(before);
  });
});

describe("the edit sets (editing is off in Table Lite)", () => {
  test("are empty and clearing them does nothing", () => {
    const m = mountList(ID_NAME);
    expect(m.list().getChangeSet()).toEqual({});
    expect(() => m.list().dispatchClearChangeSet()).not.toThrow();
    expect(() => m.list().dispatchClearInsertSet()).not.toThrow();
  });
});

describe("nodes of the columns", () => {
  test("the node of a field has one entry per column and is the same node while the columns are the same", () => {
    const m = mountList(ID_NAME);
    const first = m.list().getColumnsNode("dataIndex");
    expect(Object.keys(first.children)).toEqual(["0", "1"]);
    expect(m.list().getColumnsNode("dataIndex")).toBe(first);
    expect(m.list().withParamsNode()).toBe(m.list().withParamsNode());
  });

  test("a change to one field gives a new node for that field only", () => {
    const m = mountList(ID_NAME);
    const dataIndexes = m.list().getColumnsNode("dataIndex");
    const sortables = m.list().getColumnsNode("sortable");
    m.list().getView()[0].children.sortable.dispatchChangeValueAction(true);
    expect(m.list().getColumnsNode("dataIndex")).toBe(dataIndexes);
    expect(m.list().getColumnsNode("sortable")).not.toBe(sortables);
  });

  test("a column that is added or removed gives new nodes", () => {
    const m = mountList(ID_NAME);
    const before = m.list().getColumnsNode("dataIndex");
    m.list().dispatch(m.list().pushAction(col("team") as any));
    expect(m.list().getColumnsNode("dataIndex")).not.toBe(before);
    expect(Object.keys(m.list().getColumnsNode("dataIndex").children)).toEqual(["0", "1", "2"]);
  });
});

describe("selection", () => {
  test("the selection of every column render moves with the selection action", () => {
    const m = mountList(ID_NAME);
    m.list().dispatch(m.list().setSelectionAction("4"));
    expect(m.list().getView().map((c: any) => c.children.render.getSelection())).toEqual(["4", "4"]);
  });
});
