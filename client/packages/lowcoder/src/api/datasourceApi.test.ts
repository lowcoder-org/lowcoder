import { DatasourceApi } from "api/datasourceApi";
import { DEFAULT_TEST_DATA_SOURCE_TIMEOUT_MS } from "constants/apiConstants";
import { stubApi } from "test/httpBoundary.test.helpers";
import { ApiContract, expectContract } from "api/apiContract.test.helpers";

const REQUEST = { id: "ds-1", name: "ds", type: "mysql", organizationId: "org-1", datasourceConfig: { host: "h" } } as any;

const CONTRACTS: ApiContract[] = [
  {
    name: "fetchJsDatasourceByApp puts the app into the URL",
    call: () => DatasourceApi.fetchJsDatasourceByApp("app-1"),
    method: "get",
    url: "datasources/jsDatasourcePlugins?appId=app-1",
  },
  {
    name: "fetchJsDatasourcePaginationByApp keeps the app in the URL and sends the paging as query",
    call: () => DatasourceApi.fetchJsDatasourcePaginationByApp({ appId: "app-1", pageNum: 2, pageSize: 5 } as any),
    method: "get",
    url: "datasources/jsDatasourcePlugins?appId=app-1",
    params: { pageNum: 2, pageSize: 5 },
  },
  {
    name: "fetchDatasourceByApp",
    call: () => DatasourceApi.fetchDatasourceByApp("app-1"),
    method: "get",
    url: "datasources/listByApp?appId=app-1",
  },
  {
    name: "fetchDatasourceByOrg",
    call: () => DatasourceApi.fetchDatasourceByOrg("org-1"),
    method: "get",
    url: "datasources/listByOrg?orgId=org-1",
  },
  {
    name: "fetchDatasourcePaginationByOrg keeps the organization in the URL and sends the paging as query",
    call: () => DatasourceApi.fetchDatasourcePaginationByOrg({ orgId: "org-1", pageNum: 1, pageSize: 10 } as any),
    method: "get",
    url: "datasources/listByOrg?orgId=org-1",
    params: { pageNum: 1, pageSize: 10 },
  },
  { name: "getDatasourceById", call: () => DatasourceApi.getDatasourceById("ds-1"), method: "get", url: "datasources/ds-1" },
  {
    name: "createDatasource posts the request",
    call: () => DatasourceApi.createDatasource(REQUEST),
    method: "post",
    url: "datasources",
    body: REQUEST,
  },
  {
    name: "updateDatasource puts the request to the datasource URL",
    call: () => DatasourceApi.updateDatasource(REQUEST, "ds-1"),
    method: "put",
    url: "datasources/ds-1",
    body: REQUEST,
  },
  { name: "deleteDatasource", call: () => DatasourceApi.deleteDatasource("ds-1"), method: "delete", url: "datasources/ds-1" },
  {
    name: "fetchDatasourceStructure does not ignore the cache by default",
    call: () => DatasourceApi.fetchDatasourceStructure("ds-1"),
    method: "get",
    url: "datasources/ds-1/structure?ignoreCache=false",
  },
  {
    name: "fetchDatasourceStructure can ignore the cache",
    call: () => DatasourceApi.fetchDatasourceStructure("ds-1", true),
    method: "get",
    url: "datasources/ds-1/structure?ignoreCache=true",
  },
  {
    name: "fetchDatasourceType reads the datasource types of the organization",
    call: () => DatasourceApi.fetchDatasourceType("org-1"),
    method: "get",
    url: "/organizations/org-1/datasourceTypes",
  },
  {
    name: "fetchDynamicPluginConfig posts one request as a list",
    call: () => DatasourceApi.fetchDynamicPluginConfig("plugin", "/path", { a: 1 }, "ds-1"),
    method: "post",
    url: "datasources/getPluginDynamicConfig",
    body: [{ pluginName: "plugin", path: "/path", dataSourceConfig: { a: 1 }, dataSourceId: "ds-1" }],
  },
];

describe("DatasourceApi", () => {
  it.each(CONTRACTS)("$name", async (contract) => {
    await expectContract(contract);
  });

  it("testDatasource posts the request to the test URL with the long test timeout", async () => {
    const api = stubApi({ post: { "datasources/test": { success: true } } });
    await DatasourceApi.testDatasource(REQUEST);
    const [call] = api.calls();
    expect(api.calls()).toHaveLength(1);
    expect(call.body).toBe(REQUEST);
    expect(call.params).toBeUndefined();
    expect(call.config?.timeout).toBe(DEFAULT_TEST_DATA_SOURCE_TIMEOUT_MS);
  });
});
