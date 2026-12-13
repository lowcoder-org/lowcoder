import type { Page, TestInfo } from "@playwright/test";
import { createDatasourceRaw, datasourceDetailRaw } from "../../src/api/client";
import { API_OK, API_PATHS, SNOWFLAKE_AUTH_TYPES, datasourcePath } from "../../src/constants";
import { captureConsole } from "../../src/datasource/console-capture";
import { secretMarkers } from "../../src/datasource/secret-config";
import { SNOWFLAKE_FORM_LABELS, generateEncryptedRsaPrivateKeyPem, snowflakeDatasourceBody } from "../../src/datasource/snowflake";
import { expect, test } from "../../src/fixtures";
import { DatasourcePage } from "../../src/pages/DatasourcePage";
import { expectAnswer } from "../../src/security/assertions";
import { echoBaseUrl } from "../../src/security/echo";

/**
 * What the data source forms send and show when a secret field is edited, left blank, or the form is invalid (D20-D24; client:
 * `pages/datasource/form/useDatasourceForm.ts`, `storedAuthPassword.ts`, `graphqlDatasourceForm.tsx`, `httpDatasourceForm.tsx`,
 * `snowflakeDatasourceForm.tsx`). The server keeps a stored password only for an ABSENT entry, never for a blank string, so the
 * form must not send a blank one; an existing data source saved without a password has none to keep, so switching it to basic
 * authentication needs one; the registered fields are all an update sends, so the stored `body` of an API-created data source
 * needs a registered field; a rejected validation must not reach the console with the typed values.
 *
 * Limits: the stored password and key never come back from the server, so "kept" is shown by what the form sends (no password member)
 * and by the stored non-secret fields, not by a connection with the secret.
 */

const GRAPHQL_TYPE = "graphql";
const REST_API_TYPE = "restApi";
const POSTGRES_TYPE = "postgres";
const NAME_PREFIX = "e2e-form-edit";
const AUTH_TYPE_LABEL = "Authentication Type";
const BASIC_OPTION = "Basic";
const BASIC_USER = "e2e-edit-user";
const CREATED = { status: 201, code: API_OK } as const;
const UPDATED = { status: 200, code: API_OK } as const;
const READ_OK = { status: 200, code: API_OK } as const;
const PASSWORD_REQUIRED = "Please Enter Your Password";
const NO_CONNECTION_MESSAGE = "Failed to Connect to Server, Please Check Your Network";
const STORED_BODY = '{"query":"e2e-stored-body-marker"}';
const RENAMED_SUFFIX = "-renamed";
const SNOWFLAKE_PASSPHRASE = "e2e passphrase for the stored key";
const NEW_PASSPHRASE = "a different passphrase";
const PASSPHRASE_NEEDS_KEY = "Enter the new private key as well: the stored passphrase belongs to the stored key.";
/** How long the tests wait for a request that must NOT be sent (the validation message is already shown by then). */
const NO_REQUEST_WINDOW_MS = 1_000;
const HTML_PROXY_PAGE = "<html><body>502 from a proxy</body></html>";

const nameOf = (testInfo: TestInfo, tag: string): string => `${NAME_PREFIX}-${tag}-w${testInfo.workerIndex}-${Date.now()}`;

/** Records the bodies of the `PUT /api/datasources/<id>` requests the page sends from now on. */
function recordUpdates(page: Page, datasourceId: string): string[] {
  const updates: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "PUT" && new URL(request.url()).pathname === datasourcePath(datasourceId)) {
      updates.push(request.postData() ?? "");
    }
  });
  return updates;
}

/** Creates a GraphQL data source through the form, with basic authentication or none, and returns its id. */
async function createGraphql(page: Page, name: string, basicPassword?: string): Promise<string> {
  const datasources = new DatasourcePage(page);
  await datasources.openNewForm(GRAPHQL_TYPE);
  await datasources.nameInput.fill(name);
  await datasources.urlInput.fill(`${echoBaseUrl(process.env)}/graphql`);
  if (basicPassword !== undefined) {
    await datasources.chooseOption(AUTH_TYPE_LABEL, BASIC_OPTION);
    await datasources.field("username").fill(BASIC_USER);
    await datasources.field("password").fill(basicPassword);
  }
  const saved = await datasources.saveNew();
  expect({ status: saved.status, code: saved.code }, "the form's create").toEqual(CREATED);
  return saved.id as string;
}

test.describe("data source forms: edits of secret fields", () => {
  test("D20a a replacement password that is erased again is not sent as a blank string", async ({ page, apiUser: _user }, testInfo) => {
    const datasourceId = await createGraphql(page, nameOf(testInfo, "blank"), secretMarkers().formData);
    const datasources = new DatasourcePage(page);
    await datasources.openEditForm(datasourceId);
    await datasources.field("password").fill("typed-then-erased");
    await datasources.field("password").fill("");
    const updates = recordUpdates(page, datasourceId);

    const saved = await datasources.saveEdited(datasourceId);

    expect(saved, "the form's save").toEqual(UPDATED);
    expect(updates, "one update was sent").toHaveLength(1);
    const sent = JSON.parse(updates[0] ?? "{}") as { datasourceConfig: { authConfig: Record<string, unknown> } };
    expect(sent.datasourceConfig.authConfig.username, "the update carries the user name").toBe(BASIC_USER);
    expect("password" in sent.datasourceConfig.authConfig, "and no password member (a blank string would replace the stored password)").toBe(false);
  });

  test("D20b a data source saved without authentication needs a password when it is switched to basic", async ({ page, apiUser: _user }, testInfo) => {
    const datasourceId = await createGraphql(page, nameOf(testInfo, "switch"));
    const datasources = new DatasourcePage(page);
    await datasources.openEditForm(datasourceId);
    await datasources.chooseOption(AUTH_TYPE_LABEL, BASIC_OPTION);
    await datasources.field("username").fill(BASIC_USER);
    const updates = recordUpdates(page, datasourceId);

    await datasources.saveButton.click();

    await expect(datasources.formErrors.filter({ hasText: PASSWORD_REQUIRED }), "the password is required: nothing is stored to keep").toBeVisible();
    await page.waitForTimeout(NO_REQUEST_WINDOW_MS);
    expect(updates, "no update was sent").toHaveLength(0);
  });

  test("D21 renaming an API-created data source keeps its stored body", async ({ page, apiUser }, testInfo) => {
    const name = nameOf(testInfo, "body");
    const created = await createDatasourceRaw(page.request, {
      name,
      type: REST_API_TYPE,
      organizationId: apiUser.orgId,
      datasourceConfig: {
        url: `${echoBaseUrl(process.env)}/rest`,
        headers: [],
        params: [],
        body: STORED_BODY,
        bodyFormData: [],
        authConfig: { type: "NO_AUTH" },
      },
    });
    expectAnswer(created, CREATED, "the API create");
    const datasourceId = (created.json as { data: { id: string } }).data.id;
    const datasources = new DatasourcePage(page);
    await datasources.openEditForm(datasourceId);
    await datasources.nameInput.fill(`${name}${RENAMED_SUFFIX}`);

    const saved = await datasources.saveEdited(datasourceId);

    expect(saved, "the form's save").toEqual(UPDATED);
    const read = await datasourceDetailRaw(page.request, datasourceId);
    expectAnswer(read, READ_OK, "the manager's read");
    const stored = (read.json as { data: { name: string; datasourceConfig: { body?: string } } }).data;
    expect(stored.name, "the name changed").toBe(`${name}${RENAMED_SUFFIX}`);
    expect(stored.datasourceConfig.body, "the stored body survived the edit").toBe(STORED_BODY);
  });

  test("D22 a new passphrase without a new private key is refused by the form", async ({ page, apiUser }, testInfo) => {
    const created = await createDatasourceRaw(
      page.request,
      snowflakeDatasourceBody({
        orgId: apiUser.orgId,
        name: nameOf(testInfo, "sf"),
        config: {
          host: "e2e-account",
          database: "E2E_DB",
          username: "E2E_USER",
          authType: SNOWFLAKE_AUTH_TYPES.KEY_PAIR,
          privateKey: generateEncryptedRsaPrivateKeyPem(SNOWFLAKE_PASSPHRASE),
          privateKeyPassphrase: SNOWFLAKE_PASSPHRASE,
        },
      }),
    );
    expectAnswer(created, CREATED, "the API create");
    const datasourceId = (created.json as { data: { id: string } }).data.id;
    const datasources = new DatasourcePage(page);
    await datasources.openEditForm(datasourceId);
    await datasources.field("privateKeyPassphrase").fill(NEW_PASSPHRASE);
    const updates = recordUpdates(page, datasourceId);

    await datasources.saveButton.click();

    await expect(datasources.formErrors.filter({ hasText: PASSPHRASE_NEEDS_KEY }), "the form asks for the key too").toBeVisible();
    await page.waitForTimeout(NO_REQUEST_WINDOW_MS);
    expect(updates, "no update was sent").toHaveLength(0);
    expect(SNOWFLAKE_FORM_LABELS.PRIVATE_KEY_REQUIRED, "control: the key field's own message is another text").not.toBe(PASSPHRASE_NEEDS_KEY);
  });

  test("D23 a rejected validation leaves the typed password out of the console", async ({ page, apiUser: _user }) => {
    const secret = secretMarkers().formData;
    const capture = captureConsole(page);
    const datasources = new DatasourcePage(page);
    await datasources.openNewForm(GRAPHQL_TYPE);
    await datasources.urlInput.fill(`${echoBaseUrl(process.env)}/graphql`);
    await datasources.chooseOption(AUTH_TYPE_LABEL, BASIC_OPTION);
    await datasources.field("username").fill(BASIC_USER);
    await datasources.field("password").fill(secret);
    const creates: string[] = [];
    page.on("request", (request) => {
      if (request.method() === "POST" && new URL(request.url()).pathname === API_PATHS.DATASOURCES) {
        creates.push(request.postData() ?? "");
      }
    });

    await datasources.saveButton.click();

    await expect(datasources.formErrors.first(), "control: the form refused the empty name").toBeVisible();
    await page.waitForTimeout(NO_REQUEST_WINDOW_MS);
    expect(creates, "control: no create was sent").toHaveLength(0);
    expect(await capture.includes(secret), "no console message or uncaught error holds the typed password").toBe(false);
  });

  test("D24 a Test Connection answered by a proxy page shows the generic connection message, not an empty notice", async ({ page, apiUser: _user }, testInfo) => {
    const datasources = new DatasourcePage(page);
    await datasources.openNewForm(POSTGRES_TYPE);
    await datasources.nameInput.fill(nameOf(testInfo, "proxy"));
    await datasources.field("host").fill("e2e-form-host.invalid");
    await datasources.field("database").fill("e2e_form_db");
    await datasources.field("username").fill(BASIC_USER);
    await datasources.field("password").fill(secretMarkers().formData);
    await page.route(
      (url) => url.pathname === API_PATHS.DATASOURCE_TEST,
      (route) => route.fulfill({ status: 200, contentType: "text/html", body: HTML_PROXY_PAGE }),
    );

    await datasources.testConnectionButton.click();

    await expect(datasources.notices.filter({ hasText: NO_CONNECTION_MESSAGE }), "the localized fallback is shown").toBeVisible();
  });
});

