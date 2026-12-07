import { readFileSync } from "node:fs";
import { expect, type FileChooser, type Locator, type Page } from "@playwright/test";
import { API_PATHS, IMPORT_ATTEMPT_TIMEOUT_MS, IMPORT_TIMEOUT_MS, UI_PATHS } from "../constants";

/** The text of the tour's first step (`homeTutorials.createAppContent`; measured). */
const TOUR_TEXT = "Welcome! Click 'App' and Start to Create Your First Application.";
/** The navigation tab of a plain member (`index.tsx` of ApplicationV2; measured text). */
const MEMBER_HOME_TAB = "Homepage (Org)";

/** The app list of a workspace at /apps. */
export class AppListPage {
  constructor(private readonly page: Page) {}

  get title(): Locator {
    return this.page.getByText("Your Apps").first();
  }

  /** Opens the list of the current workspace (a reload of it re-reads the apps from the server). */
  async open(): Promise<void> {
    await this.page.goto(UI_PATHS.APP_LIST_PATH);
  }

  /** An app in the list, found by its name. */
  appNamed(name: string): Locator {
    return this.page.getByText(name, { exact: true });
  }

  /** Switches the list from cards to the table. */
  async showListView(): Promise<void> {
    await this.page.getByTitle("List view", { exact: true }).click();
  }

  /** The rows of the table view; antd's classes, the app list is not a component with test ids. */
  private get listRows(): Locator {
    return this.page.locator(".ant-table-tbody tr.ant-table-row");
  }

  /** The application ids of the table's rows, in row order (antd writes each row's key there). */
  async listRowKeys(): Promise<string[]> {
    return this.listRows.evaluateAll((rows) => rows.map((row) => row.getAttribute("data-row-key") ?? ""));
  }

  /** The Name cell of the row of an application. */
  listNameCell(applicationId: string): Locator {
    return this.page.locator(`.ant-table-tbody tr.ant-table-row[data-row-key="${applicationId}"] td:first-child`);
  }

  /** The header of the Name column; a click on it sorts the whole list, which the server does. */
  get nameHeader(): Locator {
    return this.page.getByRole("columnheader", { name: "Name" });
  }

  /** Waits for the list answer of `answerPath`; with `name`, the answer of the request that searched for it. */
  private listAnswer(answerPath: string, name?: string): Promise<unknown> {
    return this.page.waitForResponse((response) => {
      const url = new URL(response.url());
      return url.pathname === answerPath && (name === undefined || url.searchParams.get("name") === name);
    });
  }

  /** Opens the trash and waits until its list is answered. */
  async openTrash(): Promise<void> {
    const answered = this.listAnswer(API_PATHS.APPLICATION_LIST);
    await this.page.goto(UI_PATHS.TRASH);
    await answered;
  }

  /**
   * Types into the list's search box and returns once the request that searched for exactly `text` is answered (the page
   * debounces the input), so what follows reads the filtered list. Home and folder lists ask the folder elements; the
   * trash asks the application list.
   */
  async search(text: string, answerPath: string = API_PATHS.FOLDER_ELEMENTS): Promise<void> {
    const answered = this.listAnswer(answerPath, text);
    await this.page.getByLabel("Search", { exact: true }).fill(text);
    await answered;
  }

  /**
   * Goes to another page of the list through the pagination below it, and returns once the folder elements of that page
   * are answered. antd's classes: the pagination has no test id, and its items are named by their number alone.
   */
  async openListPage(pageNumber: number): Promise<void> {
    const answered = this.page.waitForResponse((response) => {
      const url = new URL(response.url());
      return url.pathname === API_PATHS.FOLDER_ELEMENTS && url.searchParams.get("pageNum") === String(pageNumber);
    });
    await this.page.locator(`.ant-pagination .ant-pagination-item-${pageNumber}`).click();
    await answered;
  }

  /** The card of an app: the closest block around its name that also holds its "View" button. */
  private card(name: string): Locator {
    return this.appNamed(name).locator("xpath=ancestor::div[.//*[normalize-space(text())='View']][1]");
  }

  /** Opens the three-dots menu of an app's card (its last icon, after the app icon) and picks an entry. */
  async chooseFromMenu(appName: string, entry: string): Promise<void> {
    await this.appNamed(appName).hover();
    await this.card(appName).locator("svg").last().click();
    await this.page.getByText(entry, { exact: true }).click();
  }

  /**
   * Fills the name dialog that "Duplicate app" and "Rename app" open (the field may hold the current name) and
   * confirms it; the button is "OK" for a duplicate and "Finish" for a rename.
   */
  async confirmName(name: string, confirmButton: "OK" | "Finish"): Promise<void> {
    await this.page.locator(".ant-modal input:visible").first().fill(name);
    await this.page.getByRole("button", { name: confirmButton }).click();
  }

  /**
   * Imports an app from a JSON file through "New" > "Import". The app takes the name stored in the file; returns it.
   */
  async importFile(path: string): Promise<string> {
    const newButton = this.newButton;
    // The visible "Import" text of the menu item is covered by the Upload of `AppImport` (CreateDropdown.tsx), which takes
    // the click: Playwright refuses a click on the text ("intercepts pointer events") and a click on the menu item's centre
    // does not reach the Upload, so click the Upload wrapper itself. The item holds two `.ant-upload` elements (this div and
    // a span inside it); no role or test id names the Upload.
    const importTrigger = this.page.getByRole("menuitem", { name: "Import" }).locator(".ant-upload-select");
    // The menu animates open, and a click that lands while it moves does not start the upload; try again until the
    // file chooser opens.
    let chooser: FileChooser | undefined;
    await expect(async () => {
      if (!(await importTrigger.isVisible())) {
        await newButton.click({ timeout: IMPORT_ATTEMPT_TIMEOUT_MS });
      }
      [chooser] = await Promise.all([
        this.page.waitForEvent("filechooser", { timeout: IMPORT_ATTEMPT_TIMEOUT_MS }),
        importTrigger.click({ timeout: IMPORT_ATTEMPT_TIMEOUT_MS }),
      ]);
    }).toPass({ timeout: IMPORT_TIMEOUT_MS });
    await chooser!.setFiles(path);
    const imported = JSON.parse(readFileSync(path, "utf8")) as { applicationInfo: { name: string } };
    return imported.applicationInfo.name;
  }

  /** What a member sees in a workspace where no app is shared with them. */
  get nothingShared(): Locator {
    return this.page.getByText("Nothing here.");
  }

  /** Opens an invitation link, as the page of a signed-in user does; lands on the app list of the new workspace. */
  async openInvitation(inviteCode: string): Promise<void> {
    await this.page.goto(`/invite/${inviteCode}`);
  }

  /**
   * The "New" button of the app list, by its exact name (the sidebar's "News" button would match a substring); the page can
   * hold two "New" buttons (measured on a developer's list, SEC-R07c), so the first one. The client shows it to developers and
   * admins only (`orgDev` gate).
   */
  get newButton(): Locator {
    return this.page.getByRole("button", { name: "New", exact: true }).first();
  }

  get emptyState(): Locator {
    return this.page.getByText("You don't have any apps yet");
  }

  /** The first step of the new-user tour (react-joyride, `HomeTutorialsV2.tsx`): an alert dialog with the "Create App" title. */
  get tourDialog(): Locator {
    return this.page.getByRole("alertdialog");
  }

  get tourText(): Locator {
    return this.page.getByText(TOUR_TEXT, { exact: true });
  }

  /** The close control of the tour tooltip (`aria-label="Close"`); the tour has no footer, so it is the only way to leave it. */
  get tourClose(): Locator {
    return this.tourDialog.getByRole("button", { name: "Close" });
  }

  /** The "Workspace" tab that a plain member gets in the navigation; 3.0.0 labels it "Homepage (Org)" (measured). */
  get memberHomeTab(): Locator {
    return this.page.getByText(MEMBER_HOME_TAB, { exact: true });
  }

  /** The "Settings" entry of the navigation, offered to developers and admins only. */
  get settingsEntry(): Locator {
    return this.page.getByText("Settings", { exact: true });
  }
}
