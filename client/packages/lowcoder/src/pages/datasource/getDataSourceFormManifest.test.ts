import { DatasourceType } from "constants/queryConstants";
import { DataSourcePluginMeta } from "lowcoder-sdk/dataSource";
import { DatasourceFormRegistry } from "./form/datasourceFormRegistry";
import { PluginDataSourceForm } from "./form/pluginDataSourceForm";
import { getDataSourceFormManifest } from "./getDataSourceFormManifest";

const plugin = (overrides: Partial<DataSourcePluginMeta> = {}) =>
  ({ id: "duck", dataSourceConfig: { type: "dataSource", params: [] }, ...overrides }) as DataSourcePluginMeta;

describe("getDataSourceFormManifest", () => {
  test("a built-in type gets its registered manifest", () => {
    expect(getDataSourceFormManifest("mysql")).toBe(DatasourceFormRegistry.mysql);
    expect(getDataSourceFormManifest("restApi")).toBe(DatasourceFormRegistry.restApi);
  });

  test("a type without a registered form has no manifest", () => {
    expect(getDataSourceFormManifest("alasql")).toBeUndefined();
  });

  test("a plugin always gets the generic plugin form, even for a built-in type name", () => {
    expect(getDataSourceFormManifest("mysql", plugin())?.form).toBe(PluginDataSourceForm);
  });

  test("a plugin's connection test is offered only when the plugin asks to validate its settings", () => {
    expect(getDataSourceFormManifest("duck" as DatasourceType, plugin({ shouldValidateDataSourceConfig: true }))?.enableTest).toBe(true);
    expect(getDataSourceFormManifest("duck" as DatasourceType, plugin({ shouldValidateDataSourceConfig: false }))?.enableTest).toBe(false);
    expect(getDataSourceFormManifest("duck" as DatasourceType, plugin())?.enableTest).toBe(false);
  });
});
