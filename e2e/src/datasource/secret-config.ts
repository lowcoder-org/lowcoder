import { randomBytes } from "node:crypto";
import type { RawAnswer } from "../api/client";

/**
 * Data sources that carry secrets in the fields a user who may only USE the data source must not read (`withoutManagerOnlyValues`
 * of the config classes: REST API headers, parameters, body and extra body, the extra parameters of an SQL data source, every
 * entry of a node-plugin config). Each value is a random marker, so a leak is found by the text of the value, never by a field name,
 * and two tests never share one.
 */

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

/**
 * The JSON text of the row of the list that mentions `datasourceId`, or `undefined` when the data source is not listed. The row is
 * found by its id as text, so the test does not depend on how the view nests the data source (`DatasourceView`), and a leak is
 * searched for in exactly the row of the data source under test.
 */
export function rowTextOf(answer: RawAnswer, datasourceId: string): string | undefined {
  return listedRows(answer)
    .map((row) => JSON.stringify(row))
    .find((text) => text.includes(datasourceId));
}
