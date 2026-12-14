import { createPublicKey, verify } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { createNodePluginDatasource, LowcoderApiError, nodePluginDatasourceBody, pluginDynamicConfigRaw, testDatasourceRaw } from "../../src/api/client";
import { API_OK, API_PATHS, COUCHDB, DYNAMODB, FIREBIRD, LIBSQL, orgDatasourceTypesPath, RUN_FLAGS, S3, TAGS } from "../../src/constants";
import { nodePluginQuery } from "../../src/dsl/builders";
import {
  parsePluginRecording,
  RECORDED_PLUGINS_DIR,
  RecordedFixtureError,
  recordedPluginDatasource,
  recordedPluginQuery,
  type RecordedPluginDatasource,
  type RecordedPluginQuery,
} from "../../src/dsl/recorded";
import { couchdbAdmin, couchdbConnection, couchdbDirect, CouchdbSidecarMissingError } from "../../src/datasource/couchdb";
import { DYNAMODB_CONTENT_TYPE, DYNAMODB_TARGET_PREFIX, dynamodbConnection, dynamodbDirect, DynamodbSidecarMissingError } from "../../src/datasource/dynamodb";
import { FIREBIRD_ITEMS, firebirdConnection, FirebirdSidecarMissingError } from "../../src/datasource/firebird";
import { LIBSQL_PIPELINE_PATH, libsqlConnection, libsqlDirect, LibsqlSidecarMissingError } from "../../src/datasource/libsql";
import { amzDate, s3Connection, s3CreateBucket, s3Direct, s3DirectKeys, s3Path, s3Query, s3RemoveBucket, S3SidecarAddressError, S3SidecarMissingError, signS3Request, xmlValues } from "../../src/datasource/s3";
import {
  NODE_PLUGIN_FIXTURE_PLACEHOLDER_URL,
  NODE_PLUGIN_IDS,
  nodePluginIdsOf,
  OPEN_API_FIXTURE_KEY_HEADER,
  OPEN_API_FIXTURE_OPERATION,
  OPEN_API_FIXTURE_SCHEME,
  OPEN_API_FIXTURE_SPEC,
  parseBasicAuthorization,
  parseSigV4Authorization,
  parseUpstreamFailure,
} from "../../src/datasource/node-plugins";

/**
 * Stack-free unit spec of the node-service data source helpers (parser, loaders, builder, body helper, catalogue filter).
 * It carries the selection tag of the node-service tests although it is a unit spec (accepted exception to "unit tests are
 * untagged", AGENTS.md section 6).
 */
const PLUGIN_ID = "demoplugin";
const RECORDED_QUERY: RecordedPluginQuery = {
  compType: PLUGIN_ID,
  comp: { actionName: "run_it", action: { "query_@_sql": "select 1", "query_@_limit": 10, nested: { deep: ["a"] } }, headers: [] },
};
const RECORDED_DATASOURCE: RecordedPluginDatasource = {
  name: PLUGIN_ID,
  type: PLUGIN_ID,
  datasourceConfig: { url: NODE_PLUGIN_FIXTURE_PLACEHOLDER_URL, token: "placeholder", mode: "recorded" },
};
const BUILD_PARAMS = { id: "q1", name: "query1", datasourceId: "ds1" };

test.describe("node-service data source helpers", { tag: [TAGS.NODE_SERVICE] }, () => {
  test("parsePluginRecording accepts a saved query and a data source body", () => {
    expect(parsePluginRecording("plugins/x/xQuery", JSON.stringify(RECORDED_QUERY), { compType: PLUGIN_ID })).toEqual(RECORDED_QUERY);
    expect(parsePluginRecording("plugins/x/xDatasource", JSON.stringify(RECORDED_DATASOURCE), { type: PLUGIN_ID })).toEqual(RECORDED_DATASOURCE);
  });

  test("parsePluginRecording rejects a wrong type, a missing actionName and malformed text with RecordedFixtureError naming the file", () => {
    const label = "plugins/x/xQuery";
    const rejected: [string, string, { compType?: string; type?: string }, RegExp][] = [
      ["a wrong compType", JSON.stringify({ ...RECORDED_QUERY, compType: "other" }), { compType: PLUGIN_ID }, /compType "other", expected "demoplugin"/],
      ["no comp.actionName", JSON.stringify({ compType: PLUGIN_ID, comp: { action: {} } }), { compType: PLUGIN_ID }, /string `actionName`/],
      ["a numeric comp.actionName", JSON.stringify({ compType: PLUGIN_ID, comp: { actionName: 1, action: {} } }), { compType: PLUGIN_ID }, /string `actionName`/],
      ["no comp.action", JSON.stringify({ compType: PLUGIN_ID, comp: { actionName: "a" } }), { compType: PLUGIN_ID }, /`action` object/],
      ["a wrong type", JSON.stringify({ ...RECORDED_DATASOURCE, type: "other" }), { type: PLUGIN_ID }, /type "other", expected "demoplugin"/],
      ["no datasourceConfig", JSON.stringify({ name: "n", type: PLUGIN_ID }), { type: PLUGIN_ID }, /`datasourceConfig` object/],
      ["an array", "[]", { compType: PLUGIN_ID }, /not a JSON object/],
      ["invalid JSON", "{", { compType: PLUGIN_ID }, /JSON/],
    ];
    for (const [description, text, expectation, message] of rejected) {
      let error: unknown;
      try {
        parsePluginRecording(label, text, expectation);
      } catch (thrown) {
        error = thrown;
      }
      expect(error, description).toBeInstanceOf(RecordedFixtureError);
      expect((error as Error).message, `${description}: names the file`).toContain(label);
      expect((error as Error).message, `${description}: names the reason`).toMatch(message);
    }
  });

  test("recordedPluginQuery and recordedPluginDatasource throw RecordedFixtureError for a missing recording and for an id that is no folder name", () => {
    for (const load of [recordedPluginQuery, recordedPluginDatasource]) {
      expect(() => load("noSuchPlugin"), `${load.name}: no recording`).toThrow(RecordedFixtureError);
      expect(() => load("../n8n/n8n"), `${load.name}: path traversal`).toThrow(/letters and digits only/);
      expect(() => load(""), `${load.name}: empty id`).toThrow(RecordedFixtureError);
    }
  });

  test("nodePluginQuery keeps the recording, merges the action by key and runs manually", () => {
    const query = nodePluginQuery({ ...BUILD_PARAMS, recorded: RECORDED_QUERY, action: { "query_@_sql": "select 2", extra: true } }) as {
      compType: string;
      comp: { actionName: string; action: Record<string, unknown>; headers: unknown[] };
      datasourceId: string;
      id: string;
      name: string;
      triggerType: string;
    };
    expect(query).toMatchObject({ compType: PLUGIN_ID, datasourceId: "ds1", id: "q1", name: "query1", triggerType: "manual" });
    expect(query.comp.actionName, "the recorded action name").toBe("run_it");
    expect(query.comp.headers, "the other comp keys").toEqual([]);
    expect(query.comp.action["query_@_sql"], "the merged key").toBe("select 2");
    expect(query.comp.action.extra, "a key the recording lacks").toBe(true);
    expect(query.comp.action["query_@_limit"], "a key the call leaves alone").toBe(10);
    expect(nodePluginQuery({ ...BUILD_PARAMS, recorded: RECORDED_QUERY, trigger: "automatic" })).toMatchObject({ triggerType: "automatic" });
  });

  test("nodePluginQuery changes neither the recording it was given nor the result of the next call", () => {
    const before = structuredClone(RECORDED_QUERY);
    const first = nodePluginQuery({ ...BUILD_PARAMS, recorded: RECORDED_QUERY, action: { "query_@_sql": "select 3", nested: { deep: ["b"] } } }) as { comp: { action: Record<string, unknown> } };
    (first.comp.action.nested as { deep: string[] }).deep.push("mutated");
    expect(RECORDED_QUERY, "the recording").toEqual(before);
    const second = nodePluginQuery({ ...BUILD_PARAMS, recorded: RECORDED_QUERY }) as { comp: { action: Record<string, unknown> } };
    expect(second.comp.action["query_@_sql"], "no value of the first call").toBe("select 1");
    expect(second.comp.action.nested, "no nested value of the first call").toEqual({ deep: ["a"] });
  });

  test("nodePluginDatasourceBody sets the workspace, merges the config and keeps the other recorded keys", () => {
    const recorded = { ...RECORDED_DATASOURCE, extraKey: "kept" } as RecordedPluginDatasource;
    const before = structuredClone(recorded);
    const body = nodePluginDatasourceBody(recorded, { orgId: "org-1", config: { url: "http://e2e-echo:1/t", token: "secret" } }) as Record<string, unknown>;
    expect(body.organizationId, "the workspace").toBe("org-1");
    expect(body.name, "the recorded name").toBe(PLUGIN_ID);
    expect(body.type, "the recorded type").toBe(PLUGIN_ID);
    expect(body.extraKey, "another recorded key").toBe("kept");
    expect(body.datasourceConfig, "the config over the recorded settings").toEqual({ url: "http://e2e-echo:1/t", token: "secret", mode: "recorded" });
    expect(recorded, "the recording").toEqual(before);
    expect(nodePluginDatasourceBody(recorded, { orgId: "org-1", name: "renamed", config: {} })).toMatchObject({ name: "renamed" });
  });

  test("the duckdb recordings are the form's body and the editor's saved query, with no value of the recording session", () => {
    const datasource = recordedPluginDatasource("duckdb");
    const query = recordedPluginQuery("duckdb");
    expect(datasource.type, "the data source type").toBe("duckdb");
    expect(datasource.datasourceConfig, "the form's defaults: an in-memory database and the options JSON").toMatchObject({ databaseFile: ":memory:" });
    expect(() => JSON.parse(String(datasource.datasourceConfig.options)), "the options are JSON text").not.toThrow();
    expect(query.compType, "the query type").toBe("duckdb");
    expect(query.comp.actionName, "the only action of the plugin").toBe("Query");
    expect(Object.keys(query.comp.action as Record<string, unknown>), "the SQL parameter").toEqual(["queryString"]);
    expect(Object.keys(query), "only what the builder keeps").toEqual(["compType", "comp"]);
    expect(Object.keys(datasource), "no workspace id").toEqual(["name", "type", "datasourceConfig"]);
    const text = ["duckdbDatasource.json", "duckdbQuery.json"].map((file) => readFileSync(join(RECORDED_PLUGINS_DIR, "duckdb", file), "utf8")).join("\n");
    expect(text, "a 24-hex id (workspace, data source, query)").not.toMatch(/\b[0-9a-f]{24}\b/);
    expect(text, "an ISO timestamp").not.toMatch(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/);
    expect(text, "an epoch of 10 digits or more (the saved query's order)").not.toMatch(/\b\d{10,}\b/);
  });

  test("the turso and slack recordings are the form's body and the editor's saved query, with no value of the recording session", () => {
    const expectations = [
      { id: "turso", config: ["url", "token"], action: ["queryString", "includeRaw"] },
      { id: "slack", config: ["webhookURL"], action: ["message", "channel"] },
    ];
    for (const { id, config, action } of expectations) {
      const datasource = recordedPluginDatasource(id);
      const query = recordedPluginQuery(id);
      expect(datasource.type, `${id}: the data source type`).toBe(id);
      expect(Object.keys(datasource.datasourceConfig), `${id}: the form fields`).toEqual(expect.arrayContaining(config));
      for (const key of config.filter((name) => name === "url" || name === "webhookURL")) {
        expect(datasource.datasourceConfig[key], `${id}: the placeholder host`).toBe(NODE_PLUGIN_FIXTURE_PLACEHOLDER_URL);
      }
      expect(query.compType, `${id}: the query type`).toBe(id);
      expect(query.comp.actionName, `${id}: the only action of the plugin`).toBe("Query");
      expect(Object.keys(query.comp.action as Record<string, unknown>), `${id}: the action's parameters`).toEqual(action);
      expect(Object.keys(query), `${id}: only what the builder keeps`).toEqual(["compType", "comp"]);
      expect(Object.keys(datasource), `${id}: no workspace id`).toEqual(["name", "type", "datasourceConfig"]);
      const text = [`${id}Datasource.json`, `${id}Query.json`].map((file) => readFileSync(join(RECORDED_PLUGINS_DIR, id, file), "utf8")).join("\n");
      expect(text, `${id}: a 24-hex id`).not.toMatch(/\b[0-9a-f]{24}\b/);
      expect(text, `${id}: an ISO timestamp`).not.toMatch(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/);
      expect(text, `${id}: an epoch of 10 digits or more`).not.toMatch(/\b\d{10,}\b/);
    }
  });

  test("the gitlab and shopify recordings are the form's body and the editor's saved query, with no value of the recording session", () => {
    // the form drops empty key/value rows, so the gitlab body has no `headers` (a filled row is `[{ key, value }]`, measured in the form)
    const expectations = [
      { id: "gitlab", config: ["endpoint", "token"] },
      { id: "shopify", config: ["endpoint"] },
    ];
    for (const { id, config } of expectations) {
      const datasource = recordedPluginDatasource(id);
      const query = recordedPluginQuery(id);
      expect(datasource.type, `${id}: the data source type`).toBe(id);
      expect(Object.keys(datasource.datasourceConfig).slice(0, config.length), `${id}: the form fields`).toEqual(config);
      expect(datasource.datasourceConfig.endpoint, `${id}: the placeholder host`).toBe(NODE_PLUGIN_FIXTURE_PLACEHOLDER_URL);
      expect(query.compType, `${id}: the query type`).toBe(id);
      expect(query.comp.actionName, `${id}: the only action of the plugin`).toBe("query");
      expect(Object.keys(query.comp.action as Record<string, unknown>), `${id}: the action's parameters`).toEqual(["query", "variables", "headers"]);
      expect(Object.keys(query), `${id}: only what the builder keeps`).toEqual(["compType", "comp"]);
      expect(Object.keys(datasource), `${id}: no workspace id`).toEqual(["name", "type", "datasourceConfig"]);
      const text = [`${id}Datasource.json`, `${id}Query.json`].map((file) => readFileSync(join(RECORDED_PLUGINS_DIR, id, file), "utf8")).join("\n");
      expect(text, `${id}: a 24-hex id`).not.toMatch(/\b[0-9a-f]{24}\b/);
      expect(text, `${id}: an ISO timestamp`).not.toMatch(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/);
      expect(text, `${id}: an epoch of 10 digits or more`).not.toMatch(/\b\d{10,}\b/);
    }
  });

  test("the openApi recordings are the form's body, with the spec it stored, and the editor's saved query, with no value of the recording session", () => {
    const datasource = recordedPluginDatasource("openApi");
    const query = recordedPluginQuery("openApi");
    const config = datasource.datasourceConfig;
    expect(datasource.type, "the data source type").toBe("openApi");
    expect(Object.keys(datasource), "no workspace id").toEqual(["name", "type", "datasourceConfig"]);
    expect(config.url, "the placeholder spec URL").toBe(`${NODE_PLUGIN_FIXTURE_PLACEHOLDER_URL}/spec.json`);
    expect(config.serverURL, "the placeholder server URL").toBe(NODE_PLUGIN_FIXTURE_PLACEHOLDER_URL);
    expect(Object.keys(config.extra as Record<string, unknown>), "the dynamic config's data is the spec").toEqual(["spec"]);
    expect(JSON.parse((config.extra as { spec: string }).spec), "the stored spec is the fixture spec").toEqual(OPEN_API_FIXTURE_SPEC);
    expect(config.dynamicParamsDef, "the key field the form built from the security scheme").toEqual([
      { type: "groupTitle", key: OPEN_API_FIXTURE_SCHEME, label: "Api Key Auth" },
      { type: "password", key: `${OPEN_API_FIXTURE_SCHEME}.value`, label: OPEN_API_FIXTURE_KEY_HEADER },
    ]);
    expect(Object.keys(config.dynamicParamsConfig as Record<string, unknown>), "the key is stored under <scheme>.value").toEqual([`${OPEN_API_FIXTURE_SCHEME}.value`]);
    expect(query.compType, "the query type").toBe("openApi");
    expect(query.comp.actionName, "the operation").toBe(OPEN_API_FIXTURE_OPERATION);
    expect(query.comp.action, "the operation's parameter, empty").toEqual({ "query_@_q": "" });
    expect(Object.keys(query), "only what the builder keeps").toEqual(["compType", "comp"]);
    const text = ["openApiDatasource.json", "openApiQuery.json"].map((file) => readFileSync(join(RECORDED_PLUGINS_DIR, "openApi", file), "utf8")).join("\n");
    expect(text, "a 24-hex id").not.toMatch(/\b[0-9a-f]{24}\b/);
    expect(text, "an echo address").not.toContain("e2e-echo");
    expect(text, "an epoch of 10 digits or more").not.toMatch(/\b\d{10,}\b/);
  });

  test("the OpenAPI wrapper recordings are the form's body and the editor's saved query, with no value of the recording session", () => {
    // the form of these plugins has no dynamic config, so the body holds the typed fields and the two defaults only
    const expectations = [
      { id: "couchdb", server: "serverURL", fields: ["BasicAuth.username", "BasicAuth.password", "JwtAuth.value"], action: "allDBs" },
      { id: "jira", server: "serverUrl", fields: ["basicAuth.username", "basicAuth.password"], action: "getCurrentUser" },
      { id: "datadog", server: "serverURL", fields: ["apiKeyAuth.value", "appKeyAuth.value"], action: "get_api_v1_validate" },
      { id: "woocommerce", server: "serverURL", fields: ["basicAuth.username", "basicAuth.password"], action: "get_products" },
      { id: "supabaseApi", server: "serverURL", fields: ["bearerAuth.value"], action: "v1_list_all_projects" },
    ];
    for (const { id, server, fields, action } of expectations) {
      const datasource = recordedPluginDatasource(id);
      const query = recordedPluginQuery(id);
      const config = datasource.datasourceConfig;
      expect(datasource.type, `${id}: the data source type`).toBe(id);
      expect(Object.keys(datasource), `${id}: no workspace id`).toEqual(["name", "type", "datasourceConfig"]);
      expect(Object.keys(config), `${id}: the form fields`).toEqual([server, ...fields, "authConfigType", "sslCertVerificationType"]);
      expect(config[server], `${id}: the placeholder server URL`).toBe(NODE_PLUGIN_FIXTURE_PLACEHOLDER_URL);
      for (const field of fields) expect(config[field], `${id}: ${field} is a placeholder`).toBe("placeholder");
      expect(query.compType, `${id}: the query type`).toBe(id);
      expect(query.comp.actionName, `${id}: the recorded operation`).toBe(action);
      expect(Object.keys(query), `${id}: only what the builder keeps`).toEqual(["compType", "comp"]);
      const text = [`${id}Datasource.json`, `${id}Query.json`].map((file) => readFileSync(join(RECORDED_PLUGINS_DIR, id, file), "utf8")).join("\n");
      expect(text, `${id}: a 24-hex id`).not.toMatch(/\b[0-9a-f]{24}\b/);
      expect(text, `${id}: an echo address`).not.toContain("e2e-echo");
      expect(text, `${id}: an epoch of 10 digits or more`).not.toMatch(/\b\d{10,}\b/);
    }
    expect(recordedPluginQuery("woocommerce").comp.action, "woocommerce: the editor's defaults of the enumerated parameters").toMatchObject({
      "query_@_context": "view",
      "query_@_order": "asc",
      "query_@_orderby": "date",
      "query_@_status": "any",
      "query_@_type": "simple",
      "query_@_stock_status": "instock",
    });
  });

  test("the Lowcoder API, OpenAI, APITemplate, Carbone and UiPath recordings are the form's body and a query (the editor's saved query for the first four, a hand-built one for UiPath), with no value of the recording session", () => {
    // the form of these plugins has no dynamic config, so the body holds the typed fields and the two defaults only (the spec version
    // of Lowcoder and OpenAI is a select that was left at its default, so it is not in the body)
    const expectations = [
      { id: "lowcoder", fields: ["bearerAuth.value"], action: "getUserInfo" },
      { id: "OpenAI", fields: ["apiKey"], action: "listModels" },
      { id: "apiTemplate", fields: ["ApiKeyAuth.value"], action: "list_templates" },
      { id: "carboneIo", fields: ["bearerAuth.value"], action: "get_status" },
      { id: "uiPath", fields: ["Authorization.value"], action: "Folders_Get" },
    ];
    for (const { id, fields, action } of expectations) {
      const datasource = recordedPluginDatasource(id);
      const query = recordedPluginQuery(id);
      const config = datasource.datasourceConfig;
      expect(datasource.type, `${id}: the data source type`).toBe(id);
      expect(Object.keys(datasource), `${id}: no workspace id`).toEqual(["name", "type", "datasourceConfig"]);
      expect(Object.keys(config), `${id}: the form fields`).toEqual(["serverURL", ...fields, "authConfigType", "sslCertVerificationType"]);
      expect(config.serverURL, `${id}: the placeholder server URL`).toBe(NODE_PLUGIN_FIXTURE_PLACEHOLDER_URL);
      for (const field of fields) expect(config[field], `${id}: ${field} is a placeholder`).toBe("placeholder");
      expect(query.compType, `${id}: the query type`).toBe(id);
      expect(query.comp.actionName, `${id}: the recorded operation`).toBe(action);
      expect(Object.keys(query), `${id}: only what the builder keeps`).toEqual(["compType", "comp"]);
      expect(query.comp.headers, `${id}: the editor's empty header row`).toEqual([{ key: "", value: "" }]);
      const text = [`${id}Datasource.json`, `${id}Query.json`].map((file) => readFileSync(join(RECORDED_PLUGINS_DIR, id, file), "utf8")).join("\n");
      expect(text, `${id}: a 24-hex id`).not.toMatch(/\b[0-9a-f]{24}\b/);
      expect(text, `${id}: an echo address`).not.toContain("e2e-echo");
      expect(text, `${id}: an epoch of 10 digits or more`).not.toMatch(/\b\d{10,}\b/);
    }
    expect(recordedPluginQuery("apiTemplate").comp.action, "apiTemplate: the editor's empty defaults of the operation's parameters").toEqual({
      "query_@_limit": "",
      "query_@_offset": "",
      "query_@_format": "",
      "query_@_template_id": "",
      "query_@_group_name": "",
      "query_@_with_layer_info": "",
    });
    // the other recordings have no action parameters; UiPath's has none either, but the editor could not save it: its query configuration
    // fails (the form lists no operation), so the query is the shape the editor saved for the other four plugins, built by hand
    for (const id of ["lowcoder", "OpenAI", "carboneIo", "uiPath"]) {
      expect(recordedPluginQuery(id).comp.action, `${id}: no action parameters`).toEqual({});
    }
  });

  test("the dynamodb and s3 recordings are the form's body and the editor's saved queries (one per action), with no value of the recording session", () => {
    const expectations = [
      { id: "dynamodb", variants: { "": "Query", ListTables: "ListTables", GetItem: "GetItem", PutItem: "PutItem" } },
      { id: "s3", variants: { "": "listBuckets", ListObjects: "listObjects", ReadFile: "readFile", UploadData: "uploadData", DeleteFile: "deleteFile" } },
    ];
    for (const { id, variants } of expectations) {
      const datasource = recordedPluginDatasource(id);
      expect(datasource.type, `${id}: the data source type`).toBe(id);
      expect(Object.keys(datasource), `${id}: no workspace id`).toEqual(["name", "type", "datasourceConfig"]);
      expect(datasource.datasourceConfig, `${id}: the form's fields, with placeholders and the form's default region`).toEqual({
        accessKey: "placeholder",
        secretKey: "placeholder",
        endpointUrl: NODE_PLUGIN_FIXTURE_PLACEHOLDER_URL,
        region: "us-west-1",
        authConfigType: "NO_AUTH",
        sslCertVerificationType: "VERIFY_CA_CERT",
      });
      const files = [`${id}Datasource.json`];
      for (const [variant, actionName] of Object.entries(variants)) {
        const query = recordedPluginQuery(id, variant);
        expect(query.compType, `${id}${variant}: the query type`).toBe(id);
        expect(query.comp.actionName, `${id}${variant}: the recorded action`).toBe(actionName);
        expect(Object.keys(query), `${id}${variant}: only what the builder keeps`).toEqual(["compType", "comp"]);
        expect(query.comp.headers, `${id}${variant}: the editor's empty header row`).toEqual([{ key: "", value: "" }]);
        files.push(`${id}${variant}Query.json`);
      }
      const text = files.map((file) => readFileSync(join(RECORDED_PLUGINS_DIR, id, file), "utf8")).join("\n");
      expect(text, `${id}: a 24-hex id`).not.toMatch(/\b[0-9a-f]{24}\b/);
      expect(text, `${id}: an echo address`).not.toContain("e2e-echo");
      expect(text, `${id}: an epoch of 10 digits or more`).not.toMatch(/\b\d{10,}\b/);
    }
    expect(recordedPluginQuery("dynamodb", "GetItem").comp.action, "dynamodb GetItem: the table and the parameters JSON text, as the editor saved them").toEqual({
      tableName: "",
      params: JSON.stringify({ Key: { id: 1 } }, null, 4),
    });
    expect(recordedPluginQuery("s3", "ListObjects").comp.action, "s3 listObjects: the editor's defaults (the limit is saved as text)").toEqual({
      bucket: "",
      prefix: "",
      delimiter: "",
      limit: "10",
      returnSignedUrl: false,
    });
  });

  test("the supabase recordings are the form's body and the editor's saved queries (one per action), with no value of the recording session", () => {
    const datasource = recordedPluginDatasource("supabase");
    expect(datasource.type, "the data source type").toBe("supabase");
    expect(Object.keys(datasource), "no workspace id").toEqual(["name", "type", "datasourceConfig"]);
    expect(datasource.datasourceConfig, "the form's fields, with placeholders").toEqual({
      projectUrl: NODE_PLUGIN_FIXTURE_PLACEHOLDER_URL,
      apiKey: "placeholder",
      authConfigType: "NO_AUTH",
      sslCertVerificationType: "VERIFY_CA_CERT",
    });
    const variants = { "": "listBuckets", ListObjects: "listObjects", ReadFile: "readFile", UploadData: "uploadData", DeleteFile: "deleteFile", CreateSignedUrl: "createSignedUrl" };
    const files = ["supabaseDatasource.json"];
    for (const [variant, actionName] of Object.entries(variants)) {
      const query = recordedPluginQuery("supabase", variant);
      expect(query.compType, `supabase${variant}: the query type`).toBe("supabase");
      expect(query.comp.actionName, `supabase${variant}: the recorded action`).toBe(actionName);
      expect(Object.keys(query), `supabase${variant}: only what the builder keeps`).toEqual(["compType", "comp"]);
      expect(query.comp.headers, `supabase${variant}: the editor's empty header row`).toEqual([{ key: "", value: "" }]);
      files.push(`supabase${variant}Query.json`);
    }
    const text = files.map((file) => readFileSync(join(RECORDED_PLUGINS_DIR, "supabase", file), "utf8")).join("\n");
    expect(text, "a 24-hex id").not.toMatch(/\b[0-9a-f]{24}\b/);
    expect(text, "an echo address").not.toContain("e2e-echo");
    expect(text, "an epoch of 10 digits or more").not.toMatch(/\b\d{10,}\b/);
    expect(recordedPluginQuery("supabase", "").comp.action, "listBuckets has no parameters").toEqual({});
    expect(recordedPluginQuery("supabase", "ListObjects").comp.action, "listObjects: the editor's defaults (the limit is saved as text, the sort order as JSON text)").toEqual({
      bucket: "",
      path: "",
      search: "",
      limit: "10",
      offset: "",
      sortBy: JSON.stringify({ column: "name", order: "asc" }, null, 4),
      returnSignedUrl: false,
    });
    expect(recordedPluginQuery("supabase", "ReadFile").comp.action, "readFile: base64 is the editor's default encoding").toEqual({ bucket: "", fileName: "", encoding: "base64", transform: "" });
    expect(recordedPluginQuery("supabase", "UploadData").comp.action, "uploadData").toEqual({ bucket: "", fileName: "", encoding: "base64", data: "", contentType: "", returnSignedUrl: false });
    expect(recordedPluginQuery("supabase", "DeleteFile").comp.action, "deleteFile").toEqual({ bucket: "", fileName: "" });
    expect(recordedPluginQuery("supabase", "CreateSignedUrl").comp.action, "createSignedUrl").toEqual({ bucket: "", fileName: "" });
  });

  test("recordedPluginQuery with a variant reads <id><variant>Query.json, refuses a variant that is not a file name part and names the missing file", () => {
    expect(recordedPluginQuery("s3", "DeleteFile").comp.actionName).toBe("deleteFile");
    expect(recordedPluginQuery("s3", ""), "an empty variant is the plain recording").toEqual(recordedPluginQuery("s3"));
    expect(() => recordedPluginQuery("s3", "../turso/turso")).toThrow(RecordedFixtureError);
    expect(() => recordedPluginQuery("s3", "NoSuchAction")).toThrow("s3NoSuchActionQuery");
  });

  test("parseBasicAuthorization decodes user and password, and reads anything else as not Basic credentials", () => {
    const header = (text: string): string => `Basic ${Buffer.from(text, "utf8").toString("base64")}`;
    expect(parseBasicAuthorization(header("user:secret"))).toEqual({ user: "user", password: "secret" });
    expect(parseBasicAuthorization(header("user:pa:ss")), "the password may hold colons").toEqual({ user: "user", password: "pa:ss" });
    expect(parseBasicAuthorization(header(":")), "empty credentials are credentials").toEqual({ user: "", password: "" });
    expect(parseBasicAuthorization(header("ünï:pässword")), "UTF-8").toEqual({ user: "ünï", password: "pässword" });
    expect(parseBasicAuthorization(undefined), "no header").toBeUndefined();
    expect(parseBasicAuthorization([header("a:b")]), "a repeated header").toBeUndefined();
    expect(parseBasicAuthorization("Bearer abc"), "another scheme").toBeUndefined();
    expect(parseBasicAuthorization("Basic"), "no credentials").toBeUndefined();
    expect(parseBasicAuthorization(header("nocolon")), "no colon").toBeUndefined();
    expect(parseBasicAuthorization("Basic ***"), "not base64").toBeUndefined();
  });

  test("parseSigV4Authorization reads key, scope, signed headers and signature, and reads anything else as not a SigV4 header", () => {
    const signature = "a".repeat(64);
    const header = `AWS4-HMAC-SHA256 Credential=E2EKEY1/20261124/us-west-1/s3/aws4_request, SignedHeaders=host;x-amz-date, Signature=${signature}`;
    expect(parseSigV4Authorization(header)).toEqual({ accessKey: "E2EKEY1", date: "20261124", region: "us-west-1", service: "s3", signedHeaders: ["host", "x-amz-date"], signature });
    expect(parseSigV4Authorization(undefined), "no header").toBeUndefined();
    expect(parseSigV4Authorization([header]), "a repeated header").toBeUndefined();
    expect(parseSigV4Authorization(header.replace("AWS4-HMAC-SHA256", "AWS4-HMAC-SHA512")), "another algorithm").toBeUndefined();
    expect(parseSigV4Authorization(header.replace("aws4_request", "aws5_request")), "another terminator").toBeUndefined();
    expect(parseSigV4Authorization(header.replace("/s3/", "/")), "a scope without a service").toBeUndefined();
    expect(parseSigV4Authorization(header.replace(signature, "a".repeat(63))), "a short signature").toBeUndefined();
    expect(parseSigV4Authorization(header.replace(signature, "A".repeat(64))), "an upper-case signature").toBeUndefined();
    expect(parseSigV4Authorization(`${header} `), "trailing text").toBeUndefined();
    expect(parseSigV4Authorization("Basic dXNlcjpwdw=="), "another scheme").toBeUndefined();
  });

  test("the recorded placeholder host is under the reserved .invalid TLD", () => {
    expect(new URL(NODE_PLUGIN_FIXTURE_PLACEHOLDER_URL).hostname.endsWith(".invalid")).toBe(true);
  });

  test("nodePluginIdsOf keeps the entries with a definition, in order, and drops the null and absent ones", () => {
    const types = [
      { id: "postgres", definition: null },
      { id: "duckdb", definition: { id: "duckdb" } },
      { id: "graphql", definition: null },
      { id: "n8n", definition: { id: "n8n", dataSourceConfig: { params: [] } } },
      { id: "restApi" } as unknown as { id: string; definition: null },
    ];
    expect(nodePluginIdsOf(types)).toEqual(["duckdb", "n8n"]);
    expect(nodePluginIdsOf([]), "an empty catalogue").toEqual([]);
  });

  test("NODE_PLUGIN_IDS lists 45 distinct ids, with the ids that differ from their folder names", () => {
    expect(NODE_PLUGIN_IDS, "the registry size").toHaveLength(45);
    expect(new Set(NODE_PLUGIN_IDS).size, "distinct ids").toBe(NODE_PLUGIN_IDS.length);
    expect(NODE_PLUGIN_IDS, "ids that differ from their folder names").toEqual(expect.arrayContaining(["OpenAI", "oss", "firebird"]));
    expect(NODE_PLUGIN_IDS, "the Java-native graphql type is not a node plugin").not.toContain("graphql");
  });

  test("the data source routes are the Java mappings", () => {
    expect(orgDatasourceTypesPath("org-1")).toBe("/api/organizations/org-1/datasourceTypes");
    expect(API_PATHS.DATASOURCE_TEST).toBe("/api/datasources/test");
    expect(API_PATHS.PLUGIN_DYNAMIC_CONFIG).toBe("/api/datasources/getPluginDynamicConfig");
  });
});

/**
 * The three request helpers against a local server that records what it receives (the pattern of
 * `lifecycle-helpers-local.spec.ts` and `security-api-raw.spec.ts`): no stack is needed to check the path, the method, the body
 * and how each helper reads the answer.
 */
const SERVER_HOST = "127.0.0.1";
const CREATED_ID = "ds-created";
const DENIAL_STATUS = 403;
const DENIAL_CODE = 5308;
const REFUSAL_STATUS = 400;
const REFUSAL_CODE = 5000;
/** A data source named like this is answered with a refusal by the local server; `testDatasourceRaw` and `pluginDynamicConfigRaw` get their denial from a body that holds `denied: true`. */
const REFUSED_NAME = "refused";
const DYNAMIC_CONFIG_ANSWER = [{ key: "spec", value: 1 }];

interface Received {
  method: string;
  url: string;
  contentType: string | undefined;
  body: unknown;
}

async function readText(request: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString("utf8");
}

test.describe("node-service data source request helpers", { tag: [TAGS.NODE_SERVICE] }, () => {
  let server: Server;
  let baseURL: string;
  const received: Received[] = [];

  test.beforeAll(async () => {
    server = createServer(async (request, response) => {
      const text = await readText(request);
      const body: unknown = text === "" ? undefined : JSON.parse(text);
      received.push({ method: request.method ?? "", url: request.url ?? "", contentType: request.headers["content-type"], body });
      const json = (status: number, payload: object) => response.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(payload));
      const refused = typeof body === "object" && body !== null && (body as { name?: unknown }).name === REFUSED_NAME;
      const denied = JSON.stringify(body).includes('"denied":true');
      switch (request.url) {
        case API_PATHS.DATASOURCES:
          return refused ? json(REFUSAL_STATUS, { code: REFUSAL_CODE, message: "refused" }) : json(200, { code: API_OK, data: { id: CREATED_ID } });
        case API_PATHS.DATASOURCE_TEST:
          return denied ? json(DENIAL_STATUS, { code: DENIAL_CODE, message: "no" }) : json(200, { code: API_OK, data: true });
        case API_PATHS.PLUGIN_DYNAMIC_CONFIG:
          return denied ? json(DENIAL_STATUS, { code: DENIAL_CODE, message: "no" }) : json(200, { code: API_OK, data: DYNAMIC_CONFIG_ANSWER });
        default:
          return json(404, { code: 404, message: `unexpected path ${request.url}` });
      }
    });
    await new Promise<void>((resolve) => server.listen(0, SERVER_HOST, resolve));
    baseURL = `http://${SERVER_HOST}:${(server.address() as AddressInfo).port}`;
  });

  test.afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  test.beforeEach(() => {
    received.length = 0;
  });

  test("createNodePluginDatasource posts the merged body to the data sources route and returns the new id", async ({ playwright }) => {
    const request = await playwright.request.newContext({ baseURL });
    try {
      const id = await createNodePluginDatasource(request, {
        orgId: "org-1",
        recorded: RECORDED_DATASOURCE,
        config: { url: "http://e2e-echo:1/t" },
      });
      expect(id, "the id of the answer").toBe(CREATED_ID);
      expect(received, "one request").toHaveLength(1);
      expect(received[0], "method, path and content type").toMatchObject({ method: "POST", url: API_PATHS.DATASOURCES, contentType: "application/json" });
      expect(received[0]?.body, "the body is the one `nodePluginDatasourceBody` builds").toEqual(
        nodePluginDatasourceBody(RECORDED_DATASOURCE, { orgId: "org-1", config: { url: "http://e2e-echo:1/t" } }),
      );
      expect(received[0]?.body, "the workspace and the merged config").toMatchObject({
        organizationId: "org-1",
        type: PLUGIN_ID,
        datasourceConfig: { url: "http://e2e-echo:1/t", token: "placeholder", mode: "recorded" },
      });
    } finally {
      await request.dispose();
    }
  });

  test("createNodePluginDatasource throws LowcoderApiError naming the plugin when the server refuses", async ({ playwright }) => {
    const request = await playwright.request.newContext({ baseURL });
    try {
      const error = await createNodePluginDatasource(request, { orgId: "org-1", name: REFUSED_NAME, recorded: RECORDED_DATASOURCE, config: {} }).then(
        () => undefined,
        (thrown: unknown) => thrown,
      );
      expect(error, "the refusal").toBeInstanceOf(LowcoderApiError);
      expect((error as Error).message, "names the action").toContain(`create ${PLUGIN_ID} datasource`);
      expect((error as Error).message, "carries the status and the body").toContain(`HTTP ${REFUSAL_STATUS}`);
      expect((error as Error).message, "carries the code").toContain(String(REFUSAL_CODE));
    } finally {
      await request.dispose();
    }
  });

  test("testDatasourceRaw posts the body to the test route and returns the raw answer, a denial without a throw", async ({ playwright }) => {
    const request = await playwright.request.newContext({ baseURL });
    try {
      const body = { name: PLUGIN_ID, type: PLUGIN_ID, organizationId: "org-1", datasourceConfig: { url: "x" } };
      const accepted = await testDatasourceRaw(request, body);
      expect(received[0], "method, path and content type").toMatchObject({ method: "POST", url: API_PATHS.DATASOURCE_TEST, contentType: "application/json" });
      expect(received[0]?.body, "the body as given").toEqual(body);
      expect(accepted, "the accepted answer").toMatchObject({ status: 200, code: API_OK, json: { data: true } });

      const denied = await testDatasourceRaw(request, { ...body, denied: true });
      expect(denied, "the denial is returned, not thrown").toMatchObject({ status: DENIAL_STATUS, code: DENIAL_CODE });
      expect(received, "two requests, both to the test route").toHaveLength(2);
    } finally {
      await request.dispose();
    }
  });

  test("pluginDynamicConfigRaw posts the list of requests to the dynamic config route and returns the raw answer", async ({ playwright }) => {
    const request = await playwright.request.newContext({ baseURL });
    try {
      const dtos = [{ dataSourceId: "ds-1", pluginName: PLUGIN_ID, path: "extra", data: { url: "x" } }];
      const answer = await pluginDynamicConfigRaw(request, dtos);
      expect(received[0], "method, path and content type").toMatchObject({ method: "POST", url: API_PATHS.PLUGIN_DYNAMIC_CONFIG, contentType: "application/json" });
      expect(received[0]?.body, "the list is sent as the body, not wrapped").toEqual(dtos);
      expect(answer, "the answer").toMatchObject({ status: 200, code: API_OK, json: { data: DYNAMIC_CONFIG_ANSWER } });

      const denied = await pluginDynamicConfigRaw(request, [{ denied: true }]);
      expect(denied, "the denial is returned, not thrown").toMatchObject({ status: DENIAL_STATUS, code: DENIAL_CODE });
    } finally {
      await request.dispose();
    }
  });
});

/** The alias the run script gives the Firebird sidecar, the host of the recorded form body. */
const FIREBIRD_ALIAS = "e2e-firebird";
/** The alias the run script gives the libSQL sidecar. */
const LIBSQL_ALIAS = "e2e-libsql";
/** The alias the run script gives the CouchDB sidecar. */
const COUCHDB_ALIAS = "e2e-couchdb";
/** The alias the run script gives the DynamoDB Local sidecar. */
const DYNAMODB_ALIAS = "e2e-dynamodb";
/** The IP address of the S3 sidecar in the unit tests below (the sidecar has no alias: its address is the endpoint). */
const S3_TEST_IP = "172.18.0.9";

/** The text of `scripts/run-in-docker.sh` and of `fixtures/firebird/init.sql`. */
const RUN_SCRIPT = readFileSync(join(__dirname, "..", "..", "scripts", "run-in-docker.sh"), "utf8");
const FIREBIRD_INIT_SQL = readFileSync(join(__dirname, "..", "..", "fixtures", "firebird", "init.sql"), "utf8");

/** The value of `readonly NAME="value"` in the run script. */
function scriptConstant(name: string): string | undefined {
  return new RegExp(`^readonly ${name}="([^"]*)"$`, "m").exec(RUN_SCRIPT)?.[1];
}

/** One `docker run` or `docker create` command of a shell script: the function it is in (TOP_LEVEL outside any), its text with continuation lines joined, and how it runs. */
interface ContainerInvocation {
  fn: string;
  command: string;
  verb: "run" | "create";
  detached: boolean;
}
/** The `fn` of an invocation that is not inside any function. */
const TOP_LEVEL = "<top level>";

/**
 * Every `docker run` and `docker create` command of a shell script, wherever it is written: backslash-continued lines are joined first, comment lines are
 * dropped, and the detach flag counts in any position (`-d`, `--detach`, or inside a cluster such as `-itd`). A function that holds one is a "starter".
 * Limit: it reads the script's text, so a command built from a variable (`$DOCKER run`) or a `docker` call through `eval` is not seen.
 */
function containerInvocations(script: string): ContainerInvocation[] {
  const joined = script.replace(/\\\n[ \t]*/g, " ");
  const found: ContainerInvocation[] = [];
  let fn = TOP_LEVEL;
  for (const line of joined.split("\n")) {
    const opened = /^(\w+)\(\) \{$/.exec(line);
    if (opened) fn = opened[1] as string;
    else if (line === "}") fn = TOP_LEVEL;
    if (line.trim().startsWith("#")) continue;
    for (const match of line.matchAll(/\bdocker (run|create)\b(.*)$/g)) {
      const detached = /(^| )--detach( |$)/.test(match[2] as string) || /(^| )-[A-Za-z]*d[A-Za-z]*( |$)/.test(match[2] as string);
      found.push({ fn, command: match[0], verb: match[1] as "run" | "create", detached });
    }
  }
  return found;
}

/** The lines of `RUN_SCRIPT` that call `fn` as a command (not its definition, not a comment). */
function callLinesOf(fn: string): string[] {
  return RUN_SCRIPT.split("\n").filter((line) => line.trim() === fn);
}

test.describe("node-service sidecar helpers", { tag: [TAGS.NODE_SERVICE] }, () => {
  test("firebirdConnection reads the host from the environment and takes the rest from FIREBIRD", () => {
    expect(firebirdConnection({ [FIREBIRD.HOST_ENV]: FIREBIRD_ALIAS })).toEqual({
      host: FIREBIRD_ALIAS,
      port: FIREBIRD.PORT,
      database: FIREBIRD.DATABASE,
      username: FIREBIRD.USERNAME,
      password: FIREBIRD.PASSWORD,
    });
  });

  test("firebirdConnection throws a named error that names the variable and the flag when the host is unset or empty", () => {
    for (const env of [{}, { [FIREBIRD.HOST_ENV]: "" }]) {
      expect(() => firebirdConnection(env), `env ${JSON.stringify(env)}`).toThrow(FirebirdSidecarMissingError);
      expect(() => firebirdConnection(env)).toThrow(FIREBIRD.HOST_ENV);
      expect(() => firebirdConnection(env)).toThrow(`${RUN_FLAGS.INCLUDE_NODE_SERVICE_SIDECARS}=1`);
    }
  });

  test("the firebird recordings are the form's body and the editor's saved query, with no value of the recording session", () => {
    const datasource = recordedPluginDatasource("firebird");
    expect(datasource.type, "the data source type").toBe("firebird");
    expect(Object.keys(datasource), "no workspace id").toEqual(["name", "type", "datasourceConfig"]);
    expect(datasource.datasourceConfig, "the form's fields with the sidecar's own values (the host cannot be a placeholder)").toEqual({
      host: FIREBIRD_ALIAS,
      database: FIREBIRD.DATABASE,
      port: FIREBIRD.PORT,
      username: FIREBIRD.USERNAME,
      password: FIREBIRD.PASSWORD,
      lowercaseKeys: true,
      blobAsText: true,
      authConfigType: "NO_AUTH",
      sslCertVerificationType: "VERIFY_CA_CERT",
    });
    const query = recordedPluginQuery("firebird");
    expect(query.compType, "the query type").toBe("firebird");
    expect(query.comp.actionName, "the plugin's one action").toBe("Query");
    expect(Object.keys(query), "only what the builder keeps").toEqual(["compType", "comp"]);
    expect(Object.keys(query.comp.action), "the form's two fields").toEqual(["sql", "params"]);
    expect(query.comp.headers, "the editor's empty header row").toEqual([{ key: "", value: "" }]);
    const text = ["firebirdDatasource.json", "firebirdQuery.json"].map((file) => readFileSync(join(RECORDED_PLUGINS_DIR, "firebird", file), "utf8")).join("\n");
    expect(text, "a 24-hex id").not.toMatch(/\b[0-9a-f]{24}\b/);
    expect(text, "an epoch of 10 digits or more").not.toMatch(/\b\d{10,}\b/);
  });

  test("fixtures/firebird/init.sql inserts exactly the rows of FIREBIRD_ITEMS", () => {
    const rows = [...FIREBIRD_INIT_SQL.matchAll(/INSERT INTO FB_ITEMS \(ID, NAME, PRICE, NOTE\) VALUES \((\d+), '([^']*)', ([\d.]+), (NULL|'[^']*')\);/g)].map((match) => ({
      id: Number(match[1]),
      name: match[2],
      price: Number(match[3]),
      note: match[4] === "NULL" ? null : (match[4] as string).slice(1, -1),
    }));
    expect(rows).toEqual(FIREBIRD_ITEMS);
    expect(FIREBIRD_INIT_SQL, "the owner-scoped write table the tests insert into").toContain("CREATE TABLE FB_NOTES");
  });

  test("the run script's Firebird values equal FIREBIRD in the constants", () => {
    expect(scriptConstant("FIREBIRD_USER"), "user").toBe(FIREBIRD.USERNAME);
    expect(scriptConstant("FIREBIRD_PASSWORD"), "password").toBe(FIREBIRD.PASSWORD);
    expect(scriptConstant("FIREBIRD_ALIAS"), "alias").toBe(FIREBIRD_ALIAS);
    expect(Number(RUN_SCRIPT.match(/^readonly FIREBIRD_PORT=(\d+)$/m)?.[1]), "port").toBe(FIREBIRD.PORT);
    expect(scriptConstant("FIREBIRD_DATABASE_PATH"), "database path is the image's data directory plus the file").toBe("$FIREBIRD_DATA_DIR/$FIREBIRD_DATABASE_FILE");
    expect(scriptConstant("FIREBIRD_DATA_DIR"), "the data directory the database path is built from").toBe("/var/lib/firebird/data");
    expect(`/var/lib/firebird/data/${scriptConstant("FIREBIRD_DATABASE_FILE")}`, "database file").toBe(FIREBIRD.DATABASE);
    expect(scriptConstant("DEFAULT_FIREBIRD_IMAGE"), "the image is pinned by tag and digest").toMatch(/^firebirdsql\/firebird:\d+\.\d+\.\d+@sha256:[0-9a-f]{64}$/);
  });

  test("the run script starts, waits for and passes the Firebird sidecar only under the flag", () => {
    const lines = RUN_SCRIPT.split("\n");
    const guardOpen = (line: string): boolean => line.trim() === "if node_service_sidecars_enabled; then";
    for (const fn of ["start_firebird", "wait_for_firebird"]) {
      const calls = lines.map((line, index) => ({ line, index })).filter(({ line }) => line.trim() === fn);
      expect(calls, `${fn} is called exactly once`).toHaveLength(1);
      const call = calls[0] as { index: number };
      expect(guardOpen(lines[call.index - 1] as string), `${fn} is the first line of an if node_service_sidecars_enabled block`).toBe(true);
      expect(lines[call.index + 1]?.trim(), `${fn} is the only line of that block`).toBe("fi");
    }
    expect(callLinesOf("node_service_sidecars_enabled"), "the guard is a function, never a bare call").toEqual([]);
    expect(RUN_SCRIPT, "the guard reads the flag, set and not empty").toContain(`[ -n "\${${RUN_FLAGS.INCLUDE_NODE_SERVICE_SIDECARS}:-}" ]`);
    expect(RUN_SCRIPT, "the flag goes to the runner").toContain(`-e ${RUN_FLAGS.INCLUDE_NODE_SERVICE_SIDECARS}="\${${RUN_FLAGS.INCLUDE_NODE_SERVICE_SIDECARS}:-}"`);
    // the host variable and the --add-host entries are set only inside start_firebird, so a run without the flag passes neither
    const startBody = /start_firebird\(\) \{[\s\S]*?\n\}/.exec(RUN_SCRIPT)?.[0] ?? "";
    expect(startBody, "start_firebird sets the runner's host variable").toContain(`SIDECAR_RUNNER_ENV=(-e "${FIREBIRD.HOST_ENV}=`);
    expect(startBody, "start_firebird sets the --add-host entry").toContain("SIDECAR_ADD_HOST=(--add-host");
    const codeLines = lines.filter((line) => !line.trim().startsWith("#")).join("\n");
    expect(codeLines.match(new RegExp(FIREBIRD.HOST_ENV, "g")), "the host variable is named once in the script's code, in start_firebird").toHaveLength(1);
    expect(RUN_SCRIPT, "the cleanup trap removes the container").toMatch(/docker rm -f [^\n]*"\$FIREBIRD_CONTAINER"/);
    expect(RUN_SCRIPT, "another stack profile with the flag is refused").toContain("E2E_INCLUDE_NODE_SERVICE_SIDECARS needs E2E_STACK_PROFILE=$DEFAULT_PROFILE");
  });

  test("libsqlConnection reads the host from the environment and builds a plain-HTTP URL with the read-write token", () => {
    expect(libsqlConnection({ [LIBSQL.HOST_ENV]: LIBSQL_ALIAS })).toEqual({ url: `http://${LIBSQL_ALIAS}:${LIBSQL.PORT}`, token: LIBSQL.READ_WRITE_TOKEN });
  });

  test("libsqlConnection throws a named error that names the variable and the flag when the host is unset or empty", () => {
    for (const env of [{}, { [LIBSQL.HOST_ENV]: "" }]) {
      expect(() => libsqlConnection(env), `env ${JSON.stringify(env)}`).toThrow(LibsqlSidecarMissingError);
      expect(() => libsqlConnection(env)).toThrow(LIBSQL.HOST_ENV);
      expect(() => libsqlConnection(env)).toThrow(`${RUN_FLAGS.INCLUDE_NODE_SERVICE_SIDECARS}=1`);
    }
  });

  test("the run script's libSQL values equal LIBSQL in the constants", () => {
    expect(scriptConstant("LIBSQL_ALIAS"), "alias").toBe(LIBSQL_ALIAS);
    expect(Number(RUN_SCRIPT.match(/^readonly LIBSQL_PORT=(\d+)$/m)?.[1]), "port").toBe(LIBSQL.PORT);
    expect(scriptConstant("LIBSQL_JWT_PUBLIC_KEY"), "the public key sqld is given").toBe(LIBSQL.JWT_PUBLIC_KEY);
    expect(scriptConstant("LIBSQL_TOKEN"), "the token of the readiness call is the read-write one").toBe(LIBSQL.READ_WRITE_TOKEN);
    expect(scriptConstant("DEFAULT_LIBSQL_IMAGE"), "the image is pinned by tag and digest").toMatch(/^ghcr\.io\/tursodatabase\/libsql-server:v\d+\.\d+\.\d+@sha256:[0-9a-f]{64}$/);
    expect(scriptConstant("LIBSQL_DATA_DIR"), "the data directory the image declares a volume").toBe("/var/lib/sqld");
    expect(RUN_SCRIPT, "the data directory is a tmpfs, so no anonymous volume outlives the run").toContain('--tmpfs "$LIBSQL_DATA_DIR"');
  });

  test("the three tokens are JWTs of the claims they are named for, and only the two sidecar tokens verify under the sidecar's key", () => {
    const key = createPublicKey({ key: { kty: "OKP", crv: "Ed25519", x: LIBSQL.JWT_PUBLIC_KEY }, format: "jwk" });
    const check = (token: string): { signed: boolean; claims: unknown } => {
      const [header, payload, signature] = token.split(".") as [string, string, string];
      return {
        signed: verify(null, Buffer.from(`${header}.${payload}`), key, Buffer.from(signature, "base64url")),
        claims: JSON.parse(Buffer.from(payload, "base64url").toString("utf8")),
      };
    };
    expect(check(LIBSQL.READ_WRITE_TOKEN), "read-write token").toEqual({ signed: true, claims: { a: "rw" } });
    expect(check(LIBSQL.READ_ONLY_TOKEN), "read-only token").toEqual({ signed: true, claims: { a: "ro" } });
    expect(check(LIBSQL.FOREIGN_TOKEN), "a token of another key: well-formed, same claims, not signed by the sidecar's key").toEqual({ signed: false, claims: { a: "rw" } });
  });

  test("the run script starts, waits for and passes the libSQL sidecar only under the flag, next to the Firebird one", () => {
    const lines = RUN_SCRIPT.split("\n");
    for (const fn of ["start_libsql", "wait_for_libsql"]) {
      const calls = lines.map((line, index) => ({ line, index })).filter(({ line }) => line.trim() === fn);
      expect(calls, `${fn} is called exactly once`).toHaveLength(1);
      const call = calls[0] as { index: number };
      expect(lines[call.index - 1]?.trim(), `${fn} is the first line of an if node_service_sidecars_enabled block`).toBe("if node_service_sidecars_enabled; then");
      expect(lines[call.index + 1]?.trim(), `${fn} is the only line of that block`).toBe("fi");
    }
    const startBody = /start_libsql\(\) \{[\s\S]*?\n\}/.exec(RUN_SCRIPT)?.[0] ?? "";
    // `+=`, so that the Firebird entries set before stay: both sidecars are passed to the app container and the runner
    expect(startBody, "start_libsql appends the runner's host variable").toContain(`SIDECAR_RUNNER_ENV+=(-e "${LIBSQL.HOST_ENV}=`);
    expect(startBody, "start_libsql appends the --add-host entry").toContain("SIDECAR_ADD_HOST+=(--add-host");
    const codeLines = lines.filter((line) => !line.trim().startsWith("#")).join("\n");
    expect(codeLines.match(new RegExp(LIBSQL.HOST_ENV, "g")), "the host variable is named once in the script's code, in start_libsql").toHaveLength(1);
    expect(RUN_SCRIPT, "the cleanup trap removes the container").toMatch(/docker rm -f [^\n]*"\$LIBSQL_CONTAINER"/);
    expect(RUN_SCRIPT, "the app container and the runner both get the add-host entries").toMatch(/--add-host "\$\{ECHO_ALIAS\}:\$\{ECHO_IP\}" "\$\{SIDECAR_ADD_HOST\[@\]\}"[\s\S]*--add-host "\$\{ECHO_ALIAS\}:\$\{ECHO_IP\}" "\$\{SIDECAR_ADD_HOST\[@\]\}"/);
  });

  test("libsqlDirect posts one execute and one close with the bearer token, sends no header without a token, and parses a JSON or a text body", async () => {
    const received: { method?: string; url?: string; authorization?: string; body: unknown }[] = [];
    const server: Server = createServer((request: IncomingMessage, response) => {
      const chunks: Buffer[] = [];
      request.on("data", (chunk: Buffer) => chunks.push(chunk));
      request.on("end", () => {
        received.push({ method: request.method, url: request.url, authorization: request.headers.authorization, body: JSON.parse(Buffer.concat(chunks).toString("utf8")) });
        if (request.headers.authorization === undefined) {
          response.writeHead(401, "Unauthorized").end("plain text, not JSON");
        } else {
          response.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({ results: [] }));
        }
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    try {
      const withToken = await libsqlDirect({ url }, "SELECT 1", "tok");
      const withoutToken = await libsqlDirect({ url }, "SELECT 2");

      expect(withToken, "a JSON body is parsed").toEqual({ status: 200, statusText: "OK", body: { results: [] } });
      expect(withoutToken, "a body that is not JSON stays text").toEqual({ status: 401, statusText: "Unauthorized", body: "plain text, not JSON" });
      expect(received.map(({ method, url: path, authorization }) => ({ method, path, authorization })), "method, path and header of both calls").toEqual([
        { method: "POST", path: LIBSQL_PIPELINE_PATH, authorization: "Bearer tok" },
        { method: "POST", path: LIBSQL_PIPELINE_PATH, authorization: undefined },
      ]);
      expect(received[0]?.body, "the pipeline the plugin sends").toEqual({ requests: [{ type: "execute", stmt: { sql: "SELECT 1" } }, { type: "close" }] });
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  test("couchdbConnection reads the host from the environment and builds a plain-HTTP URL with the sidecar's admin", () => {
    expect(couchdbConnection({ [COUCHDB.HOST_ENV]: COUCHDB_ALIAS })).toEqual({
      serverURL: `http://${COUCHDB_ALIAS}:${COUCHDB.PORT}`,
      username: COUCHDB.USERNAME,
      password: COUCHDB.PASSWORD,
    });
  });

  test("couchdbConnection throws a named error that names the variable and the flag when the host is unset or empty", () => {
    for (const env of [{}, { [COUCHDB.HOST_ENV]: "" }]) {
      expect(() => couchdbConnection(env), `env ${JSON.stringify(env)}`).toThrow(CouchdbSidecarMissingError);
      expect(() => couchdbConnection(env)).toThrow(COUCHDB.HOST_ENV);
      expect(() => couchdbConnection(env)).toThrow(`${RUN_FLAGS.INCLUDE_NODE_SERVICE_SIDECARS}=1`);
    }
  });

  test("the run script's CouchDB values equal COUCHDB in the constants", () => {
    expect(scriptConstant("COUCHDB_ALIAS"), "alias").toBe(COUCHDB_ALIAS);
    expect(Number(RUN_SCRIPT.match(/^readonly COUCHDB_PORT=(\d+)$/m)?.[1]), "port").toBe(COUCHDB.PORT);
    expect(scriptConstant("COUCHDB_USER"), "admin user").toBe(COUCHDB.USERNAME);
    expect(scriptConstant("COUCHDB_PASSWORD"), "admin password").toBe(COUCHDB.PASSWORD);
    const systemDatabases = /^readonly COUCHDB_SYSTEM_DATABASES=\(([^)]*)\)$/m.exec(RUN_SCRIPT)?.[1] ?? "";
    expect(systemDatabases.split(" ").map((name) => name.replaceAll('"', "")), "the system databases the readiness step creates").toEqual([...COUCHDB.SYSTEM_DATABASES]);
    expect(scriptConstant("DEFAULT_COUCHDB_IMAGE"), "the image is pinned by tag and digest").toMatch(/^couchdb:\d+\.\d+\.\d+@sha256:[0-9a-f]{64}$/);
    expect(scriptConstant("COUCHDB_DATA_DIR"), "the data directory the image declares a volume").toBe("/opt/couchdb/data");
    expect(RUN_SCRIPT, "the data directory is a tmpfs, so no anonymous volume outlives the run").toContain('--tmpfs "$COUCHDB_DATA_DIR"');
  });

  test("the run script starts, waits for and passes the CouchDB sidecar only under the flag, next to the other two", () => {
    const lines = RUN_SCRIPT.split("\n");
    for (const fn of ["start_couchdb", "wait_for_couchdb"]) {
      const calls = lines.map((line, index) => ({ line, index })).filter(({ line }) => line.trim() === fn);
      expect(calls, `${fn} is called exactly once`).toHaveLength(1);
      const call = calls[0] as { index: number };
      expect(lines[call.index - 1]?.trim(), `${fn} is the first line of an if node_service_sidecars_enabled block`).toBe("if node_service_sidecars_enabled; then");
      expect(lines[call.index + 1]?.trim(), `${fn} is the only line of that block`).toBe("fi");
    }
    const startBody = /start_couchdb\(\) \{[\s\S]*?\n\}/.exec(RUN_SCRIPT)?.[0] ?? "";
    // `+=`, so that the entries set before stay: all three sidecars are passed to the app container and the runner
    expect(startBody, "start_couchdb appends the runner's host variable").toContain(`SIDECAR_RUNNER_ENV+=(-e "${COUCHDB.HOST_ENV}=`);
    expect(startBody, "start_couchdb appends the --add-host entry").toContain("SIDECAR_ADD_HOST+=(--add-host");
    const codeLines = lines.filter((line) => !line.trim().startsWith("#")).join("\n");
    expect(codeLines.match(new RegExp(COUCHDB.HOST_ENV, "g")), "the host variable is named once in the script's code, in start_couchdb").toHaveLength(1);
    expect(RUN_SCRIPT, "the cleanup trap removes the container").toMatch(/docker rm -f [^\n]*"\$COUCHDB_CONTAINER"/);
    expect(RUN_SCRIPT, "the readiness step is bounded by the startup timeout").toMatch(/wait_for_couchdb\(\) \{[\s\S]*?"\$waited" -ge "\$STARTUP_TIMEOUT"[\s\S]*?\n\}/);
  });

  test("every request of the sidecar readiness steps has a time limit, and the CouchDB system databases count only on 201 or 412", () => {
    const functionBody = (name: string): string => new RegExp(`${name}\\(\\) \\{[\\s\\S]*?\\n\\}`).exec(RUN_SCRIPT)?.[0] ?? "";
    const curlBody = functionBody("couchdb_curl");
    const probeBody = functionBody("couchdb_probe");
    expect(curlBody, "couchdb_curl exists and runs curl in the sidecar").toContain('docker exec "$COUCHDB_CONTAINER" curl');
    expect(curlBody, "a connect limit on every CouchDB readiness curl, never longer than the time left of the probe").toContain('--connect-timeout "$connect_limit"');
    expect(curlBody, "a total limit on every CouchDB readiness curl: the time left of the whole probe, not a fresh PROBE_REQUEST_TIMEOUT per request").toContain('--max-time "$remaining"');
    expect(curlBody, "no request gets a fresh per-request budget").not.toContain('--max-time "$PROBE_REQUEST_TIMEOUT"');
    expect(curlBody, "the time left is taken from the probe's deadline and the shell's SECONDS").toContain("local remaining=$((COUCHDB_PROBE_DEADLINE - SECONDS))");
    expect(curlBody, "a request that finds nothing left is not made").toContain('[ "$remaining" -gt 0 ] || return 1');
    expect(probeBody, "the probe sets its own deadline, one PROBE_REQUEST_TIMEOUT from its start, before its first request").toMatch(
      /COUCHDB_PROBE_DEADLINE=\$\(\(SECONDS \+ PROBE_REQUEST_TIMEOUT\)\)\n\s+couchdb_curl /,
    );
    // structurally: the probe reaches curl only through couchdb_curl, which is the one place that carries the limits
    expect(probeBody.match(/\bcurl\b/g), "the probe names curl nowhere itself").toBeNull();
    expect(probeBody.match(/\bcouchdb_curl\b/g), "the probe's requests: _up, one PUT per system database (in a loop), the listing").toHaveLength(3);
    expect(RUN_SCRIPT.match(/curl --connect-timeout/g), "no other curl of the script lacks the limits: the only curl calls are couchdb_curl's and the app's own readiness check").toHaveLength(1);
    const limits = { connect: Number(RUN_SCRIPT.match(/^readonly PROBE_CONNECT_TIMEOUT=(\d+)$/m)?.[1]), request: Number(RUN_SCRIPT.match(/^readonly PROBE_REQUEST_TIMEOUT=(\d+)$/m)?.[1]) };
    const pollInterval = Number(RUN_SCRIPT.match(/^readonly POLL_INTERVAL=(\d+)$/m)?.[1]);
    const startupTimeout = Number(RUN_SCRIPT.match(/^readonly STARTUP_TIMEOUT=(\d+)$/m)?.[1]);
    expect(limits.connect, "a positive connect limit").toBeGreaterThan(0);
    expect(limits.request, "the total limit is at least the connect limit").toBeGreaterThanOrEqual(limits.connect);
    expect(limits.request, "and small against the startup timeout, so the wait loop re-checks its deadline").toBeLessThanOrEqual(startupTimeout / 10);
    expect(pollInterval, "the poll interval is positive").toBeGreaterThan(0);
    // the status check of the PUT: exactly 201 and 412 are accepted, anything else is "not ready yet"
    expect(scriptConstant("COUCHDB_HTTP_CREATED"), "201 created").toBe("201");
    expect(scriptConstant("COUCHDB_HTTP_EXISTS"), "412 already exists").toBe("412");
    expect(probeBody, "the PUT's status is read from the answer").toContain("-w '%{http_code}' -X PUT");
    const accepted = /case "\$status" in\n([\s\S]*?)\n\s*esac/.exec(probeBody)?.[1] ?? "";
    expect(
      accepted
        .split("\n")
        .map((line) => line.trim())
        .filter((line) => line !== ""),
      "the status switch accepts exactly the two statuses and refuses everything else",
    ).toEqual(['"$COUCHDB_HTTP_CREATED" | "$COUCHDB_HTTP_EXISTS") ;;', "*) return 1 ;;"]);
    expect(probeBody, "the listing must hold every system database").toContain("/_all_dbs");
    // the libSQL and Firebird readiness calls are bounded the same way
    expect(functionBody("wait_for_libsql"), "the libSQL readiness fetch aborts after the request limit").toContain("AbortSignal.timeout($((PROBE_REQUEST_TIMEOUT * 1000)))");
    expect(functionBody("wait_for_firebird"), "the Firebird readiness isql is bounded by the container's own timeout, with SIGKILL because isql ignores SIGTERM while it connects (a Linux coreutils tool, so the host needs none)").toContain(
      'docker exec -i "$FIREBIRD_CONTAINER" timeout -s KILL "$PROBE_REQUEST_TIMEOUT" /opt/firebird/bin/isql',
    );
    const hostCommands = RUN_SCRIPT.split("\n").filter((line) => /^\s*[^#\s].*\|\s*timeout\b|^\s*timeout\b|\$\(timeout\b/.test(line));
    expect(hostCommands, "no readiness call uses a host `timeout` (macOS has none by default)").toEqual([]);
  });

  test("the CouchDB recordings are the editor's saved query per operation, with no value of the recording session", () => {
    const expectations: { variant: string; action: string; keys: string[] }[] = [
      { variant: "", action: "allDBs", keys: ["query_@_descending", "query_@_endkey", "query_@_end_key", "query_@_limit", "query_@_skip", "query_@_startkey", "query_@_start_key"] },
      { variant: "Put", action: "put", keys: ["path_@_db", "query_@_q", "query_@_n", "query_@_partitioned"] },
      { variant: "Get", action: "get", keys: ["path_@_db"] },
      { variant: "Delete", action: "delete", keys: ["path_@_db"] },
      { variant: "DocPut", action: "docPut", keys: ["path_@_db", "path_@_docid", "header_@_If-Match", "query_@_rev", "query_@_batch", "query_@_new_edits", "body_@_body"] },
      {
        variant: "DocGet",
        action: "docGet",
        keys: [
          "path_@_db",
          "path_@_docid",
          "header_@_If-None-Match",
          "query_@_attachments",
          "query_@_att_encoding_info",
          "query_@_atts_since",
          "query_@_conflicts",
          "query_@_deleted_conflicts",
          "query_@_latest",
          "query_@_local_seq",
          "query_@_meta",
          "query_@_open_revs",
          "query_@_rev",
          "query_@_revs",
          "query_@_revs_info",
        ],
      },
      { variant: "DocDelete", action: "docDelete", keys: ["path_@_db", "path_@_docid", "header_@_If-Match", "query_@_rev", "query_@_batch"] },
      {
        variant: "DocGetAll",
        action: "docGetAll",
        keys: [
          "path_@_db",
          ...["conflicts", "descending", "endkey", "end_key", "endkey_docid", "end_key_doc_id", "group", "group_level", "include_docs", "attachments", "att_encoding_info"].map((name) => `query_@_${name}`),
          ...["inclusive_end", "revs_info", "key", "keys", "limit", "reduce", "skip", "sorted", "stable", "stale", "startkey", "start_key", "startkey_docid", "start_key_doc_id", "update", "update_seq"].map(
            (name) => `query_@_${name}`,
          ),
        ],
      },
    ];
    for (const { variant, action, keys } of expectations) {
      const query = recordedPluginQuery("couchdb", variant);
      expect(query.compType, `${variant || "default"}: the query type`).toBe("couchdb");
      expect(query.comp.actionName, `${variant || "default"}: the recorded operation`).toBe(action);
      expect(Object.keys(query), `${variant || "default"}: only what the builder keeps`).toEqual(["compType", "comp"]);
      expect(Object.keys(query.comp.action), `${variant || "default"}: the form's fields, in the operation's order`).toEqual(keys);
      expect(Object.values(query.comp.action), `${variant || "default"}: every field is the editor's empty default`).toEqual(keys.map(() => ""));
      expect(query.comp.headers, `${variant || "default"}: the editor's empty header row`).toEqual([{ key: "", value: "" }]);
      const text = readFileSync(join(RECORDED_PLUGINS_DIR, "couchdb", `couchdb${variant}Query.json`), "utf8");
      expect(text, `${variant || "default"}: a 24-hex id`).not.toMatch(/\b[0-9a-f]{24}\b/);
      expect(text, `${variant || "default"}: a sidecar address`).not.toContain(COUCHDB_ALIAS);
      expect(text, `${variant || "default"}: an epoch of 10 digits or more`).not.toMatch(/\b\d{10,}\b/);
    }
  });

  test("couchdbDirect sends the method, path, JSON body, extra headers and Basic credentials, none when not given, and parses a JSON or a text body; couchdbAdmin adds the admin", async () => {
    const received: { method?: string; url?: string; authorization?: string; contentType?: string; ifMatch?: string; body: string }[] = [];
    const server: Server = createServer((request: IncomingMessage, response) => {
      const chunks: Buffer[] = [];
      request.on("data", (chunk: Buffer) => chunks.push(chunk));
      request.on("end", () => {
        received.push({
          method: request.method,
          url: request.url,
          authorization: request.headers.authorization,
          contentType: request.headers["content-type"],
          ifMatch: request.headers["if-match"] as string | undefined,
          body: Buffer.concat(chunks).toString("utf8"),
        });
        if (request.url === "/text") {
          response.writeHead(401, "Unauthorized").end("plain text, not JSON");
        } else {
          response.writeHead(201, { "Content-Type": "application/json" }).end(JSON.stringify({ ok: true }));
        }
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const serverURL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const basic = (user: string, password: string): string => `Basic ${Buffer.from(`${user}:${password}`).toString("base64")}`;
    try {
      const json = await couchdbDirect({ serverURL }, "PUT", "/db/doc?rev=1-a", { json: { a: 1 }, credentials: { username: "u", password: "p" }, headers: { "If-Match": "1-a" } });
      const text = await couchdbDirect({ serverURL }, "GET", "/text");
      const asAdmin = await couchdbAdmin({ serverURL, username: "admin", password: "secret" }, "DELETE", "/db", { headers: { "If-Match": "2-b" } });

      expect(json, "a JSON body is parsed").toEqual({ status: 201, statusText: "Created", body: { ok: true } });
      expect(text, "a body that is not JSON stays text").toEqual({ status: 401, statusText: "Unauthorized", body: "plain text, not JSON" });
      expect(asAdmin.status, "the admin call is answered").toBe(201);
      expect(received, "method, path, headers and body of the three calls").toEqual([
        { method: "PUT", url: "/db/doc?rev=1-a", authorization: basic("u", "p"), contentType: "application/json", ifMatch: "1-a", body: JSON.stringify({ a: 1 }) },
        { method: "GET", url: "/text", authorization: undefined, contentType: undefined, ifMatch: undefined, body: "" },
        { method: "DELETE", url: "/db", authorization: basic("admin", "secret"), contentType: undefined, ifMatch: "2-b", body: "" },
      ]);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  test("dynamodbConnection reads the host from the environment and builds a plain-HTTP endpoint with the suite's throw-away key", () => {
    expect(dynamodbConnection({ [DYNAMODB.HOST_ENV]: DYNAMODB_ALIAS })).toEqual({
      endpointUrl: `http://${DYNAMODB_ALIAS}:${DYNAMODB.PORT}`,
      accessKey: DYNAMODB.ACCESS_KEY,
      secretKey: DYNAMODB.SECRET_KEY,
      region: DYNAMODB.REGION,
    });
  });

  test("dynamodbConnection throws a named error that names the variable and the flag when the host is unset or empty", () => {
    for (const env of [{}, { [DYNAMODB.HOST_ENV]: "" }]) {
      expect(() => dynamodbConnection(env), `env ${JSON.stringify(env)}`).toThrow(DynamodbSidecarMissingError);
      expect(() => dynamodbConnection(env)).toThrow(DYNAMODB.HOST_ENV);
      expect(() => dynamodbConnection(env)).toThrow(`${RUN_FLAGS.INCLUDE_NODE_SERVICE_SIDECARS}=1`);
    }
  });

  test("the run script's DynamoDB Local values equal DYNAMODB in the constants, and the server runs in memory", () => {
    expect(scriptConstant("DYNAMODB_ALIAS"), "alias").toBe(DYNAMODB_ALIAS);
    expect(Number(RUN_SCRIPT.match(/^readonly DYNAMODB_PORT=(\d+)$/m)?.[1]), "port").toBe(DYNAMODB.PORT);
    expect(scriptConstant("DEFAULT_DYNAMODB_IMAGE"), "the image is pinned by tag and digest").toMatch(/^amazon\/dynamodb-local:\d+\.\d+\.\d+@sha256:[0-9a-f]{64}$/);
    const startBody = /start_dynamodb\(\) \{[\s\S]*?\n\}/.exec(RUN_SCRIPT)?.[0] ?? "";
    expect(startBody, "the server keeps its tables in memory, so no file or volume is written").toContain("-inMemory");
    expect(startBody, "one database for every access key").toContain("-sharedDb");
  });

  test("the run script starts, waits for and passes the DynamoDB Local sidecar only under the flag, next to the other sidecars", () => {
    const lines = RUN_SCRIPT.split("\n");
    for (const fn of ["start_dynamodb", "wait_for_dynamodb"]) {
      const calls = lines.map((line, index) => ({ line, index })).filter(({ line }) => line.trim() === fn);
      expect(calls, `${fn} is called exactly once`).toHaveLength(1);
      const call = calls[0] as { index: number };
      expect(lines[call.index - 1]?.trim(), `${fn} is the first line of an if node_service_sidecars_enabled block`).toBe("if node_service_sidecars_enabled; then");
      expect(lines[call.index + 1]?.trim(), `${fn} is the only line of that block`).toBe("fi");
    }
    const startBody = /start_dynamodb\(\) \{[\s\S]*?\n\}/.exec(RUN_SCRIPT)?.[0] ?? "";
    // `+=`, so that the entries set before stay: all four sidecars are passed to the app container and the runner
    expect(startBody, "start_dynamodb appends the runner's host variable").toContain(`SIDECAR_RUNNER_ENV+=(-e "${DYNAMODB.HOST_ENV}=`);
    expect(startBody, "start_dynamodb appends the --add-host entry").toContain("SIDECAR_ADD_HOST+=(--add-host");
    const codeLines = lines.filter((line) => !line.trim().startsWith("#")).join("\n");
    expect(codeLines.match(new RegExp(DYNAMODB.HOST_ENV, "g")), "the host variable is named once in the script's code, in start_dynamodb").toHaveLength(1);
    expect(RUN_SCRIPT, "the cleanup trap removes the container").toMatch(/docker rm -f [^\n]*"\$DYNAMODB_CONTAINER"/);
    expect(RUN_SCRIPT, "the readiness step shows the server's log on failure").toMatch(/wait_for_dynamodb\(\) \{[\s\S]*?docker logs --tail "\$LOG_TAIL_LINES" "\$DYNAMODB_CONTAINER"[\s\S]*?\n\}/);
  });

  test("the five sidecar readiness loops measure real elapsed time against STARTUP_TIMEOUT, so the time a probe takes counts (a loop that adds up its sleeps only fails here)", () => {
    for (const fn of ["wait_for_firebird", "wait_for_libsql", "wait_for_couchdb", "wait_for_dynamodb", "wait_for_s3"]) {
      const body = new RegExp(`${fn}\\(\\) \\{[\\s\\S]*?\\n\\}`).exec(RUN_SCRIPT)?.[0] ?? "";
      expect(body, `${fn} exists`).not.toBe("");
      expect(body, `${fn}: the start is recorded from the shell's SECONDS`).toContain("local waited=0 started=$SECONDS");
      expect(body, `${fn}: after every failed probe the elapsed time is taken from SECONDS and compared with STARTUP_TIMEOUT, before the sleep`).toMatch(
        /until [^\n]*; do\n\s+waited=\$\(\(SECONDS - started\)\)\n\s+if \[ "\$waited" -ge "\$STARTUP_TIMEOUT" \]; then\n[\s\S]*?\n\s+fi\n\s+sleep "\$POLL_INTERVAL"\n\s+done\n/,
      );
      expect(body, `${fn}: no counter that adds up the sleeps only`).not.toContain("waited + POLL_INTERVAL");
      expect(body, `${fn}: the elapsed time is taken again once the probe succeeded, for the log line`).toMatch(/done\n\s+waited=\$\(\(SECONDS - started\)\)\n\s+log /);
    }
    const poll = Number(RUN_SCRIPT.match(/^readonly POLL_INTERVAL=(\d+)$/m)?.[1]);
    const request = Number(RUN_SCRIPT.match(/^readonly PROBE_REQUEST_TIMEOUT=(\d+)$/m)?.[1]);
    expect(poll + request, "the worst overshoot past STARTUP_TIMEOUT (one sleep and one probe) is small against it").toBeLessThanOrEqual(Number(RUN_SCRIPT.match(/^readonly STARTUP_TIMEOUT=(\d+)$/m)?.[1]) / 10);
    // the overshoot above holds only if one probe is bounded as a whole: the Firebird, libSQL, DynamoDB and S3 probes are one request, the CouchDB probe shares one budget
    const functionOf = (name: string): string => new RegExp(`${name}\\(\\) \\{[\\s\\S]*?\\n\\}`).exec(RUN_SCRIPT)?.[0] ?? "";
    for (const fn of ["wait_for_firebird", "wait_for_libsql", "wait_for_dynamodb", "wait_for_s3"]) {
      expect(functionOf(fn).match(/docker exec/g), `${fn}: the probe is exactly one docker exec`).toHaveLength(1);
    }
    expect(functionOf("wait_for_firebird").match(/isql/g), "wait_for_firebird: one isql run, under the container's own timeout").toHaveLength(1);
    expect(functionOf("wait_for_firebird"), "the isql run is killed after PROBE_REQUEST_TIMEOUT").toContain('timeout -s KILL "$PROBE_REQUEST_TIMEOUT" /opt/firebird/bin/isql');
    for (const fn of ["wait_for_libsql", "wait_for_dynamodb", "wait_for_s3"]) {
      expect(functionOf(fn).match(/fetch\(/g), `${fn}: the probe is exactly one fetch`).toHaveLength(1);
      expect(functionOf(fn).match(/AbortSignal\.timeout\(/g), `${fn}: that fetch aborts after the request limit`).toHaveLength(1);
    }
    const couchdbProbe = functionOf("couchdb_probe");
    expect(couchdbProbe.match(/\bcouchdb_curl\b/g), "couchdb_probe: three call sites (_up, the PUT in a loop, the listing): five requests, which share one budget").toHaveLength(3);
    expect(couchdbProbe.match(/COUCHDB_PROBE_DEADLINE=/g), "couchdb_probe sets the probe's deadline exactly once").toHaveLength(1);
    expect(functionOf("couchdb_curl"), "every CouchDB request takes its limit from the probe's deadline").toContain('--max-time "$remaining"');
  });

  test("every container the run script starts with `docker run -d` mounts a tmpfs over each volume its image declares, so the cleanup leaves no anonymous volume behind", () => {
    // Measured by hand with `docker inspect <image> --format '{{json .Config.Volumes}}'` on the images the script pins (the default APP_IMAGE, PLAYWRIGHT_IMAGE,
    // POSTGRES_IMAGE, FIREBIRD_IMAGE, LIBSQL_IMAGE, COUCHDB_IMAGE, DYNAMODB_IMAGE, S3_IMAGE and MYSQL_IMAGE). An empty list is an image whose answer was `null`: it declares no volume.
    // The S3 image (versity/versitygw) declares none either, yet its row lists two paths: they are directories the script chooses for the server (objects and the metadata
    // sidecar), mounted as tmpfs so that the objects live in memory and no layer or volume holds them; the test requires the same mount over them as over a declared volume.
    // Without a mount over a declared path Docker creates an anonymous volume per container, and the trap's container removal does not remove it.
    // The test needs no docker: when an image pin changes, measure again and change the facts below.
    // `run_tests` and `prepare_run_tls` are the foreground containers: the runner (PLAYWRIGHT_IMAGE) and the one-shot keytool container (APP_IMAGE), neither with a
    // declared volume, run with `docker run --rm`, which removes the container together with any anonymous volume, so they need no tmpfs; the test requires that `--rm`.
    const DECLARED_VOLUMES: Record<string, { constants: string[]; paths: string[]; detached: boolean }> = {
      start_app: { constants: [], paths: [], detached: true },
      start_echo: { constants: [], paths: [], detached: true },
      start_postgres: { constants: ["POSTGRES_DATA_DIR"], paths: ["/var/lib/postgresql/data"], detached: true },
      start_firebird: { constants: ["FIREBIRD_DATA_DIR"], paths: ["/var/lib/firebird/data"], detached: true },
      start_libsql: { constants: ["LIBSQL_DATA_DIR"], paths: ["/var/lib/sqld"], detached: true },
      start_couchdb: { constants: ["COUCHDB_DATA_DIR"], paths: ["/opt/couchdb/data"], detached: true },
      start_dynamodb: { constants: [], paths: [], detached: true },
      start_s3: { constants: ["S3_DATA_DIR", "S3_META_DIR"], paths: ["/data", "/meta"], detached: true },
      start_mysql: { constants: ["MYSQL_DATA_DIR"], paths: ["/var/lib/mysql"], detached: true },
      prepare_run_tls: { constants: [], paths: [], detached: false },
      run_tests: { constants: [], paths: [], detached: false },
    };
    const invocations = containerInvocations(RUN_SCRIPT);
    expect(invocations.filter((invocation) => invocation.fn === TOP_LEVEL), "no container is created outside a function").toEqual([]);
    expect(
      invocations.map((invocation) => invocation.fn).sort(),
      "the facts above cover exactly the functions that run or create a container, one command each (a new sidecar must add its image's volumes)",
    ).toEqual(Object.keys(DECLARED_VOLUMES).sort());
    for (const [fn, facts] of Object.entries(DECLARED_VOLUMES)) {
      const invocation = invocations.find((candidate) => candidate.fn === fn) as ContainerInvocation;
      expect(invocation.verb, `${fn}: a docker run`).toBe("run");
      expect(invocation.detached, `${fn}: detached as the facts say`).toBe(facts.detached);
      expect(facts.constants, `${fn}: one constant per declared path`).toHaveLength(facts.paths.length);
      facts.constants.forEach((constant, index) => {
        expect(scriptConstant(constant), `${constant} holds the path its image declares (or, for the S3 sidecar, the directory the script chose)`).toBe(facts.paths[index]);
        expect(invocation.command, `${fn}: a tmpfs over ${facts.paths[index]}`).toContain(`--tmpfs "$${constant}"`);
      });
      if (facts.paths.length === 0) {
        expect(invocation.command, `${fn}: its image declares no volume, so it mounts no tmpfs`).not.toContain("--tmpfs");
      }
      if (!facts.detached) {
        expect(invocation.command, `${fn}: a foreground container is removed with its volumes`).toContain(" --rm ");
      }
    }
  });

  test("the container discovery of the run script finds a docker run or create written in any form (flag position, continuation lines, clusters, create)", () => {
    const script = [
      "# docker run in a comment is not a command",
      "start_a() {",
      "    docker run --name x -d image",
      "}",
      "start_b() {",
      "    docker run --name x \\",
      "        -e A=b \\",
      "        -d \\",
      "        image",
      "}",
      "start_c() {",
      "    docker create --name x image",
      "}",
      "start_d() {",
      "    docker run --name x image",
      "    docker run -itd image",
      "}",
      "docker run --detach image",
    ].join("\n");
    expect(containerInvocations(script).map(({ fn, verb, detached }) => ({ fn, verb, detached }))).toEqual([
      { fn: "start_a", verb: "run", detached: true },
      { fn: "start_b", verb: "run", detached: true },
      { fn: "start_c", verb: "create", detached: false },
      { fn: "start_d", verb: "run", detached: false },
      { fn: "start_d", verb: "run", detached: true },
      { fn: TOP_LEVEL, verb: "run", detached: true },
    ]);
  });

  test("the DynamoDB Local readiness call has a request limit, accepts exactly one status and needs the answer's table list", () => {
    const body = /wait_for_dynamodb\(\) \{[\s\S]*?\n\}/.exec(RUN_SCRIPT)?.[0] ?? "";
    expect(body, "the fetch aborts after the request limit").toContain("AbortSignal.timeout($((PROBE_REQUEST_TIMEOUT * 1000)))");
    expect(body, "a real ListTables call").toContain("DynamoDB_20120810.ListTables");
    expect(body, "ready only on the one accepted status (a named constant), not on any answer").toContain("r.status === $DYNAMODB_HTTP_OK");
    expect(Number(RUN_SCRIPT.match(/^readonly DYNAMODB_HTTP_OK=(\d+)$/m)?.[1]), "the accepted status is 200").toBe(200);
    expect(body, "the answer's body is parsed as JSON and its `TableNames` member must be an array (a substring of the text is not enough)").toContain("Array.isArray(JSON.parse(t).TableNames)");
    expect(body, "a body that is not JSON, or any failure, ends the probe non-zero").toContain(".catch(() => process.exit(1))");
    expect(body, "no substring test of the body is left").not.toContain("t.includes(");
    expect(body, "the probe runs in the echo container, over the run network").toContain('"$ECHO_CONTAINER" node -e');
    expect(body, "no secret: the probe's key is a fixed throw-away scope").not.toContain("PASSWORD");
    const request = Number(RUN_SCRIPT.match(/^readonly PROBE_REQUEST_TIMEOUT=(\d+)$/m)?.[1]);
    const startupTimeout = Number(RUN_SCRIPT.match(/^readonly STARTUP_TIMEOUT=(\d+)$/m)?.[1]);
    expect(request, "a positive request limit small against the startup timeout").toBeGreaterThan(0);
    expect(request).toBeLessThanOrEqual(startupTimeout / 10);
  });

  test("the DynamoDB recordings are the editor's saved query per action, with no value of the recording session", () => {
    const expectations: { variant: string; action: string; keys: string[] }[] = [
      { variant: "", action: "Query", keys: ["tableName", "params"] },
      { variant: "Scan", action: "Scan", keys: ["tableName", "params"] },
      { variant: "PutItem", action: "PutItem", keys: ["tableName", "params"] },
      { variant: "GetItem", action: "GetItem", keys: ["tableName", "params"] },
      { variant: "UpdateItem", action: "UpdateItem", keys: ["tableName", "params"] },
      { variant: "DeleteItem", action: "DeleteItem", keys: ["tableName", "params"] },
      { variant: "ListTables", action: "ListTables", keys: ["params"] },
      { variant: "CreateTable", action: "CreateTable", keys: ["params"] },
    ];
    for (const { variant, action, keys } of expectations) {
      const query = recordedPluginQuery("dynamodb", variant);
      expect(query.compType, `${variant || "default"}: the query type`).toBe("dynamodb");
      expect(query.comp.actionName, `${variant || "default"}: the recorded action`).toBe(action);
      expect(Object.keys(query), `${variant || "default"}: only what the builder keeps`).toEqual(["compType", "comp"]);
      expect(Object.keys(query.comp.action), `${variant || "default"}: the form's fields`).toEqual(keys);
      expect(JSON.parse(String(query.comp.action.params)), `${variant || "default"}: the editor's default parameters are JSON`).toBeInstanceOf(Object);
      if ("tableName" in query.comp.action) expect(query.comp.action.tableName, `${variant || "default"}: the table name is the editor's empty default`).toBe("");
      expect(query.comp.headers, `${variant || "default"}: the editor's empty header row`).toEqual([{ key: "", value: "" }]);
      const text = readFileSync(join(RECORDED_PLUGINS_DIR, "dynamodb", `dynamodb${variant}Query.json`), "utf8");
      expect(text, `${variant || "default"}: a 24-hex id`).not.toMatch(/\b[0-9a-f]{24}\b/);
      expect(text, `${variant || "default"}: a sidecar address`).not.toContain(DYNAMODB_ALIAS);
      expect(text, `${variant || "default"}: an epoch of 10 digits or more`).not.toMatch(/\b\d{10,}\b/);
    }
  });

  test("dynamodbDirect posts the operation's typed JSON body with the target header and a credential scope with the key, and parses a JSON or a text answer", async () => {
    const received: { method?: string; url?: string; target?: string; contentType?: string; authorization?: string; body: string }[] = [];
    const server: Server = createServer((request: IncomingMessage, response) => {
      const chunks: Buffer[] = [];
      request.on("data", (chunk: Buffer) => chunks.push(chunk));
      request.on("end", () => {
        const body = Buffer.concat(chunks).toString("utf8");
        received.push({
          method: request.method,
          url: request.url,
          target: request.headers["x-amz-target"] as string | undefined,
          contentType: request.headers["content-type"],
          authorization: request.headers.authorization,
          body,
        });
        if (request.headers["x-amz-target"] === `${DYNAMODB_TARGET_PREFIX}Broken`) {
          response.writeHead(500).end("plain text, not JSON");
        } else {
          response.writeHead(400, { "Content-Type": DYNAMODB_CONTENT_TYPE }).end(JSON.stringify({ __type: "e2e#Refused", message: "refused" }));
        }
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const endpointUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const connection = { endpointUrl, accessKey: "e2eKey", region: "eu-test-1" };
    try {
      const json = await dynamodbDirect(connection, "GetItem", { TableName: "t", Key: { id: { N: "1" } } });
      const text = await dynamodbDirect(connection, "Broken", {});

      expect(json, "a JSON answer is parsed, with its status").toEqual({ status: 400, body: { __type: "e2e#Refused", message: "refused" } });
      expect(text, "an answer that is not JSON stays text").toEqual({ status: 500, body: "plain text, not JSON" });
      expect(received.map(({ method, url, target, contentType, body }) => ({ method, url, target, contentType, body })), "method, path, target, type and typed body of the two calls").toEqual([
        { method: "POST", url: "/", target: `${DYNAMODB_TARGET_PREFIX}GetItem`, contentType: DYNAMODB_CONTENT_TYPE, body: JSON.stringify({ TableName: "t", Key: { id: { N: "1" } } }) },
        { method: "POST", url: "/", target: `${DYNAMODB_TARGET_PREFIX}Broken`, contentType: DYNAMODB_CONTENT_TYPE, body: "{}" },
      ]);
      expect(received[0]?.authorization, "the credential scope names the key, the region and the service").toMatch(/^AWS4-HMAC-SHA256 Credential=e2eKey\/\d{8}\/eu-test-1\/dynamodb\/aws4_request, SignedHeaders=host, Signature=0{64}$/);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
  test("s3Connection builds a plain-HTTP endpoint on the sidecar's IP address from the environment, with the suite's throw-away key pair", () => {
    expect(s3Connection({ [S3.IP_ENV]: S3_TEST_IP })).toEqual({
      endpointUrl: `http://${S3_TEST_IP}:${S3.PORT}`,
      accessKey: S3.ACCESS_KEY,
      secretKey: S3.SECRET_KEY,
      region: S3.REGION,
    });
  });

  test("s3Connection throws a named error that names the variable and the flag when the IP is unset or empty, and another when it is not an IPv4 address", () => {
    for (const env of [{}, { [S3.IP_ENV]: "" }]) {
      expect(() => s3Connection(env), `env ${JSON.stringify(env)}`).toThrow(S3SidecarMissingError);
      expect(() => s3Connection(env)).toThrow(S3.IP_ENV);
      expect(() => s3Connection(env)).toThrow(`${RUN_FLAGS.INCLUDE_NODE_SERVICE_SIDECARS}=1`);
    }
    // a name would make the SDK address `<bucket>.<name>`: every shape that is not four decimal octets is refused, with the offending value in the message
    for (const value of ["e2e-s3", "s3.example.test", "172.18.0", "172.18.0.9.1", "172.18.0.256", "172.018.0.9", "172.18.0.9:7070", "http://172.18.0.9", " 172.18.0.9"]) {
      expect(() => s3Connection({ [S3.IP_ENV]: value }), `value ${JSON.stringify(value)}`).toThrow(S3SidecarAddressError);
      expect(() => s3Connection({ [S3.IP_ENV]: value })).toThrow(JSON.stringify(value));
    }
    expect(() => s3Connection({ [S3.IP_ENV]: "0.0.0.0" }), "control: a valid address passes the same check").not.toThrow();
  });

  test("the run script's S3 values equal S3 in the constants, and the sidecar is reached by IP only (no alias, no --add-host, no name for a bucket to be derived from)", () => {
    expect(Number(RUN_SCRIPT.match(/^readonly S3_PORT=(\d+)$/m)?.[1]), "port").toBe(S3.PORT);
    expect(scriptConstant("S3_ACCESS_KEY"), "access key").toBe(S3.ACCESS_KEY);
    expect(scriptConstant("S3_SECRET_KEY"), "secret key").toBe(S3.SECRET_KEY);
    expect(scriptConstant("S3_REGION"), "region").toBe(S3.REGION);
    expect(scriptConstant("DEFAULT_S3_IMAGE"), "the image is pinned by tag and digest").toMatch(/^versity\/versitygw:v\d+\.\d+\.\d+@sha256:[0-9a-f]{64}$/);
    const startBody = /start_s3\(\) \{[\s\S]*?\n\}/.exec(RUN_SCRIPT)?.[0] ?? "";
    expect(startBody, "start_s3 exists").not.toBe("");
    expect(startBody, "the runner gets the IP address, not a name").toContain(`SIDECAR_RUNNER_ENV+=(-e "${S3.IP_ENV}=\${S3_IP}")`);
    expect(startBody, "no network alias: nothing can resolve a name for the sidecar").not.toContain("--network-alias");
    expect(startBody, "no --add-host entry and no change of SIDECAR_ADD_HOST").not.toMatch(/--add-host|SIDECAR_ADD_HOST/);
    expect(startBody, "the objects and the metadata sidecar of the POSIX backend live in tmpfs mounts").toContain('--tmpfs "$S3_DATA_DIR" --tmpfs "$S3_META_DIR"');
    expect(startBody, "the server is started with the POSIX backend, its metadata sidecar directory and its data directory").toContain('posix --sidecar "$S3_META_DIR" "$S3_DATA_DIR"');
    expect(startBody, "the key pair goes by the image's environment variables, not on the server's command line").toContain('-e ROOT_ACCESS_KEY_ID="$S3_ACCESS_KEY" -e ROOT_SECRET_ACCESS_KEY="$S3_SECRET_KEY"');
    expect(startBody.split("\n").filter((line) => line.includes("docker run") || line.trim().startsWith('"$S3_IMAGE"')).join("\n"), "no key on the command line of the server").not.toMatch(/--access|--secret/);
    const lines = RUN_SCRIPT.split("\n");
    const codeLines = lines.filter((line) => !line.trim().startsWith("#")).join("\n");
    expect(codeLines.match(new RegExp(S3.IP_ENV, "g")), "the IP variable is named once in the script's code, in start_s3").toHaveLength(1);
    expect(codeLines, "no `--add-host` of the S3 sidecar anywhere in the script's code").not.toMatch(/--add-host[^\n]*S3_/);
  });

  test("the run script starts, waits for and cleans up the S3 sidecar only under the flag, after the DynamoDB Local one", () => {
    const lines = RUN_SCRIPT.split("\n");
    for (const fn of ["start_s3", "wait_for_s3"]) {
      const calls = lines.map((line, index) => ({ line, index })).filter(({ line }) => line.trim() === fn);
      expect(calls, `${fn} is called exactly once`).toHaveLength(1);
      const call = calls[0] as { index: number };
      expect(lines[call.index - 1]?.trim(), `${fn} is the first line of an if node_service_sidecars_enabled block`).toBe("if node_service_sidecars_enabled; then");
      expect(lines[call.index + 1]?.trim(), `${fn} is the only line of that block`).toBe("fi");
    }
    const indexOf = (fn: string): number => lines.findIndex((line) => line.trim() === fn);
    expect(indexOf("start_s3"), "the S3 sidecar starts after the DynamoDB Local one").toBeGreaterThan(indexOf("start_dynamodb"));
    expect(indexOf("wait_for_s3"), "and is waited for after it").toBeGreaterThan(indexOf("wait_for_dynamodb"));
    expect(indexOf("start_s3"), "both sidecars start before the app (the app container is told their addresses)").toBeLessThan(indexOf("start_app"));
    expect(RUN_SCRIPT, "the cleanup trap removes the container").toMatch(/docker rm -f [^\n]*"\$S3_CONTAINER"/);
    expect(RUN_SCRIPT, "the readiness step shows the server's log on failure").toMatch(/wait_for_s3\(\) \{[\s\S]*?docker logs --tail "\$LOG_TAIL_LINES" "\$S3_CONTAINER"[\s\S]*?\n\}/);
    expect(RUN_SCRIPT, "the runner is started with the extra environment of the sidecars").toContain('"${SIDECAR_RUNNER_ENV[@]}"');
  });

  test("the S3 readiness call is one signed ListBuckets request with a request limit, accepts exactly one status and needs the answer's XML", () => {
    const body = /wait_for_s3\(\) \{[\s\S]*?\n\}/.exec(RUN_SCRIPT)?.[0] ?? "";
    expect(body, "the fetch aborts after the request limit").toContain("AbortSignal.timeout($((PROBE_REQUEST_TIMEOUT * 1000)))");
    expect(body, "a signed request: the server verifies the signature, so an unsigned probe would not prove the credentials").toContain("AWS4-HMAC-SHA256 Credential=");
    expect(body, "the signature covers host, content hash and date").toContain("SignedHeaders=host;x-amz-content-sha256;x-amz-date");
    expect(body, "ready only on the one accepted status (a named constant), not on any answer").toContain("r.status === $S3_HTTP_OK");
    expect(Number(RUN_SCRIPT.match(/^readonly S3_HTTP_OK=(\d+)$/m)?.[1]), "the accepted status is 200").toBe(200);
    expect(body, "and on the listing's root element in the body").toContain("t.includes('<ListAllMyBucketsResult')");
    expect(body, "any failure ends the probe non-zero").toContain(".catch(() => process.exit(1))");
    expect(body, "the probe runs in the echo container, over the run network, against the sidecar's IP").toMatch(/S3_PROBE_HOST="\$\{S3_IP\}:\$\{S3_PORT\}"[^\n]*"\$ECHO_CONTAINER" node -e/);
    expect(body, "the key pair reaches the probe through the container's environment").toContain('-e S3_PROBE_KEY="$S3_ACCESS_KEY" -e S3_PROBE_SECRET="$S3_SECRET_KEY"');
    expect(body, "nothing is logged but the wait time").not.toMatch(/log "[^"]*(SECRET|KEY)/);
    const request = Number(RUN_SCRIPT.match(/^readonly PROBE_REQUEST_TIMEOUT=(\d+)$/m)?.[1]);
    const startupTimeout = Number(RUN_SCRIPT.match(/^readonly STARTUP_TIMEOUT=(\d+)$/m)?.[1]);
    expect(request, "a positive request limit small against the startup timeout").toBeGreaterThan(0);
    expect(request).toBeLessThanOrEqual(startupTimeout / 10);
  });

  test("signS3Request reproduces the three examples of AWS's Signature Version 4 documentation for S3 (a GET with a range, a listing with a query, a PUT with a body)", () => {
    const secretKey = "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY";
    const common = { host: "examplebucket.s3.amazonaws.com", accessKey: "AKIAIOSFODNN7EXAMPLE", secretKey, region: "us-east-1", now: new Date("2013-05-24T00:00:00.000Z") };
    const signatureOf = (headers: Record<string, string>): string | undefined => headers.authorization?.split("Signature=")[1];
    const get = signS3Request({ ...common, method: "GET", path: "/test.txt", query: "", headers: { range: "bytes=0-9" }, body: Buffer.alloc(0) });
    expect(get.authorization).toBe(
      "AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE/20130524/us-east-1/s3/aws4_request, SignedHeaders=host;range;x-amz-content-sha256;x-amz-date, Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41",
    );
    expect(get["x-amz-date"], "the date header").toBe("20130524T000000Z");
    expect(get["x-amz-content-sha256"], "the hash of the empty body").toBe("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
    const list = signS3Request({ ...common, method: "GET", path: "/", query: s3Query({ "max-keys": "2", prefix: "J" }), headers: {}, body: Buffer.alloc(0) });
    expect(signatureOf(list), "a listing with a canonical query").toBe("34b48302e7b5fa45bde8084f4b7868a86f0a534bc59db6670ed5711ef69dc6f7");
    const put = signS3Request({
      ...common,
      method: "PUT",
      path: s3Path("examplebucket", "x").replace("/examplebucket/x", "/test%24file.text"),
      query: "",
      headers: { date: "Fri, 24 May 2013 00:00:00 GMT", "x-amz-storage-class": "REDUCED_REDUNDANCY" },
      body: Buffer.from("Welcome to Amazon S3."),
    });
    expect(signatureOf(put), "a PUT with a body and extra signed headers").toBe("98ad721746da40c64f1a55b78f14c238d841ea1380cd77a1b5971af0ece108bd");
    // a header value is trimmed and its runs of whitespace collapse to one space before it is signed (SigV4), so these three spell one value
    const spaced = (value: string): string | undefined => signatureOf(signS3Request({ ...common, method: "GET", path: "/test.txt", query: "", headers: { "x-amz-meta-note": value }, body: Buffer.alloc(0) }));
    expect(spaced("  a \t  b  "), "runs of whitespace and the ends collapse").toBe(spaced("a b"));
    expect(spaced("a  b"), "a double space is one space").toBe(spaced("a b"));
    expect(spaced("ab"), "control: a value without the space is another value").not.toBe(spaced("a b"));
    // negative controls: another secret, or another body, gives another signature (the vector above is not matched by accident)
    const otherSecret = signS3Request({ ...common, secretKey: `${secretKey}x`, method: "GET", path: "/test.txt", query: "", headers: { range: "bytes=0-9" }, body: Buffer.alloc(0) });
    expect(signatureOf(otherSecret)).not.toBe("f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41");
    const otherBody = signS3Request({ ...common, method: "GET", path: "/test.txt", query: "", headers: { range: "bytes=0-9" }, body: Buffer.from("x") });
    expect(signatureOf(otherBody)).not.toBe("f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41");
  });

  test("s3Path, s3Query, amzDate and xmlValues encode and decode as S3 does (keys per segment, a sorted query, the signing date, the XML entities)", () => {
    expect(s3Path(), "no bucket").toBe("/");
    expect(s3Path("b"), "a bucket").toBe("/b");
    expect(s3Path("b", "dir/e2e file.txt"), "a space is encoded, the slash kept").toBe("/b/dir/e2e%20file.txt");
    expect(s3Path("b", "ünï/日本語 (1)!'*.txt"), "unicode and the characters encodeURIComponent leaves are encoded").toBe("/b/%C3%BCn%C3%AF/%E6%97%A5%E6%9C%AC%E8%AA%9E%20%281%29%21%27%2A.txt");
    expect(s3Path("b", "a+b&c=d?e#f%g"), "reserved characters").toBe("/b/a%2Bb%26c%3Dd%3Fe%23f%25g");
    expect(s3Query({ prefix: "p/", "list-type": "2" }), "sorted, encoded").toBe("list-type=2&prefix=p%2F");
    expect(s3Query({ "a/": "1", "a-": "2" }), "sorted after encoding: `a%2F` (the raw `a/` sorts after `a-`) comes first").toBe("a%2F=1&a-=2");
    expect(s3Query({ k: "b", "k ": "a" }), "a name that is a prefix of another encoded name comes first").toBe("k=b&k%20=a");
    expect(s3Query(), "empty").toBe("");
    expect(amzDate(new Date("2026-11-25T06:43:40.123Z")), "the signing date has no separators and no fraction").toBe("20261125T064340Z");
    const xml = "<R><Key>a&amp;b &lt;c&gt; &quot;d&quot; &apos;e&apos; &#955; &#x1F600;</Key><Key>plain</Key><Other>x</Other></R>";
    expect(xmlValues(xml, "Key"), "both keys, in order, decoded").toEqual(["a&b <c> \"d\" 'e' λ \u{1F600}", "plain"]);
    expect(xmlValues(xml, "Missing"), "a tag that is not there").toEqual([]);
  });

  test("s3Direct sends a signed, path-style request (key, scope, signed headers, content hash, body, content type) and returns status, headers, bytes and text; another key pair replaces the connection's", async () => {
    const received: { method?: string; url?: string; host?: string; authorization?: string; hash?: string; contentType?: string; body: string }[] = [];
    const server: Server = createServer((request: IncomingMessage, response) => {
      const chunks: Buffer[] = [];
      request.on("data", (chunk: Buffer) => chunks.push(chunk));
      request.on("end", () => {
        received.push({
          method: request.method,
          url: request.url,
          host: request.headers.host,
          authorization: request.headers.authorization,
          hash: request.headers["x-amz-content-sha256"] as string | undefined,
          contentType: request.headers["content-type"],
          body: Buffer.concat(chunks).toString("utf8"),
        });
        response.writeHead(received.length === 1 ? 200 : 403, { "Content-Type": "application/xml", "x-e2e": "yes" }).end(received.length === 1 ? "<R>ok ü</R>" : "<Error><Code>AccessDenied</Code></Error>");
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const port = (server.address() as AddressInfo).port;
    const connection = { endpointUrl: `http://127.0.0.1:${port}`, accessKey: "e2eKey", secretKey: "e2eSecret", region: "eu-test-1" };
    try {
      const put = await s3Direct(connection, { method: "PUT", bucket: "bkt", key: "dir/e2e file.txt", query: { "x-id": "PutObject" }, body: "hello", contentType: "text/plain" });
      const denied = await s3Direct(connection, { method: "GET", bucket: "bkt", credentials: { accessKey: "otherKey", secretKey: "otherSecret" } });

      expect({ status: put.status, type: put.headers["content-type"], extra: put.headers["x-e2e"], text: put.text, bytes: put.body.length }, "a 200 answer: status, headers with lower-case names, text and bytes").toEqual({
        status: 200,
        type: "application/xml",
        extra: "yes",
        text: "<R>ok ü</R>",
        bytes: Buffer.byteLength("<R>ok ü</R>"),
      });
      expect(denied, "an HTTP error is returned, not thrown").toMatchObject({ status: 403, text: "<Error><Code>AccessDenied</Code></Error>" });
      expect(received.map(({ method, url, host, contentType, body }) => ({ method, url, host, contentType, body })), "method, path-style URL with the encoded key and the query, host with the port, type, body").toEqual([
        { method: "PUT", url: "/bkt/dir/e2e%20file.txt?x-id=PutObject", host: `127.0.0.1:${port}`, contentType: "text/plain", body: "hello" },
        { method: "GET", url: "/bkt", host: `127.0.0.1:${port}`, contentType: undefined, body: "" },
      ]);
      const first = parseSigV4Authorization(received[0]?.authorization);
      expect({ ...first, signature: undefined, date: undefined }, "the first call is signed with the connection's key, region and service, and covers the content type").toEqual({
        accessKey: "e2eKey",
        date: undefined,
        region: "eu-test-1",
        service: "s3",
        signedHeaders: ["content-type", "host", "x-amz-content-sha256", "x-amz-date"],
        signature: undefined,
      });
      expect(received[0]?.hash, "the content hash is the SHA-256 of the body").toBe("2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824");
      expect(parseSigV4Authorization(received[1]?.authorization)?.accessKey, "the replacement key pair signs the second call").toBe("otherKey");
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  test("s3CreateBucket, s3DirectKeys and s3RemoveBucket drive the server's bucket API, tolerate a bucket that is gone, and throw on any other refusal", async () => {
    const calls: string[] = [];
    const created: { body: string; contentType?: string }[] = [];
    let mode: "normal" | "gone" | "refuse-list" | "refuse-delete" = "normal";
    const keys = ["a&b.txt", "dir/ü.txt"];
    const server: Server = createServer((request: IncomingMessage, response) => {
      const chunks: Buffer[] = [];
      request.on("data", (chunk: Buffer) => chunks.push(chunk));
      request.on("end", () => {
        calls.push(`${request.method} ${request.url}`);
        if (request.method === "PUT") created.push({ body: Buffer.concat(chunks).toString("utf8"), contentType: request.headers["content-type"] });
        const listing = request.method === "GET" && (request.url ?? "").includes("list-type=2");
        if (mode === "gone" && !(request.method === "PUT")) return void response.writeHead(404).end("<Error><Code>NoSuchBucket</Code></Error>");
        if (listing && mode === "refuse-list") return void response.writeHead(403).end("<Error><Code>AccessDenied</Code></Error>");
        if (request.method === "DELETE" && mode === "refuse-delete" && request.url === "/bkt") return void response.writeHead(409).end("<Error><Code>BucketNotEmpty</Code></Error>");
        if (listing) return void response.writeHead(200).end(`<ListBucketResult>${keys.map((key) => `<Contents><Key>${key.replace("&", "&amp;")}</Key></Contents>`).join("")}</ListBucketResult>`);
        response.writeHead(request.method === "DELETE" ? 204 : 200).end();
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const connection = { endpointUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, accessKey: "k", secretKey: "s", region: "r" };
    try {
      await s3CreateBucket(connection, "bkt");
      expect(created, "the bucket is created with its location constraint (the connection's region), which a region other than us-east-1 requires").toEqual([
        { body: `<CreateBucketConfiguration xmlns="http://s3.amazonaws.com/doc/2006-03-01/"><LocationConstraint>r</LocationConstraint></CreateBucketConfiguration>`, contentType: "application/xml" },
      ]);
      expect(await s3DirectKeys(connection, "bkt"), "the keys, decoded").toEqual(keys);
      calls.length = 0;
      await s3RemoveBucket(connection, "bkt");
      expect(calls, "the listing, one delete per object, then the bucket").toEqual(["GET /bkt?list-type=2", "DELETE /bkt/a%26b.txt", "DELETE /bkt/dir/%C3%BC.txt", "DELETE /bkt"]);

      mode = "gone";
      calls.length = 0;
      await s3RemoveBucket(connection, "bkt");
      expect(calls, "a bucket that is gone: one listing, nothing else, no error").toEqual(["GET /bkt?list-type=2"]);

      mode = "refuse-list";
      await expect(s3RemoveBucket(connection, "bkt"), "a refused listing is a leak that must not be silent").rejects.toThrow("403");
      mode = "refuse-delete";
      await expect(s3RemoveBucket(connection, "bkt"), "a bucket the server will not delete").rejects.toThrow("409");
      mode = "gone";
      await expect(s3CreateBucket(connection, "bkt"), "control: creating works while the server answers 200 for a PUT").resolves.toBeUndefined();
      mode = "refuse-list";
      await expect(s3DirectKeys(connection, "bkt"), "a refused listing throws").rejects.toThrow("403");
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});

test.describe("upstream failure messages", { tag: [TAGS.NODE_SERVICE] }, () => {
  test("a message splits into status, reason and body, and other texts are not read as one", () => {
    expect(parseUpstreamFailure('Request failed with status 404 Not Found: {"a":"b: c"}')).toEqual({ status: 404, reason: "Not Found", body: '{"a":"b: c"}' });
    expect(parseUpstreamFailure("Request failed with status 304 Not Modified")).toEqual({ status: 304, reason: "Not Modified", body: "" });
    expect(parseUpstreamFailure("Request failed with status 403: first\nsecond")).toEqual({ status: 403, reason: "", body: "first\nsecond" });
    for (const other of ["status: 304", "", null, undefined, 404]) {
      expect(parseUpstreamFailure(other), String(other)).toBeUndefined();
    }
  });
});
