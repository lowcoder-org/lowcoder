import type { Page } from "@playwright/test";
import {
  createPostgresDatasource,
  datasourceDetailRaw,
  datasourceInfoRaw,
  executeAppQueryRaw,
  grantDatasourcePermission,
  listDatasourcesRaw,
  type RawAnswer,
  type RegisteredUser,
} from "../../src/api/client";
import {
  API_ERRORS,
  API_OK,
  API_ROUTE_PREFIXES,
  APP_ROLES,
  DATASOURCE_INFO_CONNECTION_KEYS,
  DATASOURCE_INFO_ENTRY_KEYS,
  DATASOURCE_INFO_TARGET_KEYS,
  POSTGRES,
  type ApiRoutePrefix,
} from "../../src/constants";
import { postgresSecretExtParams, rowOfDatasource, secretMarkers, type SecretMarkers } from "../../src/datasource/secret-config";
import { expect, test } from "../../src/fixtures";
import { postgresConnection } from "../../src/postgres";
import { adminOfApiUser, seedPrivateApp, type ApiUserAsOwner, type SeededApp } from "../../src/security/actors";
import { expectAnswer } from "../../src/security/assertions";
import { securityTestDetails } from "../../src/security/quarantine";
import { memberOf } from "../../src/security/scene";

/**
 * `GET /api/datasources/info` and `GET /api/v1/datasources/info` (`DatasourceController.info`, `DatasourceApiServiceImpl.info`,
 * `ClientBasedConnectionPool.info`): the pool statistics of ONE data source, for a visitor who may MANAGE it. A is the `apiUser`
 * (admin of workspace OA); its PostgreSQL data source has a secret extra parameter and a pool, which the app's query makes.
 * Both route families are asked (`API_ROUTE_PREFIXES`): the controller maps both.
 *
 * Limits: the entries of the answer name no data source, so what one entry belongs to is not asserted; the pool's `datasource` map
 * of a PostgreSQL data source may be empty (the allow-list holds the properties `db`, `schema`, `warehouse` and `role`, which the
 * Snowflake connector sets), so these tests assert that nothing outside the allow-list is there, not that something is. The
 * "no secret" half of the allow-list is therefore shown against the extra parameter and the password the pool was built with.
 */

const ALLOWED = { status: 200, code: API_OK } as const;
const PREFIXES: readonly ApiRoutePrefix[] = [API_ROUTE_PREFIXES.CURRENT, API_ROUTE_PREFIXES.V1];
const DATASOURCE_NAME = "e2e-sec-info-ds";
/** A data source gid that names nothing: a UUID has a hyphen, so the controller looks it up as a gid and finds none. */
const UNKNOWN_GID = "00000000-0000-4000-8000-0000e2e0d5c1";
const BLANK_ID = "   ";
const EMPTY_ID = "";

interface PoolEntry {
  connections: Record<string, unknown>;
  datasource: Record<string, unknown>;
}

interface InfoScene {
  a: ApiUserAsOwner;
  seeded: SeededApp;
  markers: SecretMarkers;
}

/** A's PostgreSQL data source with a secret extra parameter, its app, and one run of the app's query, which creates the pool. */
async function sceneWithPool(page: Page, apiUser: RegisteredUser): Promise<InfoScene> {
  const a = await adminOfApiUser(page.request, apiUser);
  const markers = secretMarkers();
  const datasourceId = await createPostgresDatasource(a.request, {
    orgId: a.orgId,
    name: DATASOURCE_NAME,
    connection: postgresConnection(),
    extParams: postgresSecretExtParams(markers),
  });
  const seeded = await seedPrivateApp(a, { datasourceId });
  const run = await executeAppQueryRaw(a.request, { applicationId: seeded.appId, queryId: seeded.queryId, viewMode: true });
  expectAnswer(run, ALLOWED, "setup: the owner runs the app's query, which opens the data source's pool");
  return { a, seeded, markers };
}

function entriesOf(answer: RawAnswer): PoolEntry[] {
  const data = (answer.json as { data?: unknown } | undefined)?.data;
  return Array.isArray(data) ? (data as PoolEntry[]) : [];
}

/** Polls until A's info call lists at least one pool (the pool is cached when the query's connection is made). */
async function expectPoolListed(a: ApiUserAsOwner, datasourceId: string, prefix: ApiRoutePrefix): Promise<RawAnswer> {
  await expect.poll(async () => entriesOf(await datasourceInfoRaw(a.request, datasourceId, prefix)).length, `${prefix}: the manager sees the pool`).toBeGreaterThanOrEqual(1);
  return datasourceInfoRaw(a.request, datasourceId, prefix);
}

test.describe("security: the data source pool info route", () => {
  test("SEC-C24a a signed-in user of another workspace cannot read the pool info of a data source", securityTestDetails("SEC-C24a"), async ({ page, apiUser, actor }) => {
    const { a, seeded } = await sceneWithPool(page, apiUser);
    const outsider = await actor("outsider");
    for (const prefix of PREFIXES) {
      expectAnswer(await expectPoolListed(a, seeded.datasourceId, prefix), ALLOWED, `before: the owner reads the info (${prefix})`);
    }

    for (const prefix of PREFIXES) {
      const answer = await datasourceInfoRaw(outsider.request, seeded.datasourceId, prefix);

      expectAnswer(answer, API_ERRORS.NOT_AUTHORIZED, `the outsider's info call (${prefix})`);
      expect(answer.body, `no pool counter in the denial (${prefix})`).not.toContain("connections");
    }
  });

  test("SEC-C24b an anonymous caller cannot read the pool info of a data source", securityTestDetails("SEC-C24b"), async ({ page, apiUser, newUserSession }) => {
    const { a, seeded } = await sceneWithPool(page, apiUser);
    const anonymous = (await newUserSession()).page.request;
    for (const prefix of PREFIXES) {
      expectAnswer(await expectPoolListed(a, seeded.datasourceId, prefix), ALLOWED, `before: the owner reads the info (${prefix})`);
    }

    for (const prefix of PREFIXES) {
      const answer = await datasourceInfoRaw(anonymous, seeded.datasourceId, prefix);

      expectAnswer(answer, API_ERRORS.UNAUTHENTICATED, `the anonymous info call (${prefix})`);
      expect(answer.body, `no body at all (${prefix})`).toBe("");
    }
  });

  test("SEC-R20a a plain member and a member who may only use the data source get no pool info", securityTestDetails("SEC-R20a"), async ({ page, apiUser, actor }) => {
    const { a, seeded } = await sceneWithPool(page, apiUser);
    const m = await memberOf(a, actor, "member");
    for (const prefix of PREFIXES) {
      expectAnswer(await expectPoolListed(a, seeded.datasourceId, prefix), ALLOWED, `before: the owner reads the info (${prefix})`);
    }

    for (const prefix of PREFIXES) {
      expectAnswer(await datasourceInfoRaw(m.request, seeded.datasourceId, prefix), API_ERRORS.NOT_AUTHORIZED, `the member without a grant (${prefix})`);
    }
    expect(rowOfDatasource(await listDatasourcesRaw(m.request, a.orgId), seeded.datasourceId), "before: the member cannot list (USE) the data source").toBeUndefined();
    await grantDatasourcePermission(a.request, seeded.datasourceId, { role: APP_ROLES.VIEWER, userIds: [m.userId] });
    // The grant took effect: the member now lists the data source (USE), so the denial below is the route's MANAGE check, not a grant that did nothing.
    expect(rowOfDatasource(await listDatasourcesRaw(m.request, a.orgId), seeded.datasourceId), "after: the member may USE the data source (it is listed)").toBeDefined();
    for (const prefix of PREFIXES) {
      const answer = await datasourceInfoRaw(m.request, seeded.datasourceId, prefix);

      expectAnswer(answer, API_ERRORS.NOT_AUTHORIZED, `the member who may only USE the data source (${prefix}): the route needs MANAGE`);
      expect(answer.body, `no pool counter in the denial (${prefix})`).not.toContain("connections");
    }
  });

  test("SEC-R20b+ a member granted the owner role of the data source reads its pool info", securityTestDetails("SEC-R20b+"), async ({ page, apiUser, actor }) => {
    const { a, seeded } = await sceneWithPool(page, apiUser);
    const m = await memberOf(a, actor, "owner");
    expectAnswer(await datasourceInfoRaw(m.request, seeded.datasourceId), API_ERRORS.NOT_AUTHORIZED, "before: the member is denied");

    await grantDatasourcePermission(a.request, seeded.datasourceId, { role: APP_ROLES.OWNER, userIds: [m.userId] });

    for (const prefix of PREFIXES) {
      const answer = await datasourceInfoRaw(m.request, seeded.datasourceId, prefix);

      expectAnswer(answer, ALLOWED, `after: the new manager's info call (${prefix})`);
      expect(entriesOf(answer).length, `and it lists the pool (${prefix})`).toBeGreaterThanOrEqual(1);
    }
  });

  test("SEC-R20c a missing or blank datasourceId is refused, and an unknown gid is a denial", securityTestDetails("SEC-R20c"), async ({ page, apiUser, actor }) => {
    const { a, seeded } = await sceneWithPool(page, apiUser);
    const m = await memberOf(a, actor, "member");
    for (const prefix of PREFIXES) {
      expectAnswer(await expectPoolListed(a, seeded.datasourceId, prefix), ALLOWED, `before: the owner reads the info of its data source (${prefix})`);
    }

    for (const prefix of PREFIXES) {
      for (const [what, id] of [["no parameter", undefined], ["an empty value", EMPTY_ID], ["a blank value", BLANK_ID]] as const) {
        const answer = await datasourceInfoRaw(a.request, id, prefix);

        expectAnswer(answer, API_ERRORS.INVALID_PARAMETER, `the admin's call with ${what} (${prefix}): no listing of every pool`);
        expect(answer.body, `${what}: no pool in the answer (${prefix})`).not.toContain("connections");
      }
      expectAnswer(await datasourceInfoRaw(m.request, undefined, prefix), API_ERRORS.INVALID_PARAMETER, `a member's call without a parameter (${prefix}) is the same refusal`);
      expectAnswer(await datasourceInfoRaw(a.request, UNKNOWN_GID, prefix), API_ERRORS.NOT_AUTHORIZED, `the admin's call with a gid that names no data source (${prefix}): a denial, not "not found"`);
      expectAnswer(await datasourceInfoRaw(m.request, UNKNOWN_GID, prefix), API_ERRORS.NOT_AUTHORIZED, `and the member's (${prefix}): the two cannot be told apart`);
    }
  });

  test("SEC-R20d the manager's pool info holds the counters and the allow-listed targets only", securityTestDetails("SEC-R20d"), async ({ page, apiUser }) => {
    const { a, seeded, markers } = await sceneWithPool(page, apiUser);
    const detail = await datasourceDetailRaw(a.request, seeded.datasourceId);
    const gid = (detail.json as { data?: { gid?: string } }).data?.gid;
    expect(gid, "setup: the data source has a gid, the second id the route takes").toBeTruthy();
    expect(detail.body, "setup: the stored data source holds the extra parameter, so it is there to leak").toContain(markers.extParam);

    for (const prefix of PREFIXES) {
      for (const [how, id] of [["by id", seeded.datasourceId], ["by gid", gid as string]] as const) {
        const answer = id === seeded.datasourceId ? await expectPoolListed(a, id, prefix) : await datasourceInfoRaw(a.request, id, prefix);

        expectAnswer(answer, ALLOWED, `the manager's info call ${how} (${prefix})`);
        const entries = entriesOf(answer);
        expect(entries.length, `${how}: at least the pool of the query (${prefix})`).toBeGreaterThanOrEqual(1);
        for (const entry of entries) {
          expect(Object.keys(entry).sort(), `${how}: an entry has exactly the counters and the target (${prefix})`).toEqual([...DATASOURCE_INFO_ENTRY_KEYS].sort());
          expect(Object.keys(entry.connections).sort(), `${how}: the four counters (${prefix})`).toEqual([...DATASOURCE_INFO_CONNECTION_KEYS].sort());
          expect(Object.values(entry.connections).every((count) => typeof count === "number"), `${how}: each counter is a number (${prefix})`).toBe(true);
          expect(Object.keys(entry.datasource).filter((key) => !(DATASOURCE_INFO_TARGET_KEYS as readonly string[]).includes(key)), `${how}: no property outside db, schema, warehouse and role (${prefix})`).toEqual([]);
        }
        // Booleans, so a failure names the check and never prints the answer or the searched secret.
        expect(answer.body.includes(markers.extParam), `${how}: the extra parameter's value is not in the answer (${prefix})`).toBe(false);
        expect(answer.body.includes(POSTGRES.PASSWORD), `${how}: the password is not in the answer (${prefix})`).toBe(false);
        expect(/password/i.test(answer.body), `${how}: no password member of any name (${prefix})`).toBe(false);
        expect(answer.body.includes("healthCheck"), `${how}: no health-check properties (${prefix})`).toBe(false);
      }
    }
  });
});
