import { DatasourceType } from "@lowcoder-ee/constants/queryConstants";
import { DatasourceConfigType, ListedDatasourceConfigType } from "api/datasourceApi";
import { getBottomResIcon } from "@lowcoder-ee/util/bottomResUtils";
import { trans } from "i18n";
import { DataSourcePluginMeta } from "lowcoder-sdk/dataSource";

/** `DataSourcePluginMeta.outboundHeaders` of a plugin whose client cannot carry headers (node-service `listPlugins`). */
export const OUTBOUND_HEADERS_UNSUPPORTED: NonNullable<DataSourcePluginMeta["outboundHeaders"]> = "unsupported";

export const databasePlugins: Partial<DatasourceType>[] = [
  "mysql",
  "mongodb",
  "postgres",
  "redis",
  "es",
  "mssql",
  "oracle",
  "clickHouse",
  "snowflake",
  "mariadb",
  "alasql",
];

export const apiPluginsForQueryLibrary: Partial<DatasourceType>[] = [
  "restApi",
  "smtp",
  "graphql",
  "googleSheets",
];

export const apiPlugins: Partial<DatasourceType>[] = [...apiPluginsForQueryLibrary];

export interface Datasource {
  id: string;
  name: string;
  type: DatasourceType;
  organizationId: string;
  /**
   * `null` in a datasource list for a user who cannot manage the datasource, when withholding its stored values
   * fails. Otherwise those values are withheld inside the config: every member of a JS plugin's config, a REST or
   * GraphQL `body` (`null`), the headers, parameters and form body (`[]`), a SQL `extParams` (`{}`) and password
   * (`null`), an Oracle `jdbcUrl` and an Elasticsearch `connectionString` (`null`).
   */
  datasourceConfig: ListedDatasourceConfigType | null;
  // USER_CREATED(0):  user self create
  // SYSTEM_TEMPLATE(1) for example: onboard datasource, template datasource
  // SYSTEM_PREDEFINED(2) for example: rest api empty datasource
  creationSource: 0 | 1 | 2;
  createTime: number;
  pluginDefinition?: DataSourcePluginMeta;
}

/** A datasource as create, test and update take it: its config holds no withheld (`null`) value. */
export type DatasourceRequest = Partial<Omit<Datasource, "datasourceConfig">> & { datasourceConfig?: DatasourceConfigType };

export const QUICK_REST_API_ID = "#QUICK_REST_API";
export const QUICK_GRAPHQL_ID = "#QUICK_GRAPHQL";
export const JS_CODE_ID = "#JS_CODE";
export const OLD_LOWCODER_DATASOURCE: Partial<DatasourceType>[] = [];
export const QUICK_SSE_HTTP_API_ID = "#QUICK_REST_API";
