import type { Page, TestInfo } from "@playwright/test";
import { API_OK, API_PATHS, NEGATIVE_EVENT_WINDOW_MS } from "../../src/constants";
import { expect, test } from "../../src/fixtures";
import { expectCountStays } from "../../src/logic/helpers";
import { DatasourcePage } from "../../src/pages/DatasourcePage";
import { echoBaseUrl } from "../../src/security/echo";

/** The URL rule of the GraphQL data source form. The saved data source points at the run's echo; nothing is sent to it. */
const GRAPHQL_DATASOURCE_NAME_PREFIX = "e2e-graphql-url";
const NOT_HTTP_URL = "ftp://x";
const URL_WITHOUT_HOST = "http://";
/** The form's messages (`query.httpRequiredMessage`, `query.urlErrorMessage`). */
const HTTP_REQUIRED_MESSAGE = "Please Enter http:// or https://";
const URL_ERROR_MESSAGE = "Please Enter a Correct URL";

async function openNamedForm(page: Page, testInfo: TestInfo): Promise<DatasourcePage> {
  const name = `${GRAPHQL_DATASOURCE_NAME_PREFIX}-w${testInfo.workerIndex}-${Date.now()}`;
  const datasources = new DatasourcePage(page);
  await datasources.openNewForm("graphql");
  await datasources.nameInput.fill(name);
  await expect(datasources.nameInput, "control: the form is named").toHaveValue(name);
  return datasources;
}

const isSave = (method: string, url: string): boolean => method === "POST" && new URL(url).pathname === API_PATHS.DATASOURCES;

test("the GraphQL datasource form accepts a URL whose host has no dot", async ({ page, apiUser: _user }, testInfo) => {
  const datasources = await openNamedForm(page, testInfo);
  await datasources.urlInput.fill(NOT_HTTP_URL);
  await expect(datasources.formErrors, "control: the rules run").toContainText([HTTP_REQUIRED_MESSAGE]);

  await datasources.urlInput.fill(`${echoBaseUrl(process.env)}/graphql`);

  await expect(datasources.formErrors, "control: the rules ran again").not.toContainText([HTTP_REQUIRED_MESSAGE]);
  await expectCountStays(page, datasources.formErrors, 0, "the single-label host is accepted");
  expect(await datasources.saveNew(), "and saved").toMatchObject({ status: 201, code: API_OK });
});

test("the GraphQL datasource form still refuses a URL without a host", async ({ page, apiUser: _user }, testInfo) => {
  const datasources = await openNamedForm(page, testInfo);
  await datasources.urlInput.fill(URL_WITHOUT_HOST);
  const sent = page.waitForRequest((request) => isSave(request.method(), request.url()), { timeout: NEGATIVE_EVENT_WINDOW_MS });

  await Promise.all([expect(sent, "no save request").rejects.toThrow("Timeout"), page.getByRole("button", { name: "Save" }).click()]);

  await expect(datasources.formErrors, "the only message is the URL's").toHaveText([URL_ERROR_MESSAGE]);
});
