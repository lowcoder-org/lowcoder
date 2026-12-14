import { DataSourceDataType } from "./dataSourceConfig";
import { ActionDataType } from "./queryConfig";
import { BigQuery } from "@google-cloud/bigquery";
import { googleOutboundInterceptor } from "../../common/googleOutbound";

function getClient(params: DataSourceDataType) {
  const credentials = JSON.parse(params.privateKey);
  // spread: BigQueryOptions does not declare interceptors_, which the client's base class reads
  const outbound = { interceptors_: [googleOutboundInterceptor({ quotaProject: !!credentials?.quota_project_id })] };
  return new BigQuery({
    credentials,
    location: params.region,
    ...outbound,
  });
}

export async function validateDataSourceConfig(dataSourceConfig: DataSourceDataType) {
  try {
    const client = getClient(dataSourceConfig);
    await client.getDatasets();
    return {
      success: true,
    };
  } catch (e) {
    throw e;
  }
}

export default async function run(action: ActionDataType, dataSourceConfig: DataSourceDataType) {
  const client = getClient(dataSourceConfig);
  if (action.actionName === "Query") {
    const [results] = await client.query(action.googleSQL);
    return results;
  }
}
