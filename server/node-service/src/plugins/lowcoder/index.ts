import { readYaml, specsToOptions, version2spec } from "../../common/util";
import _ from "lodash";
import path from "path";
import { OpenAPIV3, OpenAPI } from "openapi-types";
import { ConfigToType, DataSourcePlugin } from "lowcoder-sdk/dataSource";
import { runOpenApi } from "../openApi";
import { defaultParseOpenApiOptions, parseOpenApi, ParseOpenApiOptions } from "../openApi/parse";

import spec10 from './lowcoder.spec-v1.0.json';
import spec11 from './lowcoder.spec-v1.1.json';
import spec12 from './lowcoder.spec-v1.2.json';
import spec13 from './lowcoder.spec-v1.3.json';

const specs = {
  "v1.0": spec10,
  "v1.1": spec11,
  "v1.2": spec12,
  "v1.3": spec13,
}

const dataSourceConfig = {
  type: "dataSource",
  params: [
    {
      key: "serverURL",
      type: "textInput",
      label: "Lowcoder API Service URL",
      rules: [{ required: true }],
      placeholder: "https://<your-lowcoder-api-service>:port",
      tooltip: "Input the server url of your self-hosting instance or api-service.lowcoder.cloud if you are running your apps on the free public Community Edition Cloud Service.",
    },
    {
      type: "password",
      key: "bearerAuth.value",
      label: "API Key",
      "tooltip": "API Key Authentication with a Bearer token. Copy your API Key here. (e.g. 'Bearer eyJhbGciO...')",
      "placeholder": "API Key Authentication with a Bearer token. Copy your API Key here. (e.g. 'Bearer eyJhbGciO...')"
    },
    {
      label: "Spec Version",
      key: "specVersion",
      type: "select",
      tooltip: "Version of the spec file.",
      placeholder: "v1.0",
      options: specsToOptions(specs)
    },
]
} as const;

/**
 * Action texts that the bundled specs get wrong, by operation id. The ids stay as they are, because saved queries store them
 * as their action name. They come from the api-service annotations the specs were generated from
 * (`LibraryQueryEndpoints`, `LibraryQueryRecordEndpoints`, `ApplicationRecordEndpoints`), so the server's own OpenAPI
 * document keeps them until a separate API change renames them there.
 */
const ACTION_TEXT_CORRECTIONS: Readonly<Record<string, { label: string; description?: string }>> = {
  listLibrartQueriesByOrg: { label: "ListLibraryQueriesByOrg" },
  deleteLibrartQueryRecord: { label: "DeleteLibraryQueryRecord" },
  // these two are swapped: the first answers one record, the second a list
  listApplicationRecords: {
    label: "GetApplicationRecord",
    description: "Get one Application Record by application and record ID",
  },
  getApplicationRecord: {
    label: "ListApplicationRecords",
    description: "List the Application Records of an application",
  },
};

const correctionOf = (operation: OpenAPI.Operation) =>
  ACTION_TEXT_CORRECTIONS[operation.operationId || ""];

const parseOptions: ParseOpenApiOptions = {
  actionLabel: (method: string, path: string, operation: OpenAPI.Operation) => {
    return correctionOf(operation)?.label ?? _.upperFirst(operation.operationId || "");
  },
  actionDescription: (method: string, path: string, operation: OpenAPI.Operation) => {
    return correctionOf(operation)?.description ?? defaultParseOpenApiOptions.actionDescription(method, path, operation);
  },
};

type DataSourceConfigType = ConfigToType<typeof dataSourceConfig>;

const lowcoderPlugin: DataSourcePlugin<any, DataSourceConfigType> = {
  id: "lowcoder",
  name: "Lowcoder API",
  icon: "lowcoder.svg",
  category: "App Development",
  dataSourceConfig,
  queryConfig: async (data) => {
    const { actions, categories } = await parseOpenApi(version2spec(specs, data.specVersion) as unknown as OpenAPI.Document, parseOptions);
    return {
      type: "query",
      label: "Action",
      categories: {
        label: "Resources",
        items: categories,
      },
      actions,
    };
  },
  run: function (actionData, dataSourceConfig): Promise<any> {
    
    const { serverURL, specVersion, dynamicParamsConfig, ...otherDataSourceConfig } = dataSourceConfig;

    const runApiDsConfig = {
      url: "",
      serverURL: serverURL,
      dynamicParamsConfig: otherDataSourceConfig,
      specVersion: specVersion
    };

    return runOpenApi(actionData, runApiDsConfig, version2spec(specs, dataSourceConfig.specVersion) as OpenAPIV3.Document);
  },
};

export default lowcoderPlugin;
