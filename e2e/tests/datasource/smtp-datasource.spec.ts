import { randomBytes } from "node:crypto";
import type { APIRequestContext } from "@playwright/test";
import { apiRaw, createApp, createSmtpDatasource, executeAppQueryRaw, smtpDatasourceBody, testDatasourceRaw, type RawAnswer } from "../../src/api/client";
import { API_OK, datasourcePath, ECHO_PORTS, MAIL_TRANSPORT } from "../../src/constants";
import { appDsl, smtpQuery } from "../../src/dsl/builders";
import { expect, test } from "../../src/fixtures";
import type { Mailbox } from "../../src/lifecycle/mail";
import { DatasourcePage } from "../../src/pages/DatasourcePage";
import { echoBaseUrl } from "../../src/security/echo";

/**
 * The Java SMTP data source against the run's mail sink (scripts/echo-server.js): a plain listener, an implicit-TLS listener whose
 * certificate the app trusts, and one whose certificate it does not trust.
 */
const HTTP_OK = 200;
const HTTP_CREATED = 201;
const SSL_TLS = "SSL_TLS";
const STARTTLS_REQUIRED = "STARTTLS_REQUIRED";
const TLS_MODE_LABEL = "TLS mode";
/** The label and the warning of the trust-any-certificate option, as the form shows them (`client/.../i18n/locales/en.ts`, `smtpTrustAllCertificates*`). */
const TRUST_ALL_LABEL = "Trust any server certificate (no verification)";
const TRUST_ALL_WARNING_TITLE = "Certificate verification is off";
const TRUST_ALL_WARNING_SENTENCE = "ANY server certificate";
/** What the stored data source holds for the option (the key of `SmtpDatasourceConfig`). */
const storedTrustAll = (value: boolean): string => `"trustAllCertificates":${value}`;
/** The options of a test or send beyond the port and the mode. */
interface SmtpOptions {
  trustAllCertificates?: boolean;
}
const SSL_TLS_OPTION = "SSL/TLS (implicit)";
/** The prefix of every failed connection test (`DATASOURCE_TEST_GENERIC_ERROR`, locale_en.properties). */
const CONNECT_FAILED = "Failed to connect data source:";
/**
 * The whole message of a TLS connection that could not be made (measured on the image of this branch). JavaMail words an
 * untrusted certificate and a server that speaks no TLS alike, so the message alone does not tell them apart: the
 * certificate case rests on its control (the trusted port succeeds) and on the plugin's unit tests.
 */
const couldNotConnect = (port: number): string => `${CONNECT_FAILED} Could not connect to SMTP host: ${sinkHost()}, port: ${port}.`;
/** JavaMail's words when no plain greeting arrives. */
const NO_GREETING = "bad greeting";

const sinkHost = (): string => new URL(echoBaseUrl(process.env)).hostname;
const uniqueMarker = (): string => randomBytes(4).toString("hex");

interface TestOutcome {
  success?: boolean;
  data?: unknown;
  message?: string;
}

async function connectionTest(request: APIRequestContext, orgId: string, port: number, tlsMode?: string, options: SmtpOptions = {}): Promise<TestOutcome> {
  const answer: RawAnswer = await testDatasourceRaw(request, smtpDatasourceBody({ orgId, name: "e2e-smtp", host: sinkHost(), port, tlsMode, ...options }));
  expect(answer.status, "the connection test is answered").toBe(HTTP_OK);
  return answer.json as TestOutcome;
}

/** Sends one mail through a new SMTP data source and returns what the sink holds for its recipient. */
async function sendMail(request: APIRequestContext, mailbox: Mailbox, orgId: string, port: number, tlsMode?: string, options: SmtpOptions = {}) {
  const id = uniqueMarker();
  const to = `e2e-smtp-${id}@example.test`;
  const subject = `e2e subject ${id}`;
  const datasourceId = await createSmtpDatasource(request, { orgId, name: `e2e-smtp-${id}`, host: sinkHost(), port, tlsMode, ...options });
  const { appId } = await createApp(request, {
    orgId,
    name: `e2e-smtp-${id}`,
    dsl: appDsl([], { queries: [smtpQuery({ id: "q1", name: "q", datasourceId, from: "e2e-sender@example.test", to, subject, content: "e2e" })] }),
  });
  const answer = await executeAppQueryRaw(request, { applicationId: appId, queryId: "q1", viewMode: false });
  expect(answer.json, `the mail query succeeds: ${answer.body}`).toMatchObject({ code: API_OK, success: true, queryCode: "OK" });
  return mailbox.waitForMail(to, subject);
}

test("an SMTP datasource without a TLS mode tests successfully against the plain mail sink", async ({ page, apiUser }) => {
  expect(await connectionTest(page.request, apiUser.orgId, ECHO_PORTS.MAIL), "the plain sink").toMatchObject({ success: true, data: true });
});

test("a query on an SMTP datasource without a TLS mode delivers its mail through the plain sink", async ({ page, apiUser, mailbox }) => {
  const mails = await sendMail(page.request, mailbox, apiUser.orgId, ECHO_PORTS.MAIL);
  expect(mails.map((mail) => mail.transport), "one mail, over plain SMTP").toEqual([MAIL_TRANSPORT.PLAIN]);
});

test("an SMTP datasource without a TLS mode waits for a greeting on the implicit-TLS port and fails", async ({ page, apiUser }) => {
  const outcome = await connectionTest(page.request, apiUser.orgId, ECHO_PORTS.SMTPS);
  expect(outcome.success, "no implicit TLS without the mode").toBe(false);
  expect(outcome.message, "the reason").toContain(NO_GREETING);
});

test("an SMTP datasource with implicit TLS completes a conversation with a trusted certificate and delivers a mail", async ({ page, apiUser, mailbox }) => {
  expect(await connectionTest(page.request, apiUser.orgId, ECHO_PORTS.MAIL), "control: the plain sink").toMatchObject({ success: true });

  expect(await connectionTest(page.request, apiUser.orgId, ECHO_PORTS.SMTPS, SSL_TLS), "implicit TLS").toMatchObject({ success: true, data: true });

  const mails = await sendMail(page.request, mailbox, apiUser.orgId, ECHO_PORTS.SMTPS, SSL_TLS);
  expect(mails.map((mail) => mail.transport), "one mail, over TLS").toEqual([MAIL_TRANSPORT.IMPLICIT_TLS]);
});

test("an SMTP datasource with implicit TLS refuses a certificate the app does not trust", async ({ page, apiUser }) => {
  expect(await connectionTest(page.request, apiUser.orgId, ECHO_PORTS.SMTPS, SSL_TLS), "control: the trusted certificate").toMatchObject({ success: true });

  const outcome = await connectionTest(page.request, apiUser.orgId, ECHO_PORTS.SMTPS_UNTRUSTED, SSL_TLS);

  expect(outcome.success, "the untrusted certificate is refused").toBe(false);
  expect(outcome.message, "a connection failure, not a missing greeting or a timeout").toBe(couldNotConnect(ECHO_PORTS.SMTPS_UNTRUSTED));
});

test("an SMTP datasource with implicit TLS fails against a plain server", async ({ page, apiUser }) => {
  const outcome = await connectionTest(page.request, apiUser.orgId, ECHO_PORTS.MAIL, SSL_TLS);
  expect(outcome.success, "a plain server cannot be spoken to with implicit TLS").toBe(false);
  expect(outcome.message, "a connection failure").toBe(couldNotConnect(ECHO_PORTS.MAIL));
});

test("an SMTP datasource with STARTTLS required refuses a server that offers none", async ({ page, apiUser }) => {
  expect(await connectionTest(page.request, apiUser.orgId, ECHO_PORTS.MAIL), "control: the same server without the mode").toMatchObject({ success: true });

  const outcome = await connectionTest(page.request, apiUser.orgId, ECHO_PORTS.MAIL, STARTTLS_REQUIRED);

  expect(outcome.success, "STARTTLS is required").toBe(false);
  expect(outcome.message, "the reason").toContain("STARTTLS");
});

test("the SMTP form saves the chosen TLS mode", async ({ page, apiUser }) => {
  expect(apiUser.orgId, "the test is signed in").not.toBe("");
  const datasources = new DatasourcePage(page);
  await datasources.openNewForm("smtp");
  await datasources.nameInput.fill(`e2e-smtp-${uniqueMarker()}`);
  await page.locator("#host").fill(sinkHost());
  await page.locator("#port").fill(String(ECHO_PORTS.SMTPS));
  await expect(datasources.fieldSelect(TLS_MODE_LABEL), "the form has a TLS mode field").toHaveCount(1);
  await datasources.chooseOption(TLS_MODE_LABEL, SSL_TLS_OPTION);

  const saved = await datasources.saveNew();

  expect({ status: saved.status, code: saved.code }, "the data source is saved").toEqual({ status: HTTP_CREATED, code: API_OK });
  const stored = await apiRaw(page.request, "GET", datasourcePath(saved.id ?? ""));
  expect(stored.body, "the stored mode").toContain(`"tlsMode":"${SSL_TLS}"`);
});

test("an SMTP datasource that trusts all certificates tests and delivers over implicit TLS to the untrusted certificate", async ({ page, apiUser, mailbox }) => {
  expect(await connectionTest(page.request, apiUser.orgId, ECHO_PORTS.SMTPS, SSL_TLS), "control: the trusted certificate").toMatchObject({ success: true });
  const refused = await connectionTest(page.request, apiUser.orgId, ECHO_PORTS.SMTPS_UNTRUSTED, SSL_TLS);
  expect(refused.success, "before: a data source without the option refuses the untrusted certificate").toBe(false);
  expect(refused.message, "a connection failure").toBe(couldNotConnect(ECHO_PORTS.SMTPS_UNTRUSTED));
  const refusedExplicitly = await connectionTest(page.request, apiUser.orgId, ECHO_PORTS.SMTPS_UNTRUSTED, SSL_TLS, { trustAllCertificates: false });
  expect(refusedExplicitly.success, "before: an explicit false refuses it too").toBe(false);

  const accepted = await connectionTest(page.request, apiUser.orgId, ECHO_PORTS.SMTPS_UNTRUSTED, SSL_TLS, { trustAllCertificates: true });

  expect(accepted, "after: with the option on the same server is reached").toMatchObject({ success: true, data: true });
  const mails = await sendMail(page.request, mailbox, apiUser.orgId, ECHO_PORTS.SMTPS_UNTRUSTED, SSL_TLS, { trustAllCertificates: true });
  expect(mails.map((mail) => mail.transport), "one mail, over TLS, to the untrusted certificate").toEqual([MAIL_TRANSPORT.IMPLICIT_TLS]);
});

test("a new SMTP form shows no certificate warning and saves the option off", async ({ page, apiUser }) => {
  expect(apiUser.orgId, "the test is signed in").not.toBe("");
  const datasources = new DatasourcePage(page);
  await datasources.openNewForm("smtp");
  await datasources.nameInput.fill(`e2e-smtp-${uniqueMarker()}`);
  await page.locator("#host").fill(sinkHost());
  await page.locator("#port").fill(String(ECHO_PORTS.SMTPS_UNTRUSTED));
  await datasources.chooseOption(TLS_MODE_LABEL, SSL_TLS_OPTION);

  await expect(datasources.checkboxByLabel(TRUST_ALL_LABEL), "the option starts unchecked").not.toBeChecked();
  await expect(datasources.notice(TRUST_ALL_WARNING_TITLE), "and shows no warning").toHaveCount(0);
  const saved = await datasources.saveNew();

  expect({ status: saved.status, code: saved.code }, "the data source is saved").toEqual({ status: HTTP_CREATED, code: API_OK });
  const stored = await apiRaw(page.request, "GET", datasourcePath(saved.id ?? ""));
  expect(stored.body, "the stored option is an explicit false").toContain(storedTrustAll(false));
});

test("ticking trust-all shows the warning, which stays on the reopened data source", async ({ page, apiUser }) => {
  expect(apiUser.orgId, "the test is signed in").not.toBe("");
  const datasources = new DatasourcePage(page);
  await datasources.openNewForm("smtp");
  await datasources.nameInput.fill(`e2e-smtp-${uniqueMarker()}`);
  await page.locator("#host").fill(sinkHost());
  await page.locator("#port").fill(String(ECHO_PORTS.SMTPS_UNTRUSTED));
  await datasources.chooseOption(TLS_MODE_LABEL, SSL_TLS_OPTION);
  await expect(datasources.notice(TRUST_ALL_WARNING_TITLE), "before: no warning").toHaveCount(0);

  await datasources.checkboxByLabel(TRUST_ALL_LABEL).check();

  await expect(datasources.notice(TRUST_ALL_WARNING_TITLE), "after ticking: the warning is shown").toBeVisible();
  await expect(datasources.notice(TRUST_ALL_WARNING_TITLE), "and says that any certificate is accepted").toContainText(TRUST_ALL_WARNING_SENTENCE);
  const saved = await datasources.saveNew();
  expect({ status: saved.status, code: saved.code }, "the data source is saved").toEqual({ status: HTTP_CREATED, code: API_OK });
  const stored = await apiRaw(page.request, "GET", datasourcePath(saved.id ?? ""));
  expect(stored.body, "the stored option is true").toContain(storedTrustAll(true));

  await datasources.openEditForm(saved.id ?? "");
  await expect(datasources.checkboxByLabel(TRUST_ALL_LABEL), "reopened: the box is checked").toBeChecked();
  await expect(datasources.notice(TRUST_ALL_WARNING_TITLE), "and the warning is there without a click").toBeVisible();
  await datasources.checkboxByLabel(TRUST_ALL_LABEL).uncheck();
  await expect(datasources.notice(TRUST_ALL_WARNING_TITLE), "unticked: the warning goes").toHaveCount(0);
});
