import { randomBytes } from "node:crypto";
import type { RawAnswer } from "../api/client";
import { API_OK } from "../constants";

/**
 * Data sources that carry secrets in the fields a user who may only USE the data source must not read (`withoutManagerOnlyValues`
 * of the config classes: REST API headers, parameters, body and extra body, the extra parameters of an SQL data source, every
 * entry of a node-plugin config). Each value is a random marker, so a leak is found by the text of the value, never by a field name,
 * and two tests never share one.
 */

/** HTTP status of a successful list answer. */
const LIST_OK_STATUS = 200;

/** Bytes of randomness of a marker. */
const MARKER_BYTES = 4;

/** The markers of one test: one per place a secret can sit in a data source config. */
export interface SecretMarkers {
  header: string;
  param: string;
  body: string;
  formData: string;
  extParam: string;
  pluginEndpoint: string;
}

function marker(kind: string): string {
  return `e2e-secret-${kind}-${randomBytes(MARKER_BYTES).toString("hex")}`;
}

/** Six fresh markers, each of the form `e2e-secret-<place>-<hex>`. */
export function secretMarkers(): SecretMarkers {
  return {
    header: marker("header"),
    param: marker("param"),
    body: marker("body"),
    formData: marker("form"),
    extParam: marker("ext"),
    pluginEndpoint: marker("endpoint"),
  };
}

/** Names of the REST API config entries that carry a marker; names only, the markers are the values. */
export const REST_SECRET_NAMES = { HEADER: "X-E2E-Secret", PARAM: "e2eSecretParam", FORM_DATA: "e2eSecretForm" } as const;

/**
 * The `datasourceConfig` of a REST API data source whose headers, parameters, body and extra body hold a marker each. `url` is the
 * test's echo target (the only place a data source may point at); nothing is sent to it.
 */
export function restSecretConfig(url: string, markers: SecretMarkers): Record<string, unknown> {
  return {
    url,
    headers: [{ key: REST_SECRET_NAMES.HEADER, value: markers.header }],
    params: [{ key: REST_SECRET_NAMES.PARAM, value: markers.param }],
    body: markers.body,
    bodyFormData: [{ key: REST_SECRET_NAMES.FORM_DATA, value: markers.formData }],
  };
}

/**
 * The one pgjdbc setting the PostgreSQL tests use as a "secret extra parameter". It is a real, harmless driver property (the
 * application name the server shows for the connection), so the data source still connects and the viewer's query still runs.
 */
export const POSTGRES_SECRET_EXT_PARAM = "ApplicationName";

/** The `extParams` of the PostgreSQL data source: the marker under `POSTGRES_SECRET_EXT_PARAM`. */
export function postgresSecretExtParams(markers: SecretMarkers): Record<string, string> {
  return { [POSTGRES_SECRET_EXT_PARAM]: markers.extParam };
}

/** The rows of a data source list answer (`PageResponseView.data`); an empty list when the answer holds none (a denial, a body that is no list). */
export function listedRows(answer: RawAnswer): unknown[] {
  const data = (answer.json as { data?: unknown } | undefined)?.data;
  return Array.isArray(data) ? data : [];
}

/** The `datasource` object of a list row (`DatasourceView.datasource`), or `undefined` for a row that holds none. */
function datasourceOfRow(row: unknown): Record<string, unknown> | undefined {
  const datasource = (row as { datasource?: unknown } | null | undefined)?.datasource;
  return typeof datasource === "object" && datasource !== null ? (datasource as Record<string, unknown>) : undefined;
}

/**
 * The listed rows of a SUCCESSFUL list answer: it throws (without the body, which may hold a secret) when the status is not 200,
 * the `code` is not `API_OK` or `data` is not an array, so a denial or a broken list never reads as an empty one. `what` names
 * the call in the diagnostic.
 */
export function successfulRows(answer: RawAnswer, what: string): unknown[] {
  const data = (answer.json as { data?: unknown } | undefined)?.data;
  if (answer.status !== LIST_OK_STATUS || answer.code !== API_OK || !Array.isArray(data)) {
    throw new Error(`${what}: not a successful list envelope (status ${answer.status}, code ${String(answer.code)}, data is ${Array.isArray(data) ? "an array" : typeof data})`);
  }
  return data;
}

/**
 * The row of the list whose `datasource.id` IS `datasourceId` (an exact comparison, so another data source that merely mentions
 * the id in its name or config is never taken for it), or `undefined` when the data source is not listed.
 */
export function rowOfDatasource(answer: RawAnswer, datasourceId: string): unknown {
  return listedRows(answer).find((row) => datasourceOfRow(row)?.id === datasourceId);
}

/** The row of the list whose `datasource.name` IS `name` (exact), or `undefined`. */
export function rowOfName(answer: RawAnswer, name: string): unknown {
  return listedRows(answer).find((row) => datasourceOfRow(row)?.name === name);
}

/** The `datasourceConfig` of a row's data source as an object, or `undefined` when the row has none (a null or a missing config). */
export function configOfRow(row: unknown): Record<string, unknown> | undefined {
  const config = datasourceOfRow(row)?.datasourceConfig;
  return typeof config === "object" && config !== null ? (config as Record<string, unknown>) : undefined;
}

/**
 * The JSON text of the row of the data source whose `datasource.id` is `datasourceId`, or `undefined` when it is not listed. The
 * id is compared exactly (see `rowOfDatasource`); the whole row is returned as text so a leak is searched for in exactly the row
 * of the data source under test, whatever else the view nests.
 */
export function rowTextOf(answer: RawAnswer, datasourceId: string): string | undefined {
  const row = rowOfDatasource(answer, datasourceId);
  return row === undefined ? undefined : JSON.stringify(row);
}
