import type { Locator, Page } from "@playwright/test";
import { API_PATHS, DATASOURCE_PAGE_PATH, datasourcePath } from "../constants";
import type { PostgresConnection } from "../api/client";

/** What the page's save request answered. */
export interface SaveAnswer {
  status: number;
  code: number | undefined;
}

/** The data source page at /datasource (route mounted for every user, the sidebar entry is hidden from non-developers). */
export class DatasourcePage {
  constructor(private readonly page: Page) {}

  async open(): Promise<void> {
    await this.page.goto(DATASOURCE_PAGE_PATH);
  }

  get newButton(): Locator {
    return this.page.getByRole("button", { name: "New data source" });
  }

  /**
   * Creates a PostgreSQL data source through the form (New data source > PostgreSQL > fields > Save) and returns the answer of
   * the `POST /api/datasources` the form sends, so a denial is read from the server's answer, not from a toast.
   */
  async createPostgres(connection: PostgresConnection, name: string): Promise<SaveAnswer> {
    await this.newButton.click();
    await this.page.getByText("PostgreSQL", { exact: true }).click();
    await this.page.getByPlaceholder("My PostgreSQL1").fill(name);
    await this.page.getByPlaceholder("myhost.io").fill(connection.host);
    await this.page.getByPlaceholder("test_db").fill(connection.database);
    await this.page.getByPlaceholder("user", { exact: true }).fill(connection.username);
    await this.page.locator('input[type="password"]').fill(connection.password);
    const answer = this.page.waitForResponse(
      (response) => response.request().method() === "POST" && new URL(response.url()).pathname === API_PATHS.DATASOURCES,
    );
    await this.page.getByRole("button", { name: "Save" }).click();
    const response = await answer;
    const body = (await response.json()) as { code?: number };
    return { status: response.status(), code: body.code };
  }

  /** The name field of the open create or edit form (the form's field ids are its field names). */
  get nameInput(): Locator {
    return this.page.locator("#name");
  }

  /** The URL field of the GraphQL form, by its placeholder (`graphqlDatasourceForm.tsx`). */
  get urlInput(): Locator {
    return this.page.getByPlaceholder("https://example.com", { exact: true });
  }

  /** The messages under the form's fields; the form gives them no role, so antd's class is the handle. */
  get formErrors(): Locator {
    return this.page.locator(".ant-form-item-explain-error");
  }

  /** The form item (antd `Form.Item`) that holds the field `name`: the handle of its own validation state. */
  fieldItem(name: string): Locator {
    return this.page.locator(".ant-form-item").filter({ has: this.page.locator(`#${name}`) });
  }

  /** The validation messages shown under the field `name` only (not those of the other fields). */
  fieldErrors(name: string): Locator {
    return this.fieldItem(name).locator(".ant-form-item-explain-error");
  }

  /**
   * The select of a form field, found by the field's label: the design system's selects carry no field id. Matches the
   * `taco-form-item-wrapper` of `lowcoder-design`'s form items.
   */
  fieldSelect(label: string): Locator {
    return this.page.locator(".taco-form-item-wrapper").filter({ has: this.page.getByText(label, { exact: true }) }).locator(".ant-select");
  }

  /** Chooses `option` in the select of the field labelled `label`. */
  async chooseOption(label: string, option: string): Promise<void> {
    await this.fieldSelect(label).click();
    await this.page.locator(".ant-select-item-option").getByText(option, { exact: true }).click();
  }

  /** Opens the create form of a data source type directly (`/datasource/new/<type>`) and waits until its name field is there. */
  async openNewForm(type: string): Promise<void> {
    await this.page.goto(`${DATASOURCE_PAGE_PATH}/new/${type}`);
    await this.nameInput.waitFor();
  }

  /** Opens the edit form of a saved data source (`/datasource/<id>`) and waits until its name field is there. */
  async openEditForm(datasourceId: string): Promise<void> {
    await this.page.goto(`${DATASOURCE_PAGE_PATH}/${datasourceId}`);
    await this.nameInput.waitFor();
  }

  /** Saves the open create form and returns the answer of the `POST /api/datasources` the form sends, with the new id when there is one. */
  async saveNew(): Promise<SaveAnswer & { id: string | undefined }> {
    const answer = this.page.waitForResponse(
      (response) => response.request().method() === "POST" && new URL(response.url()).pathname === API_PATHS.DATASOURCES,
    );
    await this.page.getByRole("button", { name: "Save" }).click();
    const response = await answer;
    const body = (await response.json()) as { code?: number; data?: { id?: string } };
    return { status: response.status(), code: body.code, id: body.data?.id };
  }

  /** Saves the open edit form and returns the answer of the `PUT /api/datasources/<id>` the form sends. */
  async saveEdited(datasourceId: string): Promise<SaveAnswer> {
    const answer = this.page.waitForResponse(
      (response) => response.request().method() === "PUT" && new URL(response.url()).pathname === datasourcePath(datasourceId),
    );
    await this.page.getByRole("button", { name: "Save" }).click();
    const response = await answer;
    const body = (await response.json()) as { code?: number };
    return { status: response.status(), code: body.code };
  }

  /** Opens "Access Control" of a data source from its row's menu (the share dialog of the data source). */
  async openAccessControl(name: string): Promise<void> {
    const row = this.page.locator(".ant-table-row").filter({ has: this.page.getByText(name, { exact: true }) });
    await row.locator('svg[tabindex="-1"]').click();
    await this.page.getByText("Access Control", { exact: true }).click();
    await this.page.locator(".ant-modal", { hasText: "Access Control" }).first().waitFor();
  }

  /** A field of the open form by its field name (the form's field ids are its field names: `#host`, `#privateKey`, `#password`). */
  field(name: string): Locator {
    return this.page.locator(`#${name}`);
  }

  /**
   * The checkbox of a form field, found by its label: the design system's checkbox gets no field id (its `CustomCheckbox` passes only
   * `disabled`, `checked` and `onChange` to the antd checkbox), so `field(name)` cannot find it. The label is the checkbox's accessible name.
   */
  checkboxByLabel(label: string): Locator {
    return this.page.getByRole("checkbox", { name: label });
  }

  /**
   * A notice (an antd `Alert`, `role="alert"`) of the open form, found by its title. The field error messages of antd also have
   * `role="alert"`, hence the text filter.
   */
  notice(title: string): Locator {
    return this.page.getByRole("alert").filter({ hasText: title });
  }

  /** The Save button of the open create or edit form. */
  get saveButton(): Locator {
    return this.page.getByRole("button", { name: "Save" });
  }

  /** The "Test Connection" link-button of the open create or edit form (`datasourceEditPage.tsx`). */
  get testConnectionButton(): Locator {
    return this.page.getByRole("button", { name: "Test Connection" });
  }

  /**
   * The notifications the page shows (`messageInstance` of the design system is antd's `message`, which gives its notices no role),
   * one element per notice, each holding its text.
   */
  get notices(): Locator {
    return this.page.locator(".ant-message-notice-content");
  }

  /** Fills the fields every Snowflake form has (`snowflakeDatasourceForm.tsx`: name, account identifier, database, user name). */
  async fillSnowflakeCommon(values: { name: string; host: string; database: string; username: string }): Promise<void> {
    await this.nameInput.fill(values.name);
    await this.field("host").fill(values.host);
    await this.field("database").fill(values.database);
    await this.field("username").fill(values.username);
  }
}
