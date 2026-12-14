import { randomBytes } from "node:crypto";
import type { Page, TestInfo } from "@playwright/test";
import { apiRaw, createDatasourceRaw, datasourceDetailRaw, listDatasourcesRaw, testDatasourceRaw, type RegisteredUser } from "../../src/api/client";
import {
  API_ERRORS,
  API_OK,
  API_PATHS,
  SNOWFLAKE_AUTH_TYPES,
  datasourcePath,
} from "../../src/constants";
import { watchRequests } from "../../src/datasource/request-watch";
import { rowOfDatasource, rowOfName, successfulRows } from "../../src/datasource/secret-config";
import {
  CHINESE_LANGUAGE,
  NOT_A_KEY_TEXT,
  SNOWFLAKE_FORM_LABELS,
  SNOWFLAKE_KEY_MESSAGES,
  generateEncryptedRsaPrivateKeyPem,
  generateRsaPrivateKeyPem,
  pemBodyProbe,
  snowflakeDatasourceBody,
} from "../../src/datasource/snowflake";
import { expect, test } from "../../src/fixtures";
import { DatasourcePage } from "../../src/pages/DatasourcePage";
import { expectAnswer } from "../../src/security/assertions";

/**
 * The Snowflake data source form with key-pair authentication (`client/packages/lowcoder/src/pages/datasource/form/snowflakeDatasourceForm.tsx`;
 * server: `SnowflakeDatasourceConfig`, `SnowflakeConnector.validateConfig`, `SnowflakePrivateKeys`). A key pair is generated for each
 * test and thrown away with it; no Snowflake account exists, so no connection is ever made: what the tests assert is what the server
 * decides without one (the checks on save and on "Test Connection": a missing user name, a key that does not parse, a missing
 * passphrase), never a successful connection.
 *
 * Limits: a key that parses but is not registered for a Snowflake user fails only at login, which no test reaches; the private key and
 * its passphrase are looked for as text (a body line of the key, the passphrase) in the answers read here, not in the stored document.
 */

/** The query parameter the server resolves the language of its answers from (`CustomWebFluxConfiguration.localeContextResolver`). */
const LANGUAGE_QUERY_PARAMETER = "lang";
const CREATED = { status: 201, code: API_OK } as const;
const UPDATED = { status: 200, code: API_OK } as const;
const SNOWFLAKE_ACCOUNT = "e2e-account";
const SNOWFLAKE_DATABASE = "E2E_DB";
const SNOWFLAKE_USER = "E2E_USER";
const RENAMED_ACCOUNT = "e2e-account-renamed";
const ACCOUNT_PASSWORD = "e2e-snowflake-password";
const PASSPHRASE_BYTES = 6;
/** The placeholder of a secret field of an existing data source (`encryptedPlaceholder`, `query.encryptedServer` of `i18n/locales/en.ts`). */
const ENCRYPTED_PLACEHOLDER = "-------- Encrypted on the Server Side --------";
/** A member name or text the answers must not carry: the field names of the two secrets. */
const SECRET_MEMBER_NAMES = /private.?key|passphrase/i;
/** Whether `text` names a key or passphrase member: a boolean, so a failed check never prints the text (it may hold the key). */
const namesSecretMember = (text: string): boolean => SECRET_MEMBER_NAMES.test(text);

/** The row of a data source in the manager's list, read from a SUCCESSFUL list answer (a denial or a broken list throws, it never reads as "not listed"); `by` is the id or, for `name`, the exact name. */
async function listedRow(page: Page, orgId: string, by: { id: string } | { name: string }): Promise<unknown> {
  const answer = await listDatasourcesRaw(page.request, orgId);
  successfulRows(answer, "the manager's data source list");
  return "id" in by ? rowOfDatasource(answer, by.id) : rowOfName(answer, by.name);
}

const isCreate = (method: string, url: string): boolean => method === "POST" && new URL(url).pathname === API_PATHS.DATASOURCES;
const isTest = (method: string, url: string): boolean => method === "POST" && new URL(url).pathname === API_PATHS.DATASOURCE_TEST;

function datasourceName(testInfo: TestInfo, tag: string): string {
  return `e2e-sf-${tag}-w${testInfo.workerIndex}-${Date.now()}`;
}

/** A fresh passphrase with spaces in it (the server keeps a passphrase character for character). */
function newPassphrase(): string {
  return `e2e passphrase ${randomBytes(PASSPHRASE_BYTES).toString("hex")}`;
}

/** Seeds a key-pair data source through the API (the same save the form makes); returns its id. */
async function seedKeyPairDatasource(page: Page, apiUser: RegisteredUser, name: string, privateKey: string): Promise<string> {
  const created = await createDatasourceRaw(
    page.request,
    snowflakeDatasourceBody({
      orgId: apiUser.orgId,
      name,
      config: { host: SNOWFLAKE_ACCOUNT, database: SNOWFLAKE_DATABASE, username: SNOWFLAKE_USER, authType: SNOWFLAKE_AUTH_TYPES.KEY_PAIR, privateKey },
    }),
  );
  expectAnswer(created, CREATED, "setup: the key-pair data source is saved");
  return (created.json as { data: { id: string } }).data.id;
}

/** Seeds a password data source through the API; returns its id. */
async function seedPasswordDatasource(page: Page, apiUser: RegisteredUser, name: string): Promise<string> {
  const created = await createDatasourceRaw(
    page.request,
    snowflakeDatasourceBody({
      orgId: apiUser.orgId,
      name,
      config: { host: SNOWFLAKE_ACCOUNT, database: SNOWFLAKE_DATABASE, username: SNOWFLAKE_USER, authType: SNOWFLAKE_AUTH_TYPES.PASSWORD, password: ACCOUNT_PASSWORD },
    }),
  );
  expectAnswer(created, CREATED, "setup: the password data source is saved");
  return (created.json as { data: { id: string } }).data.id;
}

/** The data source's config as a manager reads it. */
async function storedConfig(page: Page, datasourceId: string): Promise<{ host: string; authType: string; text: string }> {
  const answer = await datasourceDetailRaw(page.request, datasourceId);
  expectAnswer(answer, { status: 200, code: API_OK }, "the manager's read of the data source");
  const config = (answer.json as { data: { datasourceConfig: { host: string; authType: string } } }).data.datasourceConfig;
  return { host: config.host, authType: config.authType, text: answer.body };
}

/** Opens the create form, fills the common fields and chooses the key-pair mode. */
async function openKeyPairForm(page: Page, name: string): Promise<DatasourcePage> {
  const datasources = new DatasourcePage(page);
  await datasources.openNewForm("snowflake");
  await datasources.fillSnowflakeCommon({ name, host: SNOWFLAKE_ACCOUNT, database: SNOWFLAKE_DATABASE, username: SNOWFLAKE_USER });
  await expect(datasources.field("privateKey"), "before: the password mode has no key field").toHaveCount(0);
  await expect(datasources.field("password"), "before: it has the password field").toBeVisible();
  await datasources.chooseOption(SNOWFLAKE_FORM_LABELS.AUTH_TYPE, SNOWFLAKE_FORM_LABELS.KEY_PAIR);
  await expect(datasources.field("privateKey"), "the key-pair mode shows the key field").toBeVisible();
  await expect(datasources.field("password"), "and no password field").toHaveCount(0);
  return datasources;
}

test.describe("Snowflake data source form: key-pair authentication", () => {
  test("D17a a data source saved with a pasted multi-line key is listed as KEY_PAIR and no answer carries the key or its passphrase", async ({ page, apiUser }, testInfo) => {
    const passphrase = newPassphrase();
    const encrypted = generateEncryptedRsaPrivateKeyPem(passphrase);
    expect(encrypted.split("\n").length, "setup: the pasted key spans several lines").toBeGreaterThan(3);
    const name = datasourceName(testInfo, "create");
    const datasources = await openKeyPairForm(page, name);
    await datasources.field("privateKey").fill(encrypted);
    await datasources.field("privateKeyPassphrase").fill(passphrase);
    const createAnswer = page.waitForResponse((response) => isCreate(response.request().method(), response.url()));

    const saved = await datasources.saveNew();

    expect(saved, "the form's create").toMatchObject(CREATED);
    expect(saved.id, "with an id").toBeTruthy();
    const created = await (await createAnswer).text();
    expect(namesSecretMember(created), "the create answer names no key or passphrase member").toBe(false);
    expect(created.includes(pemBodyProbe(encrypted)), "the create answer holds no key text").toBe(false);
    expect(created.includes(passphrase), "the create answer holds no passphrase").toBe(false);
    const row = await listedRow(page, apiUser.orgId, { id: saved.id as string });
    expect(row, "the data source is listed").toBeDefined();
    const listed = JSON.stringify(row);
    expect(listed.includes(SNOWFLAKE_AUTH_TYPES.KEY_PAIR), "with its mode").toBe(true);
    expect(namesSecretMember(listed), "no key or passphrase member in the list").toBe(false);
    expect(listed.includes(pemBodyProbe(encrypted)), "no key text in the list").toBe(false);
    expect(listed.includes(passphrase), "no passphrase in the list").toBe(false);
    const stored = await storedConfig(page, saved.id as string);
    expect(stored.authType, "the manager's read: the mode").toBe(SNOWFLAKE_AUTH_TYPES.KEY_PAIR);
    expect(namesSecretMember(stored.text), "the manager's read names no key or passphrase member").toBe(false);
    expect(stored.text.includes(pemBodyProbe(encrypted)), "the manager's read holds no key text").toBe(false);
    expect(stored.text.includes(passphrase), "the manager's read holds no passphrase").toBe(false);
  });

  test("D17b a text that is no key is refused with the localized message, on Save and on Test Connection, and nothing is saved", async ({ page, apiUser }, testInfo) => {
    const name = datasourceName(testInfo, "badkey");
    const datasources = await openKeyPairForm(page, name);
    await datasources.field("privateKey").fill(NOT_A_KEY_TEXT);
    const testAnswer = page.waitForResponse((response) => isTest(response.request().method(), response.url()));

    await datasources.testConnectionButton.click();

    const tested = await testAnswer;
    expect({ status: tested.status(), code: ((await tested.json()) as { code: number }).code }, "Test Connection is refused by the server's validation, without a connection").toEqual(API_ERRORS.INVALID_DATASOURCE_CONFIGURATION);
    await expect(datasources.notices, "Test Connection shows the English message").toContainText(SNOWFLAKE_KEY_MESSAGES.NOT_PEM.en);
    // The first notice carries the same text as the one Save must show: wait until it is gone, so the notice read below is Save's own.
    await expect(datasources.notices, "the Test Connection notice has closed").toHaveCount(0);

    const saved = await datasources.saveNew();

    expect({ status: saved.status, code: saved.code }, "Save is refused the same way").toEqual(API_ERRORS.INVALID_DATASOURCE_CONFIGURATION);
    expect(saved.id, "with no id").toBeUndefined();
    await expect(datasources.notices.last(), "Save shows the English message").toContainText(SNOWFLAKE_KEY_MESSAGES.NOT_PEM.en);
    expect(await listedRow(page, apiUser.orgId, { name }), "nothing was saved: a successful list holds no data source of that name").toBeUndefined();
    // The language of a 4xx answer comes from the `lang` QUERY parameter, not from `Accept-Language`: `CustomWebFluxConfiguration.localeContextResolver`
    // (server, lowcoder-server) reads `?lang=`, defaulting to en_US, and `GlobalExceptionHandler.catchBizException` renders with that locale.
    // `Accept-Language` is read only by `CustomErrorWebExceptionHandler`, which answers 5xx errors (measured: a request with `Accept-Language: zh`
    // got the English text, one with `?lang=zh` the Chinese one).
    const chinese = await apiRaw(page.request, "POST", API_PATHS.DATASOURCES, {
      data: snowflakeDatasourceBody({
        orgId: apiUser.orgId,
        name,
        config: { host: SNOWFLAKE_ACCOUNT, database: SNOWFLAKE_DATABASE, username: SNOWFLAKE_USER, authType: SNOWFLAKE_AUTH_TYPES.KEY_PAIR, privateKey: NOT_A_KEY_TEXT },
      }),
      params: { [LANGUAGE_QUERY_PARAMETER]: CHINESE_LANGUAGE },
    });
    expectAnswer(chinese, API_ERRORS.INVALID_DATASOURCE_CONFIGURATION, "the same refusal for a client that asks for Chinese");
    expect(chinese.body.includes(SNOWFLAKE_KEY_MESSAGES.NOT_PEM.zh), "its message is the Chinese text").toBe(true);
    expect(chinese.body.includes(SNOWFLAKE_KEY_MESSAGES.NOT_PEM.en), "and not the English one").toBe(false);
  });

  test("D17c an encrypted key needs its passphrase: missing and wrong ones are refused, the right one saves", async ({ page, apiUser }, testInfo) => {
    const passphrase = newPassphrase();
    const encrypted = generateEncryptedRsaPrivateKeyPem(passphrase);
    const datasources = await openKeyPairForm(page, datasourceName(testInfo, "passphrase"));
    await datasources.field("privateKey").fill(encrypted);

    const withoutPassphrase = await datasources.saveNew();

    expect({ status: withoutPassphrase.status, code: withoutPassphrase.code }, "without the passphrase").toEqual(API_ERRORS.INVALID_DATASOURCE_CONFIGURATION);
    await expect(datasources.notices.last(), "the message asks for the passphrase").toContainText(SNOWFLAKE_KEY_MESSAGES.PASSPHRASE_REQUIRED.en);

    await datasources.field("privateKeyPassphrase").fill(newPassphrase());
    const wrong = await datasources.saveNew();

    expect({ status: wrong.status, code: wrong.code }, "with another passphrase").toEqual(API_ERRORS.INVALID_DATASOURCE_CONFIGURATION);
    await expect(datasources.notices.last(), "the message says it is wrong").toContainText(SNOWFLAKE_KEY_MESSAGES.WRONG_PASSPHRASE.en);

    await datasources.field("privateKeyPassphrase").fill(passphrase);
    const right = await datasources.saveNew();

    expect(right, "with the passphrase of the key").toMatchObject(CREATED);
    const stored = await storedConfig(page, right.id as string);
    expect(stored.authType, "the mode").toBe(SNOWFLAKE_AUTH_TYPES.KEY_PAIR);
    expect(stored.text.includes(passphrase), "the manager's read holds no passphrase").toBe(false);
    expect(stored.text.includes(pemBodyProbe(encrypted)), "and no key text").toBe(false);
    expect(await listedRow(page, apiUser.orgId, { id: right.id as string }), "listed once saved").toBeDefined();
  });

  test("D17d the key-pair mode asks for a user name and a key before it sends anything", async ({ page, apiUser: _user }, testInfo) => {
    // `apiUser` signs a new user in on the page: without a session the data source page redirects to the login page and `#name` never shows
    const datasources = new DatasourcePage(page);
    await datasources.openNewForm("snowflake");
    await datasources.nameInput.fill(datasourceName(testInfo, "required"));
    await datasources.field("host").fill(SNOWFLAKE_ACCOUNT);
    await datasources.field("database").fill(SNOWFLAKE_DATABASE);
    await datasources.chooseOption(SNOWFLAKE_FORM_LABELS.AUTH_TYPE, SNOWFLAKE_FORM_LABELS.KEY_PAIR);
    // The listener is attached before the click and stays on through the validation result and a corrected submit: a late request is seen,
    // and the corrected submit's own create proves the listener recognises the route.
    const creates = watchRequests(page, "POST", API_PATHS.DATASOURCES);

    await datasources.saveButton.click();

    await expect(datasources.formErrors, "the two messages of the mode").toHaveText([SNOWFLAKE_FORM_LABELS.USER_NAME_REQUIRED, SNOWFLAKE_FORM_LABELS.PRIVATE_KEY_REQUIRED]);
    expect(creates.bodies(), "no save request while the form is invalid").toHaveLength(0);
    await datasources.field("username").fill(SNOWFLAKE_USER);
    await datasources.field("privateKey").fill(generateRsaPrivateKeyPem());
    const corrected = await datasources.saveNew();
    creates.stop();
    expect(corrected, "control: the corrected form saves").toMatchObject(CREATED);
    expect(creates.bodies(), "and exactly that save was seen by the listener").toHaveLength(1);
  });

  test("D17e a stored key-pair data source saves again without its key being typed in", async ({ page, apiUser }, testInfo) => {
    const key = generateRsaPrivateKeyPem();
    const datasourceId = await seedKeyPairDatasource(page, apiUser, datasourceName(testInfo, "edit"), key);
    const datasources = new DatasourcePage(page);
    await datasources.openEditForm(datasourceId);
    await expect(datasources.field("privateKey"), "the key field is there and shows the stored-secret placeholder").toHaveAttribute("placeholder", ENCRYPTED_PLACEHOLDER);
    await expect(datasources.field("privateKey"), "and is empty: the key is never sent to the browser").toHaveValue("");
    expect((await storedConfig(page, datasourceId)).host, "before: the stored account").toBe(SNOWFLAKE_ACCOUNT);

    await datasources.field("host").fill(RENAMED_ACCOUNT);
    const saved = await datasources.saveEdited(datasourceId);

    expect(saved, "the form's save").toEqual(UPDATED);
    const stored = await storedConfig(page, datasourceId);
    expect(stored.host, "after: the new account is stored").toBe(RENAMED_ACCOUNT);
    expect(stored.authType, "and the mode is still the key pair (the stored key was kept: the save validates the merged config)").toBe(SNOWFLAKE_AUTH_TYPES.KEY_PAIR);
    expect(stored.text.includes(pemBodyProbe(key)), "the read holds no key text").toBe(false);
  });

  test("D17f a key-pair data source switches to Password, and switching back asks for a key again", async ({ page, apiUser }, testInfo) => {
    const key = generateRsaPrivateKeyPem();
    const datasourceId = await seedKeyPairDatasource(page, apiUser, datasourceName(testInfo, "switch"), key);
    const datasources = new DatasourcePage(page);
    await datasources.openEditForm(datasourceId);
    await expect(datasources.field("privateKey"), "before: the key field").toBeVisible();

    await datasources.chooseOption(SNOWFLAKE_FORM_LABELS.AUTH_TYPE, SNOWFLAKE_FORM_LABELS.PASSWORD);

    await expect(datasources.field("privateKey"), "the key field is gone").toHaveCount(0);
    await expect(datasources.field("password"), "the password field is there").toBeVisible();
    await datasources.field("password").fill(ACCOUNT_PASSWORD);
    const saved = await datasources.saveEdited(datasourceId);

    expect(saved, "the form's save").toEqual(UPDATED);
    const stored = await storedConfig(page, datasourceId);
    expect(stored.authType, "after: the mode is Password").toBe(SNOWFLAKE_AUTH_TYPES.PASSWORD);
    expect(namesSecretMember(stored.text), "and the read has no key or passphrase member").toBe(false);
    expect(JSON.stringify(await listedRow(page, apiUser.orgId, { id: datasourceId })).includes(SNOWFLAKE_AUTH_TYPES.PASSWORD), "the list shows the new mode").toBe(true);

    await datasources.openEditForm(datasourceId);
    await datasources.chooseOption(SNOWFLAKE_FORM_LABELS.AUTH_TYPE, SNOWFLAKE_FORM_LABELS.KEY_PAIR);
    await expect(datasources.field("privateKey"), "back in the key-pair mode: no stored key is shown as stored").not.toHaveAttribute("placeholder", ENCRYPTED_PLACEHOLDER);
    // Attached before the click, kept through the validation result and a corrected submit (see D17d).
    const updates = watchRequests(page, "PUT", datasourcePath(datasourceId));

    await datasources.saveButton.click();

    await expect(datasources.formErrors, "the form asks for the key").toHaveText([SNOWFLAKE_FORM_LABELS.PRIVATE_KEY_REQUIRED]);
    expect(updates.bodies(), "no save request without a key").toHaveLength(0);
    expect((await storedConfig(page, datasourceId)).authType, "the stored mode is unchanged").toBe(SNOWFLAKE_AUTH_TYPES.PASSWORD);
    await datasources.field("privateKey").fill(generateRsaPrivateKeyPem());
    const corrected = await datasources.saveEdited(datasourceId);
    updates.stop();
    expect(corrected, "control: the corrected form saves").toEqual(UPDATED);
    expect(updates.bodies(), "and exactly that save was seen by the listener").toHaveLength(1);
    expect((await storedConfig(page, datasourceId)).authType, "after: the key-pair mode is stored").toBe(SNOWFLAKE_AUTH_TYPES.KEY_PAIR);
  });

  test("D17g the server refuses a key-pair data source without a user name or without a key, before any connection", async ({ page, apiUser }, testInfo) => {
    const key = generateRsaPrivateKeyPem();
    const body = (config: { username: string; privateKey?: string }) =>
      snowflakeDatasourceBody({
        orgId: apiUser.orgId,
        name: datasourceName(testInfo, "api"),
        config: { host: SNOWFLAKE_ACCOUNT, database: SNOWFLAKE_DATABASE, authType: SNOWFLAKE_AUTH_TYPES.KEY_PAIR, ...config },
      });
    expectAnswer(await createDatasourceRaw(page.request, body({ username: SNOWFLAKE_USER, privateKey: key })), CREATED, "before: the same config with both is saved");

    const noUser = await testDatasourceRaw(page.request, body({ username: "", privateKey: key }));
    const noKey = await createDatasourceRaw(page.request, body({ username: SNOWFLAKE_USER }));

    expectAnswer(noUser, API_ERRORS.INVALID_DATASOURCE_CONFIGURATION, "Test Connection without a user name");
    expect(noUser.body.includes(SNOWFLAKE_KEY_MESSAGES.USERNAME_EMPTY.en), "names the missing user name").toBe(true);
    expectAnswer(noKey, API_ERRORS.INVALID_DATASOURCE_CONFIGURATION, "a save without a key");
    expect(noKey.body.includes(SNOWFLAKE_KEY_MESSAGES.EMPTY.en), "names the missing key").toBe(true);
  });
});
