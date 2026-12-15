import { API_PATHS, datasourcePath } from "../../src/constants";
import { expect, test } from "../../src/fixtures";
import { captureConsole } from "../../src/datasource/console-capture";
import { DatasourcePage } from "../../src/pages/DatasourcePage";

/** The data source page object against stub pages served by a route: no data source is created. */
const FORM_HTML = `<input id="name" value="stub"><button onclick="fetch(location.pathname.replace('/datasource/', '/api/datasources/'), { method: 'PUT' })">Save</button>`;
const STUB_ID = "stub-id";
const REFUSED_CODE = 5000;
const NEW_FORM_HTML = `<input id="name"><button onclick="fetch('/api/datasources', { method: 'POST' })">Save</button>`;

test.describe("DatasourcePage forms", () => {
  test("openNewForm and openEditForm ask for the form's route, and saveEdited answers what the PUT answered", async ({ page }) => {
    const asked: string[] = [];
    await page.route("**/datasource/**", async (route) => {
      asked.push(new URL(route.request().url()).pathname);
      await route.fulfill({ contentType: "text/html", body: FORM_HTML });
    });
    await page.route(`**${datasourcePath(STUB_ID)}`, (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ code: REFUSED_CODE }) }));
    const datasources = new DatasourcePage(page);

    await datasources.openNewForm("duckdb");
    await datasources.openEditForm(STUB_ID);

    expect(asked, "the routes the two forms live at").toEqual(["/datasource/new/duckdb", `/datasource/${STUB_ID}`]);
    await expect(datasources.nameInput, "the form's name field").toHaveValue("stub");
    expect(await datasources.saveEdited(STUB_ID), "the answer of the PUT").toEqual({ status: 200, code: REFUSED_CODE });
  });

  test("urlInput and formErrors are the URL field and the field messages", async ({ page }) => {
    await page.setContent('<input placeholder="https://example.com" value="u"><input placeholder="https://example.com/other"><div class="ant-form-item-explain-error">first</div><div>not a message</div>');
    const datasources = new DatasourcePage(page);

    await expect(datasources.urlInput).toHaveValue("u");
    await expect(datasources.formErrors).toHaveText(["first"]);
  });

  test("fieldSelect is the select of the labelled field only, and chooseOption picks its option", async ({ page }) => {
    // two form items as lowcoder-design renders them, and an option list that a click on the second select shows
    const item = (label: string, id: string) =>
      `<div class="taco-form-item-wrapper"><label>${label}</label><div class="ant-select" id="${id}">${id}</div></div>`;
    await page.setContent(
      `${item("Mode", "other")}${item("TLS mode", "tls")}<div id="list"></div><script>
        document.getElementById("tls").onclick = () => {
          document.getElementById("list").innerHTML = '<div class="ant-select-item-option" onclick="document.body.dataset.chosen = this.textContent">SSL/TLS</div>';
        };
      </script>`,
    );
    const datasources = new DatasourcePage(page);

    await expect(datasources.fieldSelect("TLS mode")).toHaveAttribute("id", "tls");
    await datasources.chooseOption("TLS mode", "SSL/TLS");

    await expect(page.locator("body")).toHaveAttribute("data-chosen", "SSL/TLS");
  });

  test("saveNew answers what the POST of the create form answered, with the new id", async ({ page }) => {
    await page.route("**/datasource/new/smtp", (route) => route.fulfill({ contentType: "text/html", body: NEW_FORM_HTML }));
    await page.route(`**${API_PATHS.DATASOURCES}`, (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ code: 1, data: { id: STUB_ID } }) }));
    const datasources = new DatasourcePage(page);

    await datasources.openNewForm("smtp");

    expect(await datasources.saveNew(), "the answer of the POST").toEqual({ status: 200, code: 1, id: STUB_ID });
  });
  test("field, saveButton, testConnectionButton and notices find the form's parts", async ({ page }) => {
    await page.setContent(
      '<input id="privateKey" value="k"><input id="password" type="password"><button>Save</button><button>Test Connection</button><div class="ant-message-notice-content">first</div><div class="ant-message-notice-content">second</div><div>not a notice</div>',
    );
    const datasources = new DatasourcePage(page);

    await expect(datasources.field("privateKey")).toHaveValue("k");
    await expect(datasources.field("password"), "the field id is its name").toHaveAttribute("type", "password");
    await expect(datasources.saveButton).toHaveCount(1);
    await expect(datasources.testConnectionButton).toHaveCount(1);
    await expect(datasources.notices).toHaveText(["first", "second"]);
  });

  test("fillSnowflakeCommon fills the name, account, database and user name fields", async ({ page }) => {
    await page.setContent('<input id="name"><input id="host"><input id="database"><input id="username">');
    const datasources = new DatasourcePage(page);

    await datasources.fillSnowflakeCommon({ name: "sf-name", host: "acct-1", database: "db1", username: "user1" });

    await expect(datasources.nameInput).toHaveValue("sf-name");
    await expect(datasources.field("host")).toHaveValue("acct-1");
    await expect(datasources.field("database")).toHaveValue("db1");
    await expect(datasources.field("username")).toHaveValue("user1");
  });

  test("captureConsole reads, in a real page, the members of a circular error that console.error prints as an object", async ({ page }) => {
    const hidden = "hidden-in-the-request-body";
    await page.route("**/e2e-console-capture", (route) => route.fulfill({ contentType: "text/html", body: "<p>log</p>" }));
    await page.goto("/e2e-console-capture");
    const capture = captureConsole(page);
    expect(await capture.includes(hidden), "before: nothing logged").toBe(false);

    await page.evaluate((secret) => {
      const failure = new Error("Request failed with status code 502") as Error & { config?: unknown; request?: unknown };
      failure.config = { data: JSON.stringify({ datasourceConfig: { password: secret } }) };
      failure.request = { failure };
      console.error("create datasource error: ", failure);
    }, hidden);

    await expect.poll(() => capture.includes(hidden), "after: the secret inside the circular object is found").toBe(true);
    expect(await capture.includes("Request failed with status code 502"), "and so is the message").toBe(true);
  });

  test("checkboxByLabel is the checkbox of the labelled field only, found by its accessible name", async ({ page }) => {
    await page.setContent(
      '<label><input type="checkbox" id="one"><span>Another option</span></label><label><input type="checkbox" id="two" checked><span>Trust any server certificate (no verification)</span></label>',
    );
    const datasources = new DatasourcePage(page);

    await expect(datasources.checkboxByLabel("Trust any server certificate (no verification)"), "one checkbox").toHaveCount(1);
    await expect(datasources.checkboxByLabel("Trust any server certificate (no verification)"), "the labelled one, and it is checked").toBeChecked();
    await expect(datasources.checkboxByLabel("Another option"), "the other one is not").not.toBeChecked();
  });

  test("notice is the alert with the title only, not the other alerts of the form", async ({ page }) => {
    await page.setContent('<div role="alert">Certificate verification is off. Any certificate is accepted.</div><div role="alert">host is required</div><div>Certificate verification is off (not an alert)</div>');
    const datasources = new DatasourcePage(page);

    await expect(datasources.notice("Certificate verification is off"), "one alert with that title").toHaveCount(1);
    await expect(datasources.notice("no such title"), "an absent notice").toHaveCount(0);
  });
});
