// loaded first, as the application does: the comp modules import each other in a cycle
import "./queryComp";
import { DatasourceInfo } from "api/datasourceApi";
import { Datasource } from "constants/datasourceConstants";
import { esConnectionPrefix } from "./esQuery";

const CONNECTION = "https://es.example.com:9200";

function listed(datasourceConfig: unknown): DatasourceInfo {
  return {
    edit: false,
    datasource: { id: "es-1", name: "es", type: "elasticSearch", datasourceConfig } as unknown as Datasource,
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
