import type { Page, TestInfo } from "@playwright/test";
import { datasourceDetailRaw } from "../../src/api/client";
import { API_OK, API_PATHS, datasourcePath } from "../../src/constants";
import { watchRequests } from "../../src/datasource/request-watch";
import { secretMarkers } from "../../src/datasource/secret-config";
import { expect, test } from "../../src/fixtures";
import { DatasourcePage } from "../../src/pages/DatasourcePage";
import { echoBaseUrl } from "../../src/security/echo";
import { expectAnswer } from "../../src/security/assertions";

/**
 * The GraphQL data source form with basic authentication (D19). The GraphQL connector reads the user name and the password from the
 * nested `authConfig` of its data source (server: `GraphQLDatasourceConfig.authConfig`, a `BasicAuthConfig`, whose `mergeWithUpdatedConfig`
 * keeps the stored password when an update carries none); the form (`client/packages/lowcoder/src/pages/datasource/form/useDatasourceForm.ts`,
 * `graphqlDatasourceForm.tsx`) therefore has to send both inside `authConfig`, as the REST API form does. The data source points at the
 * run's echo; nothing is sent to it.
 *
 * Limits: the stored password is never returned, so that an update keeps it is shown here by what the form sends (no password member) and
 * by the stored user name and type staying; that the server keeps the secret itself is covered by its own unit tests, NOT VERIFIED here.
 */

const GRAPHQL_TYPE = "graphql";
const NAME_PREFIX = "e2e-graphql-basic";
const AUTH_TYPE_LABEL = "Authentication Type";
const BASIC_OPTION = "Basic";
const BASIC_AUTH_TYPE = "BASIC_AUTH";
const BASIC_USER = "e2e-graphql-user";
const CREATED = { status: 201, code: API_OK } as const;
const UPDATED = { status: 200, code: API_OK } as const;
const READ_OK = { status: 200, code: API_OK } as const;

interface StoredAuthConfig {
  type: string;
  username?: string;
  password?: unknown;
}

/** The auth config of the data source as a manager reads it, and the whole answer text (searched for the password as a boolean). */
async function storedAuth(page: Page, datasourceId: string): Promise<{ authConfig: StoredAuthConfig; text: string }> {
  const answer = await datasourceDetailRaw(page.request, datasourceId);
  expectAnswer(answer, READ_OK, "the manager's read of the data source");
  const config = (answer.json as { data: { datasourceConfig: { authConfig: StoredAuthConfig } } }).data.datasourceConfig;
  return { authConfig: config.authConfig, text: answer.body };
}

/** Fills the GraphQL create form with basic authentication and saves it; returns the new id and the secret that was typed. */
async function createThroughForm(page: Page, testInfo: TestInfo): Promise<{ datasourceId: string; password: string }> {
  const password = secretMarkers().formData;
  const datasources = new DatasourcePage(page);
  await datasources.openNewForm(GRAPHQL_TYPE);
  await datasources.nameInput.fill(`${NAME_PREFIX}-w${testInfo.workerIndex}-${Date.now()}`);
  await datasources.urlInput.fill(`${echoBaseUrl(process.env)}/graphql`);
  await expect(datasources.field("username"), "before: no user name field while the authentication is None").toHaveCount(0);
  await datasources.chooseOption(AUTH_TYPE_LABEL, BASIC_OPTION);
  await datasources.field("username").fill(BASIC_USER);
  await datasources.field("password").fill(password);
  const creates = watchRequests(page, "POST", API_PATHS.DATASOURCES);
  const saved = await datasources.saveNew();
  creates.stop();
  expect({ status: saved.status, code: saved.code }, "the form's save").toEqual(CREATED);
  // The create request carries the typed password inside authConfig (as a boolean: a failure never prints the secret), so the redaction checks that follow have a password to redact.
  expect(creates.bodies(), "one create request was sent").toHaveLength(1);
  const sentAuth = (JSON.parse(creates.bodies()[0] ?? "{}") as { datasourceConfig?: { authConfig?: StoredAuthConfig } }).datasourceConfig?.authConfig;
  expect(sentAuth?.username === BASIC_USER, "the create request carries authConfig.username").toBe(true);
  expect(sentAuth?.password === password, "the create request carries authConfig.password equal to the typed marker").toBe(true);
  expect(saved.id, "the save answers the new id").toBeTruthy();
  return { datasourceId: saved.id as string, password };
}

test.describe("GraphQL data source form: basic authentication", () => {
  test("D19a the typed user name is stored in the auth config and the password is never returned", async ({ page, apiUser: _user }, testInfo) => {
    const { datasourceId, password } = await createThroughForm(page, testInfo);

    const stored = await storedAuth(page, datasourceId);

    expect(stored.authConfig.type, "the stored type").toBe(BASIC_AUTH_TYPE);
    expect(stored.authConfig.username, "the stored user name (the connector reads it from the auth config)").toBe(BASIC_USER);
    expect("password" in stored.authConfig, "no password member in the stored auth config").toBe(false);
    expect(stored.text.includes(password), "the read holds no password text").toBe(false);
  });

  test("D19b an unchanged edit keeps the user name and sends no password", async ({ page, apiUser: _user }, testInfo) => {
    const { datasourceId, password } = await createThroughForm(page, testInfo);
    const datasources = new DatasourcePage(page);
    await datasources.openEditForm(datasourceId);
    await expect(datasources.field("username"), "the edit form shows the stored user name").toHaveValue(BASIC_USER);
    await expect(datasources.field("password"), "and an empty password field").toHaveValue("");
    const updates: string[] = [];
    page.on("request", (request) => {
      if (request.method() === "PUT" && new URL(request.url()).pathname === datasourcePath(datasourceId)) {
        updates.push(request.postData() ?? "");
      }
    });

    const saved = await datasources.saveEdited(datasourceId);

    expect(saved, "the form's save").toEqual(UPDATED);
    expect(updates, "one update was sent").toHaveLength(1);
    const [body = ""] = updates;
    const sent = JSON.parse(body) as { datasourceConfig: { authConfig: StoredAuthConfig } };
    expect(sent.datasourceConfig.authConfig.username, "the update carries the user name").toBe(BASIC_USER);
    expect("password" in sent.datasourceConfig.authConfig, "and no password, so that the stored one is kept").toBe(false);
    expect(body.includes(password), "the request holds no password text").toBe(false);
    const stored = await storedAuth(page, datasourceId);
    expect(stored.authConfig.type, "after: the type is still basic").toBe(BASIC_AUTH_TYPE);
    expect(stored.authConfig.username, "after: the user name is kept").toBe(BASIC_USER);
  });
});
