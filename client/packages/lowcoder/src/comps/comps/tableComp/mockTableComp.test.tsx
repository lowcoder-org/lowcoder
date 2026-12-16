import { NameGenerator } from "comps/utils";
import { defaultTableData } from "./mockTableComp";

const queryEditorState = (data: unknown, name: string) =>
  ({ selectedQueryComp: () => ({ children: { data: { getView: () => data }, name: { getView: () => name } } }) }) as any;

describe("defaultTableData", () => {
  const generator = new NameGenerator();

  test("binds the data of the selected query when it returns a list", () => {
    const value = defaultTableData("table1", generator, queryEditorState([{ a: 1 }], "query7")) as any;
    expect(value.data).toBe("{{ query7.data }}");
    expect(value.toolbar).toEqual({ showDownload: true, showFilter: true, showRefresh: true });
    expect(value.columns).toBeUndefined();
  });

  test("falls back to the sample data and columns without a query, or with one that returns no list", () => {
    [undefined, queryEditorState(undefined, "q"), queryEditorState({ a: 1 }, "q"), { selectedQueryComp: () => undefined } as any].forEach((state) => {
      const value = defaultTableData("table1", generator, state) as any;
      expect(JSON.parse(value.data).length).toBeGreaterThan(0);
      expect(value.columns.length).toBeGreaterThan(0);
      expect(value.columns[0].dataIndex).toBeTruthy();
      expect(value.toolbar.showRefresh).toBe(true);
    });
  });
});
