import { kvToRecord } from "../../common/util";
import { ConfigToType, DataSourcePlugin, PluginContext } from "lowcoder-sdk/dataSource";
import { graphQLQueryConfig } from "../graphql/queryConfig";
import { runGraphQL } from "../graphql/run";

export const dataSourceConfig = {
  type: "dataSource",
  params: [
    {
      type: "textInput",
      label: "Endpoint",
      key: "endpoint",
      rules: [{ required: true }],
      placeholder: "https://gitlab.mycompany.com/api/graphql",
    },
    {
      type: "password",
      label: "Access Token",
      key: "token",
      rules: [{ required: true }],
    },
    {
      type: "keyValueInput",
      label: "Headers",
      key: "headers",
      valueType: "string",
    },
  ],
} as const;

const gitlabPlugin: DataSourcePlugin<
  ConfigToType<typeof graphQLQueryConfig>,
  ConfigToType<typeof dataSourceConfig>
> = {
  id: "gitlab",
  name: "Gitlab",
  category: "App Development",
  icon: "gitlab.svg",
  dataSourceConfig,
  queryConfig: graphQLQueryConfig,
  run: function (actionData, dataSourceConfig, context: PluginContext): Promise<any> {
    // the data source's headers are added by runGraphQL, below the query's (common/outbound.ts)
    const { endpoint, token } = dataSourceConfig;
    const { query, variables: variableKvs, headers: queryHeaders } = actionData;
    const headers = {
      ...kvToRecord(queryHeaders),
      "PRIVATE-TOKEN": token,
    };
    const variables = kvToRecord(variableKvs);
    return runGraphQL(endpoint, query, variables, headers);
  },
};

export default gitlabPlugin;
