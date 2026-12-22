import { i18nObjs } from "i18n";
import { defaultTableData } from "./mockTableComp";

describe("defaultTableData", () => {
  const nameGenerator = {} as any;

  it("gives the table the sample data and the sample columns when no query is selected", () => {
    const data = defaultTableData("table1", nameGenerator, undefined) as any;
    expect(JSON.parse(data.data)).toEqual(i18nObjs.table.defaultData);
    expect(data.columns.map((c: any) => c.dataIndex)).toEqual(i18nObjs.table.columns.map((c: any) => c.key));
    expect(data.toolbar).toEqual({ showDownload: true, showFilter: true, showRefresh: true });
  });

  it("binds the table to the data of the selected query when the query returns a list", () => {
    const editorState = {
      selectedQueryComp: () => ({ children: { data: { getView: () => [{ a: 1 }] }, name: { getView: () => "query1" } } }),
    } as any;
    expect(defaultTableData("table1", nameGenerator, editorState)).toEqual({
      toolbar: { showDownload: true, showFilter: true, showRefresh: true },
      data: "{{ query1.data }}",
    });
  });

  it("keeps the sample data when the selected query has no list result", () => {
    const editorState = {
      selectedQueryComp: () => ({ children: { data: { getView: () => ({ not: "a list" }) }, name: { getView: () => "query1" } } }),
    } as any;
    const data = defaultTableData("table1", nameGenerator, editorState) as any;
    expect(JSON.parse(data.data)).toEqual(i18nObjs.table.defaultData);
  });
});
