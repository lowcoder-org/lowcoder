import type { Page, Route } from "@playwright/test";
import { API_PATHS, TAGS } from "../../src/constants";
import { captureConsole, type ConsoleCapture } from "../../src/datasource/console-capture";
import { secretMarkers } from "../../src/datasource/secret-config";
import { expect, test } from "../../src/fixtures";
import { DatasourcePage } from "../../src/pages/DatasourcePage";

/**
 * What the data source forms show and log when a request fails, and the masking of their passwords. The failed request is made
 * by the test (`page.route`), so no server error is needed: the form is filled with a random secret marker as its password, the
 * request that carries it is answered 502 or aborted, and the page's notifications and EVERY console message (`captureConsole`:
 * the arguments of `console.*` are flattened in the page, so an Axios error's request config is read too) are searched for it.
 * Client: `api/apiUtils.ts` (`apiFailureResponseInterceptor`, `toLoggableApiError`, `getSafeErrorMessage`),
 * `pages/datasource/form/useDatasourceForm.ts` (Test Connection), `redux/sagas/datasourceSagas.ts` (create).
 *
 * Limits: only the browser's console and notifications are read, not Redux DevTools (an extension, not in this browser), the
 * server's log or the network trace (which holds the request by design). A server message that quotes a secret would still be
 * shown for a status other than 502: the answers here carry none, because the subject is the request the form sent.
 */

/** `networkMessage.500` and `networkMessage.0` of `i18n/locales/en.ts`: what a 502 and a request without an answer show. */
const NETWORK_MESSAGES = { BUSY: "Busy Service, Please Try Again Later", NO_CONNECTION: "Failed to Connect to Server, Please Check Your Network" } as const;
const BAD_GATEWAY = 502;
const DATASOURCE_USER = "e2e-form-user";
const REST_API_TYPE = "restApi";
const AUTH_TYPE_LABEL = "Authentication Type";
const BASIC_OPTION = "Basic";
/** Text the save saga logs before the loggable error (`datasourceSagas.ts`): proof that the failure was logged at all. */
const CREATE_LOG_PREFIX = "create datasource error";
const FORM_NAME_PREFIX = "e2e-secret-form";
/** `query.connectionStringCredentialsHint` of `i18n/locales/en.ts`. */
const CREDENTIALS_HINT = "Put the username and password in the fields below, not in the URL.";

/** The three data source forms that have a basic-auth password, as the locale spec of the forms opens them. */
const BASIC_AUTH_FORMS = [
  ["REST API", REST_API_TYPE, []],
  ["GraphQL", "graphql", []],
  ["plugin", "openApi", [TAGS.NODE_SERVICE]],
] as const;

interface Attempts {
  /** The bodies of the requests the route saw, as text. */
  bodies: string[];
}

/** Answers a request of `method` to `path` with `answer`, records its body, and lets every other request through. */
async function interceptRequest(page: Page, method: string, path: string, answer: (route: Route) => Promise<void>): Promise<Attempts> {
  const attempts: Attempts = { bodies: [] };
  await page.route(
    (url) => url.pathname === path,
    async (route) => {
      if (route.request().method() !== method) {
        await route.fallback();
        return;
      }
      attempts.bodies.push(route.request().postData() ?? "");
      await answer(route);
    },
  );
  return attempts;
}

const badGateway = (route: Route): Promise<void> =>
  route.fulfill({ status: BAD_GATEWAY, contentType: "application/json", body: JSON.stringify({ success: false, message: "bad gateway" }) });
const abort = (route: Route): Promise<void> => route.abort("failed");

/** Opens the REST API create form, with a name, a URL (the echo target: nothing is sent to it) and basic authentication with `secret` as its password. */
async function openFilledRestForm(page: Page, echoUrl: string, secret: string, testName: string): Promise<DatasourcePage> {
  const datasources = new DatasourcePage(page);
  await datasources.openNewForm(REST_API_TYPE);
  await datasources.nameInput.fill(`${FORM_NAME_PREFIX}-${testName}`);
  await datasources.urlInput.fill(echoUrl);
  await expect(datasources.field("password"), "before: no password field while the authentication is None").toHaveCount(0);
  await datasources.chooseOption(AUTH_TYPE_LABEL, BASIC_OPTION);
  await datasources.field("username").fill(DATASOURCE_USER);
  await datasources.field("password").fill(secret);
  return datasources;
}

const POSTGRES_TYPE = "postgres";
/** Values for the required fields of the PostgreSQL form (`sqlDatasourceForm`); nothing connects to them, the test request is answered by the route. */
const POSTGRES_FORM_VALUES = { host: "e2e-form-host.invalid", database: "e2e_form_db" } as const;

/**
 * Opens the PostgreSQL create form and fills it with `secret` as its password. The REST API and GraphQL forms have NO "Test Connection"
 * button (`enableTest: false` in `datasourceFormRegistry.tsx`), so the Test Connection tests use a form that has one; the port field
 * keeps its default (5432).
 */
async function openFilledPostgresForm(page: Page, secret: string, testName: string): Promise<DatasourcePage> {
  const datasources = new DatasourcePage(page);
  await datasources.openNewForm(POSTGRES_TYPE);
  await datasources.nameInput.fill(`${FORM_NAME_PREFIX}-${testName}`);
  await datasources.field("host").fill(POSTGRES_FORM_VALUES.host);
  await datasources.field("database").fill(POSTGRES_FORM_VALUES.database);
  await datasources.field("username").fill(DATASOURCE_USER);
  await datasources.field("password").fill(secret);
  return datasources;
}

/** The whole text of the notifications on the page, as one string (a boolean search over it keeps the secret out of messages). */
async function noticesText(datasources: DatasourcePage): Promise<string> {
  return (await datasources.notices.allTextContents()).join("\n");
}

/**
 * Waits for exactly one notification and compares its text as a boolean: a notification that dumped the password-bearing request would
 * otherwise be printed in full by `toHaveText`'s failure report.
 */
async function expectOnlyNotice(datasources: DatasourcePage, expected: string, what: string): Promise<void> {
  await expect(datasources.notices, `${what}: one notification`).toHaveCount(1);
  expect((await noticesText(datasources)) === expected, `${what}: it is exactly the expected message`).toBe(true);
}

async function expectNothingLeaked(capture: ConsoleCapture, datasources: DatasourcePage, secret: string, attempts: Attempts, what: string): Promise<void> {
  expect(attempts.bodies.some((body) => body.includes(secret)), `${what}: control: the request that was answered did carry the typed secret`).toBe(true);
  expect((await noticesText(datasources)).includes(secret), `${what}: no notification holds the secret`).toBe(false);
  expect(await capture.includes(secret), `${what}: no console message holds the secret`).toBe(false);
}

test.describe("data source forms: a failed request leaks no secret", () => {
  test("D18a Test Connection answered 502 shows the busy message and neither a notification nor the console holds the password", async ({ page, apiUser: _user }, testInfo) => {
    const secret = secretMarkers().formData;
    const capture = captureConsole(page);
    const attempts = await interceptRequest(page, "POST", API_PATHS.DATASOURCE_TEST, badGateway);
    const datasources = await openFilledPostgresForm(page, secret, `test502-w${testInfo.workerIndex}`);
    await expect(datasources.notices, "before: no notification").toHaveCount(0);
    expect(attempts.bodies, "before: no test request was made").toEqual([]);

    await datasources.testConnectionButton.click();

    await expectOnlyNotice(datasources, NETWORK_MESSAGES.BUSY, "the notification is the busy message, not a dump of the error");
    await expectNothingLeaked(capture, datasources, secret, attempts, "502");
  });

  test("D18b Test Connection without an answer shows the connection message and neither a notification nor the console holds the password", async ({ page, apiUser: _user }, testInfo) => {
    const secret = secretMarkers().formData;
    const capture = captureConsole(page);
    const attempts = await interceptRequest(page, "POST", API_PATHS.DATASOURCE_TEST, abort);
    const datasources = await openFilledPostgresForm(page, secret, `testabort-w${testInfo.workerIndex}`);
    await expect(datasources.notices, "before: no notification").toHaveCount(0);

    await datasources.testConnectionButton.click();

    await expectOnlyNotice(datasources, NETWORK_MESSAGES.NO_CONNECTION, "the notification is the connection message");
    await expectNothingLeaked(capture, datasources, secret, attempts, "aborted");
  });

  test("D18c Save answered 502 shows the busy message, logs the failure and neither a notification nor the console holds the password", async ({ page, apiUser: _user, echo }, testInfo) => {
    const secret = secretMarkers().formData;
    const capture = captureConsole(page);
    const attempts = await interceptRequest(page, "POST", API_PATHS.DATASOURCES, badGateway);
    const datasources = await openFilledRestForm(page, echo.url, secret, `save502-w${testInfo.workerIndex}`);
    await expect(datasources.notices, "before: no notification").toHaveCount(0);
    expect(await capture.includes(CREATE_LOG_PREFIX), "before: nothing was logged about a save").toBe(false);

    await datasources.saveButton.click();

    await expectOnlyNotice(datasources, NETWORK_MESSAGES.BUSY, "the notification is the busy message");
    await expect.poll(() => capture.includes(CREATE_LOG_PREFIX), "the failure is logged (so the search below has something to find)").toBe(true);
    await expectNothingLeaked(capture, datasources, secret, attempts, "502 on save");
  });

  test("D18d Save without an answer shows the connection message, logs the failure and neither a notification nor the console holds the password", async ({ page, apiUser: _user, echo }, testInfo) => {
    const secret = secretMarkers().formData;
    const capture = captureConsole(page);
    const attempts = await interceptRequest(page, "POST", API_PATHS.DATASOURCES, abort);
    const datasources = await openFilledRestForm(page, echo.url, secret, `saveabort-w${testInfo.workerIndex}`);
    await expect(datasources.notices, "before: no notification").toHaveCount(0);

    await datasources.saveButton.click();

    await expectOnlyNotice(datasources, NETWORK_MESSAGES.NO_CONNECTION, "the notification is the connection message");
    await expect.poll(() => capture.includes(CREATE_LOG_PREFIX), "the failure is logged (so the search below has something to find)").toBe(true);
    await expectNothingLeaked(capture, datasources, secret, attempts, "aborted save");
  });
});

test.describe("data source forms: password fields are masked", () => {
  for (const [label, type, tags] of BASIC_AUTH_FORMS) {
    test(`D18e the ${label} form's basic-auth password is a password input`, { tag: [...tags] }, async ({ page, apiUser: _user }) => {
      const datasources = new DatasourcePage(page);
      await datasources.openNewForm(type);
      await expect(datasources.field("password"), "before: no password field while the authentication is None").toHaveCount(0);

      await datasources.chooseOption(AUTH_TYPE_LABEL, BASIC_OPTION);

      await expect(datasources.field("username"), "control: the user name is a visible input").toBeVisible();
      await expect(datasources.field("username"), "control: and a plain text input (not a masked one, not a hidden one)").toHaveAttribute("type", "text");
      await expect(datasources.field("password"), "the password is masked").toHaveAttribute("type", "password");
    });
  }

  test("D18f the Elasticsearch form's address field suggests no credentials in the URL, and its password is a password input", async ({ page, apiUser: _user }) => {
    // client/packages/lowcoder/src/pages/datasource/form/esDatasourceForm.tsx, `query.connectionStringCredentialsHint` of i18n/locales/en.ts
    const datasources = new DatasourcePage(page);

    await datasources.openNewForm("es");

    await expect(datasources.field("connectionString"), "the example address has no user or password").toHaveAttribute("placeholder", "https://my-elasticsearch.com:8082");
    // the hint is the `extra` of the field's Form.Item (lowcoder-design `form.tsx`), shown permanently below the input: no hover needed
    const hint = page.getByText(CREDENTIALS_HINT, { exact: true });
    await expect(hint, "the hint is visible without any interaction").toBeVisible();
    const addressBox = await datasources.field("connectionString").boundingBox();
    const hintBox = await hint.boundingBox();
    expect(addressBox, "the address input has a box").not.toBeNull();
    expect(hintBox, "the hint has a box").not.toBeNull();
    expect(hintBox!.y, "the hint sits below the address input").toBeGreaterThanOrEqual(addressBox!.y + addressBox!.height - 1);
    await expect(datasources.field("password"), "the password is masked").toHaveAttribute("type", "password");
  });
});
