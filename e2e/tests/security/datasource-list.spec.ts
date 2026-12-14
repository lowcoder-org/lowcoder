import type { Page } from "@playwright/test";
import {
  addGroupMember,
  createDatasourceRaw,
  createGroup,
  createNodePluginDatasource,
  createPostgresDatasource,
  createRestDatasource,
  datasourceDetailRaw,
  executeAppQueryRaw,
  grantDatasourcePermission,
  listAppDatasourcesRaw,
  listDatasourcesRaw,
  viewAppRaw,
  type RawAnswer,
  type RegisteredUser,
} from "../../src/api/client";
import { API_ERRORS, API_OK, API_ROUTE_PREFIXES, APP_ROLES, ORG_ROLES, PRODUCTS, SNOWFLAKE_AUTH_TYPES, TAGS } from "../../src/constants";
import { generateRsaPrivateKeyPem, pemBodyProbe, snowflakeDatasourceBody } from "../../src/datasource/snowflake";
import { configOfRow, postgresSecretExtParams, restSecretConfig, rowOfDatasource, rowTextOf, secretMarkers, type SecretMarkers } from "../../src/datasource/secret-config";
import { recordedPluginDatasource } from "../../src/dsl/recorded";
import { expect, test } from "../../src/fixtures";
import { AppViewPage } from "../../src/pages/AppViewPage";
import { postgresConnection } from "../../src/postgres";
import { SEEDED_BUTTON_TEST_ID, SEEDED_BUTTON_TEXT, adminOfApiUser, grantApp, seedPrivateApp, type Actor, type ApiUserAsOwner, type SeededApp } from "../../src/security/actors";
import { expectAnswer } from "../../src/security/assertions";
import type { EchoTarget } from "../../src/security/echo";
import { securityTestDetails } from "../../src/security/quarantine";
import { memberOf } from "../../src/security/scene";

/**
 * What the data source lists show a user who may only USE a data source (`GET /api/datasources/listByOrg` and `listByApp`:
 * `DatasourceApiServiceImpl.listUsableDataSourcesOfOrg` replaces the config of a data source the visitor may not MANAGE by its
 * `withoutManagerOnlyValues()`). A is the `apiUser` (admin of workspace OA) and owns a PostgreSQL data source with a secret extra
 * parameter and a REST API data source with a secret header, parameter, body and extra body; V is a plain member of OA whose only
 * right on them is a VIEWER grant. Every secret is a random marker, searched for as text in the row of its data source.
 *
 * Limits: the REST API query is not run (no builder for its DSL exists in `src/dsl/builders.ts`), so "the query still runs" is
 * shown on the PostgreSQL one, whose pool is built from the stored (full) config; the markers are looked for in the row of the
 * data source and in the whole answer, not in the log of the server.
 */

const ALLOWED = { status: 200, code: API_OK } as const;
const CREATED = { status: 201, code: API_OK } as const;
const POSTGRES_NAME = "e2e-sec-list-pg";
const REST_NAME = "e2e-sec-list-rest";
const PLUGIN_NAME = "e2e-sec-list-plugin";
const SNOWFLAKE_NAME = "e2e-sec-list-snowflake";
/** An app id no app has (24 hex digits, the shape of an object id). */
const UNKNOWN_APP_ID = "000000000000000000000000";
const GROUP_NAME = "e2e-sec-list-group";
const SNOWFLAKE_ACCOUNT = "e2e-account";
const SNOWFLAKE_DATABASE = "E2E_DB";
const SNOWFLAKE_USER = "E2E_USER";
/** The recorded plugin whose config has a plain URL field (`endpoint`): its value is the marker's place. */
const PLUGIN_ID = "gitlab";
const PLUGIN_ENDPOINT_PATH = "/api/graphql";

/** The three Snowflake `extParams` members, each with a value of its own, so a loss of one is not hidden by another. */
const SNOWFLAKE_EXT_PARAMS = (markers: SecretMarkers): Record<string, string> => ({
  warehouse: `${markers.extParam}-warehouse`,
  role: `${markers.extParam}-role`,
  schema: `${markers.extParam}-schema`,
});

interface ListScene {
  a: ApiUserAsOwner;
  v: Actor;
  markers: SecretMarkers;
  seeded: SeededApp;
  pgId: string;
  restId: string;
}

/** The secret-holding data sources of A, A's private app on the PostgreSQL one, and V, a plain member of OA. */
async function sceneWithSecrets(page: Page, apiUser: RegisteredUser, actor: (tag: string) => Promise<Actor>, echo: EchoTarget): Promise<ListScene> {
  const a = await adminOfApiUser(page.request, apiUser);
  const markers = secretMarkers();
  const pgId = await createPostgresDatasource(a.request, { orgId: a.orgId, name: POSTGRES_NAME, connection: postgresConnection(), extParams: postgresSecretExtParams(markers) });
  const restId = await createRestDatasource(a.request, { orgId: a.orgId, name: REST_NAME, config: restSecretConfig(echo.url, markers) });
  const seeded = await seedPrivateApp(a, { datasourceId: pgId });
  const v = await memberOf(a, actor, "viewer");
  return { a, v, markers, seeded, pgId, restId };
}

async function grantUse(a: ApiUserAsOwner, datasourceId: string, grantee: { userIds?: string[]; groupIds?: string[] }): Promise<void> {
  await grantDatasourcePermission(a.request, datasourceId, { role: APP_ROLES.VIEWER, ...grantee });
}

/** The row of the data source in the answer, or a failed expectation naming the data source. */
function rowOf(answer: RawAnswer, datasourceId: string, what: string): string {
  const row = rowTextOf(answer, datasourceId);
  expect(row, `${what}: the data source is listed`).toBeDefined();
  return row as string;
}

/** The manager's rows hold the stored values: the PostgreSQL extra parameter and the four REST places. */
function expectManagerRows(answer: RawAnswer, scene: ListScene, who: string): void {
  const pg = rowOf(answer, scene.pgId, `${who}, PostgreSQL`);
  const rest = rowOf(answer, scene.restId, `${who}, REST API`);
  // Booleans: a failed expectation names the place and never prints the row or the marker.
  expect(pg.includes(scene.markers.extParam), `${who}: the extra parameter's value`).toBe(true);
  expect(rest.includes(scene.markers.header), `${who}: the header's value`).toBe(true);
  expect(rest.includes(scene.markers.param), `${who}: the parameter's value`).toBe(true);
  expect(rest.includes(scene.markers.body), `${who}: the body`).toBe(true);
  expect(rest.includes(scene.markers.formData), `${who}: the extra body's value`).toBe(true);
}

/** The user's whole answer holds none of the markers; one expectation per place, so a failure names it. */
function expectNoSecrets(answer: RawAnswer, markers: SecretMarkers, who: string): void {
  expect(answer.body.includes(markers.extParam), `${who}: no PostgreSQL extra parameter`).toBe(false);
  expect(answer.body.includes(markers.header), `${who}: no REST header value`).toBe(false);
  expect(answer.body.includes(markers.param), `${who}: no REST parameter value`).toBe(false);
  expect(answer.body.includes(markers.body), `${who}: no REST body`).toBe(false);
  expect(answer.body.includes(markers.formData), `${who}: no REST extra body value`).toBe(false);
}

test.describe("security: what the data source lists show a user who may only use a data source", () => {
  test("SEC-R21a a viewer's data source list withholds the extra parameters, headers, parameters and bodies the manager reads", securityTestDetails("SEC-R21a"), async ({ page, apiUser, actor, echo }) => {
    const scene = await sceneWithSecrets(page, apiUser, actor, echo);
    const { a, v } = scene;
    expectManagerRows(await listDatasourcesRaw(a.request, a.orgId), scene, "before: the admin");
    const ungranted = await listDatasourcesRaw(v.request, a.orgId);
    expectAnswer(ungranted, ALLOWED, "before: the viewer's list answers");
    expect(rowTextOf(ungranted, scene.pgId), "before: without a grant the PostgreSQL data source is not listed").toBeUndefined();
    expect(rowTextOf(ungranted, scene.restId), "before: nor the REST API one").toBeUndefined();

    await grantUse(a, scene.pgId, { userIds: [v.userId] });
    await grantUse(a, scene.restId, { userIds: [v.userId] });
    const answer = await listDatasourcesRaw(v.request, a.orgId);

    expectAnswer(answer, ALLOWED, "the viewer's list");
    rowOf(answer, scene.pgId, "the viewer, PostgreSQL");
    rowOf(answer, scene.restId, "the viewer, REST API");
    expectNoSecrets(answer, scene.markers, "the viewer");
    expectManagerRows(await listDatasourcesRaw(a.request, a.orgId), scene, "after: the admin still");
  });

  test("SEC-R21b a viewer through a group gets the same withheld list", securityTestDetails("SEC-R21b"), async ({ page, apiUser, actor, echo }) => {
    const scene = await sceneWithSecrets(page, apiUser, actor, echo);
    const { a, v } = scene;
    const groupId = await createGroup(a.request, GROUP_NAME);
    await grantUse(a, scene.pgId, { groupIds: [groupId] });
    await grantUse(a, scene.restId, { groupIds: [groupId] });
    const outside = await listDatasourcesRaw(v.request, a.orgId);
    expectAnswer(outside, ALLOWED, "before: the outside member's list answers (not a denial)");
    expect(Array.isArray((outside.json as { data?: unknown }).data), "before: and it is a list").toBe(true);
    expect(rowTextOf(outside, scene.pgId), "before: V is not in the group, the data source is not listed").toBeUndefined();
    expect(rowTextOf(outside, scene.restId), "before: nor the REST API one").toBeUndefined();

    await addGroupMember(a.request, groupId, v.userId, ORG_ROLES.MEMBER);
    const answer = await listDatasourcesRaw(v.request, a.orgId);

    expectAnswer(answer, ALLOWED, "the group member's list");
    rowOf(answer, scene.pgId, "the group member, PostgreSQL");
    rowOf(answer, scene.restId, "the group member, REST API");
    expectNoSecrets(answer, scene.markers, "the group member");
    expectManagerRows(await listDatasourcesRaw(a.request, a.orgId), scene, "the admin");
  });

  test("SEC-R21c the app's data source list withholds the same values, and a user of another workspace gets an empty list", securityTestDetails("SEC-R21c"), async ({ page, apiUser, actor, echo }) => {
    const scene = await sceneWithSecrets(page, apiUser, actor, echo);
    const { a, v, seeded } = scene;
    const outsider = await actor("outsider");
    expectManagerRows(await listAppDatasourcesRaw(a.request, seeded.appId), scene, "before: the admin's list of the app");
    const ungranted = await listAppDatasourcesRaw(v.request, seeded.appId);
    expectAnswer(ungranted, ALLOWED, "before: the member's list of the app answers");
    expect(rowTextOf(ungranted, scene.pgId), "before: without a grant it lists no data source").toBeUndefined();

    await grantUse(a, scene.pgId, { userIds: [v.userId] });
    await grantUse(a, scene.restId, { userIds: [v.userId] });
    const answer = await listAppDatasourcesRaw(v.request, seeded.appId);
    const outsiderCurrent = await listAppDatasourcesRaw(outsider.request, seeded.appId, API_ROUTE_PREFIXES.CURRENT);
    const outsiderV1 = await listAppDatasourcesRaw(outsider.request, seeded.appId, API_ROUTE_PREFIXES.V1);
    const unknownApp = await listAppDatasourcesRaw(v.request, UNKNOWN_APP_ID);

    expectAnswer(answer, ALLOWED, "the viewer's list of the app");
    rowOf(answer, scene.pgId, "the viewer's list of the app, PostgreSQL");
    rowOf(answer, scene.restId, "the viewer's list of the app, REST API");
    expectNoSecrets(answer, scene.markers, "the viewer's list of the app");
    // A signed-in non-member gets an empty list, not a denial (a 401 logged the user out of the web client), on both mounts.
    for (const [mount, answerOf] of [["/api", outsiderCurrent], ["/api/v1", outsiderV1]] as const) {
      expectAnswer(answerOf, ALLOWED, `the list of an app of another workspace on ${mount} answers, not a denial`);
      // The RAW `data`: a missing, null or object-valued one is not "an empty list" (`listedRows` would read it as one).
      expect((answerOf.json as { data?: unknown } | undefined)?.data, `the non-member's list on ${mount} is an empty array`).toEqual([]);
      expect(rowTextOf(answerOf, scene.pgId), `${mount}: the PostgreSQL data source is not listed`).toBeUndefined();
      expect(rowTextOf(answerOf, scene.restId), `${mount}: nor the REST API one`).toBeUndefined();
      expectNoSecrets(answerOf, scene.markers, `the outsider's list of the app on ${mount}`);
      expect(answerOf.body.includes(POSTGRES_NAME), `${mount}: no data source name`).toBe(false);
      expect(answerOf.body.includes(scene.pgId), `${mount}: no data source id`).toBe(false);
    }
    expectAnswer(unknownApp, API_ERRORS.NO_RESOURCE_FOUND, "an unknown app id is still not found");
  });

  test("SEC-R21d the app still opens and its query still runs for the viewer, and the stored data source is unchanged", securityTestDetails("SEC-R21d"), async ({ page, apiUser, actor, echo }) => {
    const scene = await sceneWithSecrets(page, apiUser, actor, echo);
    const { a, v, seeded } = scene;
    await grantUse(a, scene.pgId, { userIds: [v.userId] });
    await grantApp(a, seeded.appId, v, APP_ROLES.VIEWER);
    const viewerList = await listDatasourcesRaw(v.request, a.orgId);
    expectAnswer(viewerList, ALLOWED, "setup: the viewer's list answers");
    rowOf(viewerList, scene.pgId, "setup: the viewer's list holds the PostgreSQL data source, so the sanitising ran on it");
    expectNoSecrets(viewerList, scene.markers, "setup: the viewer's list holds no secret");
    expect(await viewAppRaw(v.request, seeded.appId), "the viewer reads the published app").toEqual(ALLOWED);

    const run = await executeAppQueryRaw(v.request, { applicationId: seeded.appId, queryId: seeded.queryId, viewMode: true });
    const view = new AppViewPage(v.session.page);
    const queryStatus = await view.openAndAwaitQuery(seeded.appId);
    const read = await datasourceDetailRaw(v.request, scene.pgId);

    expectAnswer(run, ALLOWED, "the viewer's run of the query, on the pool built from the stored config");
    expect(run.body, "with the rows").toContain(PRODUCTS.FIRST_NAME);
    expect(queryStatus, "the published view's own query call").toBe(ALLOWED.status);
    await expect(view.buttonByTestId(SEEDED_BUTTON_TEST_ID), "the app renders for the viewer").toHaveText(SEEDED_BUTTON_TEXT);
    expectAnswer(read, API_ERRORS.NOT_AUTHORIZED, "the viewer still cannot read the data source itself (MANAGE)");
    expectNoSecrets(read, scene.markers, "the viewer's read denial");
    const stored = await datasourceDetailRaw(a.request, scene.pgId);
    expect(stored.body.includes(scene.markers.extParam), "after the viewer's lists: the stored extra parameter is unchanged").toBe(true);
    expect((await datasourceDetailRaw(a.request, scene.restId)).body.includes(scene.markers.header), "and the stored REST header").toBe(true);
  });

  test("SEC-R21e a viewer's list withholds every entry of a node-service plugin data source", securityTestDetails("SEC-R21e", [TAGS.NODE_SERVICE]), async ({ page, apiUser, actor, echo }) => {
    const a = await adminOfApiUser(page.request, apiUser);
    const markers = secretMarkers();
    const v = await memberOf(a, actor, "viewer");
    const pluginId = await createNodePluginDatasource(a.request, {
      orgId: a.orgId,
      name: PLUGIN_NAME,
      recorded: recordedPluginDatasource(PLUGIN_ID),
      config: { endpoint: `${echo.url}/${markers.pluginEndpoint}${PLUGIN_ENDPOINT_PATH}` },
    });
    expect(rowOf(await listDatasourcesRaw(a.request, a.orgId), pluginId, "before: the admin").includes(markers.pluginEndpoint), "before: the admin's row holds the endpoint").toBe(true);

    await grantUse(a, pluginId, { userIds: [v.userId] });
    const answer = await listDatasourcesRaw(v.request, a.orgId);

    expectAnswer(answer, ALLOWED, "the viewer's list");
    rowOf(answer, pluginId, "the viewer, plugin data source");
    expect(answer.body.includes(markers.pluginEndpoint), "no entry of the plugin's config").toBe(false);
    // The recorded GitLab config also holds `token`, `authConfigType` and `sslCertVerificationType`: the whole map is withheld
    // (`JsDatasourceConnectionConfig.withoutManagerOnlyValues`), not only the endpoint.
    expect(configOfRow(rowOfDatasource(answer, pluginId)), "the viewer's row carries an empty datasourceConfig map").toEqual({});
  });

  test("SEC-R21f a viewer's list of a Snowflake data source keeps its authentication mode and withholds its warehouse, role, schema and key", securityTestDetails("SEC-R21f"), async ({ page, apiUser, actor }) => {
    const a = await adminOfApiUser(page.request, apiUser);
    const markers = secretMarkers();
    const key = generateRsaPrivateKeyPem();
    const created = await createDatasourceRaw(
      a.request,
      snowflakeDatasourceBody({
        orgId: a.orgId,
        name: SNOWFLAKE_NAME,
        config: { host: SNOWFLAKE_ACCOUNT, database: SNOWFLAKE_DATABASE, username: SNOWFLAKE_USER, authType: SNOWFLAKE_AUTH_TYPES.KEY_PAIR, privateKey: key, extParams: SNOWFLAKE_EXT_PARAMS(markers) },
      }),
    );
    expectAnswer(created, CREATED, "setup: the key-pair data source is saved (the checks need no Snowflake account)");
    const snowflakeId = (created.json as { data: { id: string } }).data.id;
    const v = await memberOf(a, actor, "viewer");
    const managerList = await listDatasourcesRaw(a.request, a.orgId);
    const managerRow = rowOf(managerList, snowflakeId, "before: the admin");
    const storedParams = (configOfRow(rowOfDatasource(managerList, snowflakeId))?.extParams ?? {}) as Record<string, unknown>;
    for (const [member, value] of Object.entries(SNOWFLAKE_EXT_PARAMS(markers))) {
      expect(storedParams[member] === value, `before: the admin's row stores extParams.${member}`).toBe(true);
    }
    expect(managerRow.includes(SNOWFLAKE_AUTH_TYPES.KEY_PAIR), "before: and the mode").toBe(true);

    await grantUse(a, snowflakeId, { userIds: [v.userId] });
    const answer = await listDatasourcesRaw(v.request, a.orgId);

    expectAnswer(answer, ALLOWED, "the viewer's list");
    const row = rowOf(answer, snowflakeId, "the viewer");
    expect(row.includes(SNOWFLAKE_AUTH_TYPES.KEY_PAIR), "the mode survives: the answer still tells how the data source logs in").toBe(true);
    // One check per stored member (each has its own value), so losing one is named.
    for (const [member, value] of Object.entries(SNOWFLAKE_EXT_PARAMS(markers))) {
      expect(answer.body.includes(value), `no extParams.${member} in the viewer's answer`).toBe(false);
    }
    expect(answer.body.includes(pemBodyProbe(key)), "no key text").toBe(false);
    expect(managerRow.includes(pemBodyProbe(key)), "the manager's row has no key text either (the key is never returned)").toBe(false);
  });
});
