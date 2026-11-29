import type { Locator, Page } from "@playwright/test";

/** The data query panel at the bottom of the editor. */
export class QueryPanel {
  constructor(private readonly page: Page) {}

  /** Creates a query on the named data source: "New", then the data source in the chooser. */
  async createOn(datasourceName: string): Promise<void> {
    await this.page.getByRole("button", { name: "New" }).first().click();
    await this.page.getByText(datasourceName, { exact: true }).last().click();
  }

  /** Creates a JavaScript query: "New", then "Run JavaScript Code". */
  async createJavaScript(): Promise<void> {
    await this.page.getByRole("button", { name: "New" }).first().click();
    await this.page.getByText("Run JavaScript Code", { exact: true }).click();
  }

  /**
   * Opens a query of the app by its entry in the query list of the bottom panel. The list has no test id or role (accepted CSS exception):
   * an entry is the element that holds both the name's text editor and the "..." menu icon, which the open query's title does not have.
   * The selection is proven by the name showing a second time, as the title of the open query.
   */
  async selectQuery(name: string): Promise<void> {
    await this.page
      .locator('div:has(> svg[tabindex="-1"]):has(> div > div > .taco-edit-text-wrapper)')
      .filter({ has: this.page.getByText(name, { exact: true }) })
      .click();
    await this.page.locator(".taco-edit-text-body").getByText(name, { exact: true }).nth(1).waitFor();
  }

  /** A field label of the open query's configuration (the labels carry the class `tooltipLabel`). */
  configLabel(label: string): Locator {
    return this.page.locator(".tooltipLabel").getByText(label, { exact: true });
  }

  /**
   * The field-name input of a change-set row of the open query (zero-based). Positional: the rows have no test id or role and differ only
   * by their position; the placeholder is that of `comps/queries/inputChangeSet.tsx`.
   */
  changeSetField(index: number): Locator {
    return this.page.getByPlaceholder("field", { exact: true }).nth(index);
  }

  /** Replaces the SQL or script of the open query. Its editor is the last code editor on the page. */
  async setSql(sql: string): Promise<void> {
    await this.setCode(sql);
  }

  async setCode(code: string): Promise<void> {
    const editor = this.page.locator(".cm-content").last();
    await editor.click();
    await editor.press("ControlOrMeta+A");
    await this.page.keyboard.type(code);
  }

  async run(): Promise<void> {
    await this.page.getByRole("button", { name: "Run" }).click();
  }

  /** The notice that a run finished, with the result rows below it. */
  runSuccessful(queryName: string): Locator {
    // the result panel and a message both carry the text for JavaScript queries
    return this.page.getByText(`${queryName} Run Successful`).first();
  }
}
