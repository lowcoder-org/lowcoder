// loaded first, as the application does: the comp modules import each other in a cycle
import "./queryComp";
import "@testing-library/jest-dom";
import { render, screen, within } from "@testing-library/react";
import React from "react";
import { createEditorStore, EditorStoreProvider } from "comps/editorStore";
import { DatasourceInfo } from "api/datasourceApi";
import { Datasource } from "constants/datasourceConstants";
import { EsQuery, esConnectionPrefix } from "./esQuery";

const ES_DATASOURCE_ID = "es-1";
const URL_LABEL = "URL";
const SEARCH_PATH = "_search";
const SEPARATOR = "/";

/** `EsQuery` is re-declared with its property view after the builder's type was exported. */
type WithPropertyView = { propertyView(props: { datasourceId: string }): React.ReactElement };

let mockDatasourceList: DatasourceInfo[] = [];

/** What `getDataSource` reads: the datasource list of the entities. */
jest.mock("react-redux", () => ({
  useSelector: (selector: (state: unknown) => unknown) => selector({ entities: { datasource: { data: mockDatasourceList } } }),
  useDispatch: () => () => undefined,
}));

const CONNECTION = "https://es.example.com:9200";

function listed(datasourceConfig: unknown): DatasourceInfo {
  return {
    edit: false,
    datasource: { id: ES_DATASOURCE_ID, name: "es", type: "elasticSearch", datasourceConfig } as unknown as Datasource,
  };
}

describe("esConnectionPrefix", () => {
  test.each([
    ["a stored connection string (manager)", listed({ connectionString: CONNECTION }), CONNECTION],
    ["a withheld connection string (null, USE-only)", listed({ connectionString: null, username: "u" }), undefined],
    ["an empty connection string", listed({ connectionString: "" }), undefined],
    ["a withheld config (null)", listed(null), undefined],
    ["no datasource in the list", undefined, undefined],
  ])("%s", (_name, info, expected) => {
    const prefix = esConnectionPrefix(info);
    console.log("[esConnectionPrefix]", _name, "->", JSON.stringify(prefix));
    expect(prefix).toBe(expected);
  });
});

describe("the URL row of the Elasticsearch query editor", () => {
  /** Renders the property view of a SEARCH query against `list` and returns its URL row: the smallest element that holds the label and the path. */
  function urlRowOf(list: DatasourceInfo[]): HTMLElement {
    mockDatasourceList = list;
    const query = new EsQuery({ value: { esMethod: "SEARCH", httpMethod: "GET", path: SEARCH_PATH } } as never) as unknown as WithPropertyView;
    render(
      <EditorStoreProvider store={createEditorStore()}>{query.propertyView({ datasourceId: ES_DATASOURCE_ID })}</EditorStoreProvider>
    );
    let row = screen.getByText(SEARCH_PATH);
    while (!within(row).queryByText(URL_LABEL)) {
      row = row.parentElement as HTMLElement;
    }
    console.log("[esConnectionPrefix] URL row text", JSON.stringify(row.textContent));
    return row;
  }

  test("a manager sees the connection string in front of the prefix input and the path, with a separator after each part", () => {
    const row = urlRowOf([listed({ connectionString: CONNECTION })]);
    const connection = within(row).getByText(CONNECTION);
    const path = within(row).getByText(SEARCH_PATH);
    expect(connection.compareDocumentPosition(path) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // connection / prefix / path
    expect(within(row).getAllByText(SEPARATOR)).toHaveLength(2);
  });

  test.each([
    ["a withheld connection string", [listed({ connectionString: null, username: "u" })]],
    ["a datasource that is not in the list", []],
  ])("%s shows no prefix and no separator in front of the prefix input", (_name, list) => {
    const row = urlRowOf(list);
    expect(screen.queryByText(CONNECTION)).not.toBeInTheDocument();
    expect(within(row).getByText(SEARCH_PATH)).toBeInTheDocument();
    // prefix / path only
    expect(within(row).getAllByText(SEPARATOR)).toHaveLength(1);
  });
});
