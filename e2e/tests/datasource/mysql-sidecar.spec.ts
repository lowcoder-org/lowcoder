import { API_OK, TAGS } from "../../src/constants";
import { createApp, createMysqlDatasource, executeAppQueryRaw } from "../../src/api/client";
import { mysqlConnection } from "../../src/datasource/mysql";
import { appDsl, mysqlQuery } from "../../src/dsl/builders";
import { expect, test } from "../../src/fixtures";

/** The seeded row of fixtures/mysql/init.sql; the CAST columns are the server's own text of the two big values. */
const MYSQL_BIG_SQL =
  "SELECT signed_big, unsigned_big, small, CAST(signed_big AS CHAR) AS signed_text, CAST(unsigned_big AS CHAR) AS unsigned_text FROM big_numbers WHERE id = 1";
const SIGNED_BIG = "952445855351957304";
const UNSIGNED_BIG = "18446744073709551615";
const SMALL = 42;

test(
  "a MySQL BIGINT and BIGINT UNSIGNED beyond 2^53 reach the app exactly",
  { tag: [TAGS.SQL_SIDECAR] },
  async ({ page, apiUser }) => {
    const name = `e2e-mysql-${Date.now()}`;
    const datasourceId = await createMysqlDatasource(page.request, { orgId: apiUser.orgId, name, connection: mysqlConnection() });
    const { appId } = await createApp(page.request, {
      orgId: apiUser.orgId,
      name,
      dsl: appDsl([], { queries: [mysqlQuery({ id: "q1", name: "q", datasourceId, sql: MYSQL_BIG_SQL, trigger: "manual" })] }),
    });

    const answer = await executeAppQueryRaw(page.request, { applicationId: appId, queryId: "q1", viewMode: false });
    expect(answer.status, "the query is answered").toBe(200);
    expect(answer.code, `the query succeeds: ${answer.body}`).toBe(API_OK);
    const row = (answer.json as { data: Record<string, unknown>[] }).data[0];
    expect(row?.signed_text, "text control signed").toBe(SIGNED_BIG);
    expect(row?.unsigned_text, "text control unsigned").toBe(UNSIGNED_BIG);
    expect(answer.body, "safe value stays a number").toContain(`"small":${SMALL}`);

    expect(answer.body, "signed_big is an exact JSON string").toContain(`"signed_big":"${SIGNED_BIG}"`);
    expect(answer.body, "unsigned_big is an exact JSON string").toContain(`"unsigned_big":"${UNSIGNED_BIG}"`);
  },
);
