import _ from "lodash";
import { toString, toNumber, toBoolean } from "../common/util";
import { getDynamicStringSegments, isDynamicSegment, RelaxedJsonParser } from "lowcoder-core";
import jsonPath from "jsonpath";
import plugins from "../plugins";
import {
  Config,
  DataSourcePlugin,
  DataSourcePluginMeta,
  DynamicConfig,
  DynamicConfigObject,
  MixedConfig,
  PluginContext,
} from "lowcoder-sdk/dataSource";
import { badRequest, ServiceError } from "../common/error";
import { headerRecordOf, OutboundSettings, runWithOutbound } from "../common/outbound";
import { Request } from "express";

function isReadOnlyArray(obj: any): obj is readonly any[] {
  return Array.isArray(obj);
}

type EvalContext = { key: string; value: any }[];

function evalDynamicSegment(segment: string, context: Record<string, any>) {
  if (!isDynamicSegment(segment)) {
    return segment;
  }
  const segmentRaw = segment.slice(2, -2);
  return context[segmentRaw];
}

class CodeValueParser extends RelaxedJsonParser {
  evalDynamicSegment(segment: string): any {
    return evalDynamicSegment(segment, this.context);
  }
}

export function evalCodeToValue(dsl: string, context: EvalContext, isJson: boolean = false) {
  if (!dsl) {
    return undefined;
  }

  if (typeof dsl !== "string") {
    return dsl;
  }

  const contextMap = Object.fromEntries(context.map((i) => [i.key, i.value]));
  if (isJson) {
    const parser = new CodeValueParser(dsl, contextMap);
    const value = parser.parse().value;
    return value;
  }

  const values = getDynamicStringSegments(dsl).map((segment) => {
    return evalDynamicSegment(segment, contextMap);
  });

  return values.length === 1 ? values[0] : values.join("");
}

export async function evalToValue<T extends Config>(
  cfg: T,
  dsl: any,
  context: EvalContext,
  dataSourceData: any
): Promise<any> {
  const config = isDynamicConfig(cfg) ? await cfg(dataSourceData) : cfg;

  if (isReadOnlyArray(config)) {
    const result: Record<string, any> = {};
    for (const item of config) {
      result[item.key] = await evalToValue(item, _.get(dsl, item.key), context, dataSourceData);
    }
    return result;
  }

  if (config.type === "query") {
    const actionName = dsl["actionName"];
    const action = config.actions.find((i) => i.actionName === actionName);
    if (!action) {
      throw badRequest(`invalid query dsl, the action name ${actionName} not defined in plugin`);
    }
    const actionDsl = dsl["action"];
    const actionCompValue = await evalToValue(action.params, actionDsl, context, dataSourceData);
    return {
      actionName,
      ...actionCompValue,
    };
  }

  if (
    config.type === "textInput" ||
    config.type === "select" ||
    config.type === "password" ||
    config.type === "sqlInput" ||
    config.type === "graphqlInput"
  ) {
    return toString(evalCodeToValue(dsl, context));
  }

  if (config.type === "numberInput") {
    return toNumber(evalCodeToValue(dsl, context));
  }

  if (config.type === "booleanInput" || config.type === "switch" || config.type === "checkbox") {
    return toBoolean(evalCodeToValue(dsl, context));
  }

  if (config.type === "jsonInput" || config.type === "file") {
    return evalCodeToValue(dsl, context, true);
  }

  if (config.type === "keyValueInput") {
    if (!Array.isArray(dsl)) {
      return [];
    }
    return dsl.map(({ key, value }) => {
      return {
        key: evalCodeToValue(key, context),
        value: evalCodeToValue(value, context, config.valueType === "json"),
      };
    });
  }

  throw new ServiceError(`invalid plugin definition, unknown config type: ${(config as any).type}`);
}

export function getPlugin(id: string, ctx: PluginContext) {
  for (const item of plugins) {
    if (typeof item === "function") {
      const plugin = item(ctx);
      if (plugin.id === id) {
        return plugin;
      }
      continue;
    }
    if (item.id === id) {
      return item;
    }
  }
  throw new ServiceError(`plugin not found: ${id}`, 400);
}

export function getPluginContext(req: Request): PluginContext {
  return {
    languages: req.acceptsLanguages(),
  };
}

async function getQueryConfig(plugin: DataSourcePlugin, dataSourceConfig: any = {}) {
  if (typeof plugin.queryConfig === "function") {
    const ret = await plugin.queryConfig(dataSourceConfig);
    return ret;
  }
  return plugin.queryConfig;
}

function isDynamicConfig(config: MixedConfig): config is DynamicConfig {
  return typeof config === "function";
}

function maybeDynamicConfig<T extends MixedConfig>(config: T): T | DynamicConfigObject {
  if (isDynamicConfig(config)) {
    return {
      type: "dynamic",
    };
  }
  return config;
}

function removeFromJson() {
  return undefined;
}

const pluginMetaOps: [string, (v: any) => any][] = [
  ["$.queryConfig", maybeDynamicConfig],
  ["$.dataSourceConfig.extra", maybeDynamicConfig],
  ["$.validateDataSourceConfig", removeFromJson],
  ["$.run", removeFromJson],
];
/**
 * Plugins whose clients cannot carry the user's headers, so the forms offer no "Headers" field for them: duckdb runs an
 * embedded engine (no request at all), firebird speaks its wire protocol over TCP, and firebase-admin's Realtime Database
 * and Firestore transports take no headers (their app is also shared by all queries).
 */
const PLUGINS_WITHOUT_OUTBOUND_HEADERS: ReadonlySet<string> = new Set(["duckdb", "firebird", "firebase"]);
/** The mark of such a plugin in its meta data. */
export const OUTBOUND_HEADERS_UNSUPPORTED = "unsupported";

export function listPlugins(ctx: PluginContext, ids: string[] = []) {
  const pluginMetaList: DataSourcePluginMeta[] = [];

  plugins.forEach((i) => {
    const plugin = typeof i === "function" ? i(ctx) : _.cloneDeep(i);
    if (ids.length > 0 && !ids.includes(plugin.id)) {
      return;
    }
    const pluginMeta = {
      ...plugin,
      shouldValidateDataSourceConfig: !!plugin.validateDataSourceConfig,
      ...(PLUGINS_WITHOUT_OUTBOUND_HEADERS.has(plugin.id) ? { outboundHeaders: OUTBOUND_HEADERS_UNSUPPORTED } : {}),
    } as unknown as DataSourcePluginMeta;

    pluginMetaOps.forEach(([path, fn]) => {
      jsonPath.apply(pluginMeta, path, fn);
    });

    pluginMetaList.push(pluginMeta);
  });

  return pluginMetaList;
}

/** The "Headers" list every plugin query has beside its action; its keys and values may hold expressions. */
const QUERY_HEADERS_CONFIG = { type: "keyValueInput", key: "headers", label: "Headers", valueType: "string" } as const;

/** The user's request settings of one plugin call; a setup request has no query headers. */
function outboundOf(dataSourceConfig: any, queryHeaders: Record<string, string> = {}): OutboundSettings {
  return { datasourceHeaders: headerRecordOf(dataSourceConfig?.headers), queryHeaders };
}

async function queryHeadersOf(dsl: any, context: EvalContext, dataSourceConfig: any): Promise<Record<string, string>> {
  const rows = Array.isArray(dsl?.headers) ? dsl.headers.filter((row: unknown) => row !== null && typeof row === "object") : [];
  return headerRecordOf(await evalToValue(QUERY_HEADERS_CONFIG, rows, context, dataSourceConfig));
}

export async function runPluginQuery(
  pluginName: string,
  dsl: any,
  context: EvalContext = [],
  dataSourceConfig: any = {},
  pluginContext: PluginContext
) {
  const plugin = getPlugin(pluginName, pluginContext);
  const outbound = outboundOf(dataSourceConfig, await queryHeadersOf(dsl, context, dataSourceConfig));
  return runWithOutbound(outbound, () => runQuery(plugin, dsl, context, dataSourceConfig, pluginContext));
}

async function runQuery(
  plugin: DataSourcePlugin,
  dsl: any,
  context: EvalContext,
  dataSourceConfig: any,
  pluginContext: PluginContext
) {
  const queryConfig = await getQueryConfig(plugin, dataSourceConfig);
  const action = await evalToValue(queryConfig, dsl, context, dataSourceConfig);

  // forward cookies
  context.forEach(({ key, value }) => {
    // for oauth(inherit from login) support
    if(key == "OAUTH_ACCESS_TOKEN") {
      dataSourceConfig["OAUTH_ACCESS_TOKEN"] = value
    } else if (dataSourceConfig.dynamicParamsConfig && key in dataSourceConfig.dynamicParamsConfig) {
      // only the forwarded-cookie shape ([{ name, value }, ...], see the api-service's executeByNodeJs) is copied;
      // any other value for this key is ignored, not an error (B22)
      const first = Array.isArray(value) ? value[0] : undefined;
      if (typeof first === "object" && first !== null) {
        dataSourceConfig.dynamicParamsConfig[`${key}.value`] = first.value;
      }
    }
  });

  const result = await plugin.run(action, dataSourceConfig, pluginContext);

  return {
    result: result || {},
  };
}

export async function validatePluginDataSourceConfig(
  pluginName: string,
  dataSourceConfig: any = {},
  pluginContext: PluginContext
) {
  const plugin = getPlugin(pluginName, pluginContext);
  if (!plugin.validateDataSourceConfig) {
    throw new ServiceError(`plugin not define validateDataSourceConfig func: ${pluginName}`, 400);
  }

  const validate = plugin.validateDataSourceConfig;
  return runWithOutbound(outboundOf(dataSourceConfig), async () => validate(dataSourceConfig, pluginContext));
}

export async function getDynamicConfigDef(
  id: string,
  path: string,
  dataSourceConfig: any,
  ctx: PluginContext
): Promise<Config> {
  const plugin = getPlugin(id, ctx);
  const results = jsonPath.query(plugin, path);
  if (results.length === 0) {
    throw badRequest(`No field found with path ${path} and id ${id}`);
  }
  if (results.length > 1) {
    throw badRequest(`More than one fields found with path ${path} and id ${id}`);
  }

  const targetConfig = results[0];
  if (!isDynamicConfig(targetConfig)) {
    throw badRequest(`Target field is not a dynamic config`);
  }
  return runWithOutbound(outboundOf(dataSourceConfig), async () => targetConfig(dataSourceConfig));
}
