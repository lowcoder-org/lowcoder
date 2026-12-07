import type { Page } from "@playwright/test";
import { API_PATHS } from "../../src/constants";
import { expect, test } from "../../src/fixtures";
import { AppListPage } from "../../src/pages/AppListPage";

/** The app list page object against a stub page served on the app's origin: no app is created. */
const STUB_PATH = "/e2e-app-list-stub";
const DEBOUNCE_MS = 100;

/** A search box whose script asks `answerPath` for what was typed, first for all but the last character. */
const searchPage = (answerPath: string): string => `<input aria-label="Search"><script>
  document.querySelector("input").addEventListener("input", (event) => {
    const value = event.target.value;
    setTimeout(() => fetch("${answerPath}?name=" + encodeURIComponent(value.slice(0, -1))), ${DEBOUNCE_MS});
    setTimeout(() => fetch("${answerPath}?name=" + encodeURIComponent(value)), ${2 * DEBOUNCE_MS});
  });
</script>`;

async function serve(page: Page, path: string, html: string, answerPath: string): Promise<string[]> {
  const answered: string[] = [];
  await page.route(`**${answerPath}**`, async (route) => {
    await route.fulfill({ contentType: "application/json", body: "{}" });
    answered.push(new URL(route.request().url()).search);
  });
  await page.route(`**${path}`, (route) => route.fulfill({ contentType: "text/html", body: html }));
  return answered;
}

test.describe("AppListPage list helpers", () => {
  for (const [label, answerPath] of [["the folder elements", API_PATHS.FOLDER_ELEMENTS], ["the application list", API_PATHS.APPLICATION_LIST]] as const) {
    test(`search returns only on the answer for the whole text from ${label}`, async ({ page }) => {
      const answered = await serve(page, STUB_PATH, searchPage(answerPath), answerPath);
      await page.goto(STUB_PATH);

      await new AppListPage(page).search("abc", answerPath);

      expect(answered, "the partial search was answered first").toEqual(["?name=ab", "?name=abc"]);
    });
  }

  test("openTrash goes to the trash and waits for its list", async ({ page }) => {
    const html = `<script>fetch("${API_PATHS.APPLICATION_LIST}?applicationStatus=RECYCLED");</script>`;
    const answered = await serve(page, "/trash", html, API_PATHS.APPLICATION_LIST);

    await new AppListPage(page).openTrash();

    expect(new URL(page.url()).pathname).toBe("/trash");
    expect(answered).toEqual(["?applicationStatus=RECYCLED"]);
  });

  test("openListPage clicks the page number and returns on the answer for that page", async ({ page }) => {
    const html = `<ul class="ant-pagination"><li class="ant-pagination-item ant-pagination-item-2">2</li></ul><script>
      document.querySelector("li").addEventListener("click", () => {
        setTimeout(() => fetch("${API_PATHS.FOLDER_ELEMENTS}?pageNum=1"), ${DEBOUNCE_MS});
        setTimeout(() => fetch("${API_PATHS.FOLDER_ELEMENTS}?pageNum=2"), ${2 * DEBOUNCE_MS});
      });
    </script>`;
    const answered = await serve(page, STUB_PATH, html, API_PATHS.FOLDER_ELEMENTS);
    await page.goto(STUB_PATH);

    await new AppListPage(page).openListPage(2);

    expect(answered, "the answer of another page came first").toEqual(["?pageNum=1", "?pageNum=2"]);
  });

  test("showListView, nameHeader, listRowKeys and listNameCell read the table view", async ({ page }) => {
    await page.setContent(`<span title="List view" onclick="document.querySelector('table').hidden = false">l</span>
      <table hidden><thead><tr><th>Name</th><th>Type</th></tr></thead><tbody class="ant-table-tbody">
        <tr class="ant-table-row" data-row-key="b"><td>Beta</td><td>app</td></tr>
        <tr class="ant-table-row" data-row-key="a"><td>Alpha</td><td>app</td></tr>
      </tbody></table>`);
    const list = new AppListPage(page);

    await list.showListView();

    await expect(list.nameHeader).toHaveCount(1);
    expect(await list.listRowKeys()).toEqual(["b", "a"]);
    await expect(list.listNameCell("a")).toHaveText("Alpha");
  });
});
