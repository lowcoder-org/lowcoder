import { orgLoginPath, TEST_PASSWORD, UI_PATHS } from "../../src/constants";
import { expect, test } from "../../src/fixtures";
import { AppListPage } from "../../src/pages/AppListPage";
import { LoginPage, SAVED_DESTINATION_STORAGE_KEY, savedDestinationValue } from "../../src/pages/LoginPage";

const GENERAL_LOGIN_PATH = "/user/auth/login";
const DESTINATION = "https://other.example/a b?x=1&y=2";

/** Unit tests of the sign-in page object's saved-destination helpers. */
test.describe("LoginPage saved destination", () => {
  test("the stored value is the JSON the client writes: an encoded redirectUrl and a null loginType", () => {
    const value = JSON.parse(savedDestinationValue(DESTINATION)) as Record<string, unknown>;

    expect(value).toEqual({ redirectUrl: encodeURIComponent(DESTINATION), loginType: null });
    expect(decodeURIComponent(value.redirectUrl as string), "it decodes to the address").toBe(DESTINATION);
  });

  test("rememberDestination writes the key the page reads, and savedDestination reads it back", async ({ page }) => {
    const login = new LoginPage(page);
    await login.open();
    expect(await login.savedDestination(), "before: nothing is stored").toBeNull();

    await login.rememberDestination(DESTINATION);

    expect(await page.evaluate((key) => window.sessionStorage.getItem(key), SAVED_DESTINATION_STORAGE_KEY), "the raw entry").toBe(
      savedDestinationValue(DESTINATION),
    );
    expect(await login.savedDestination(), "the decoded address").toBe(DESTINATION);
  });

  test("signInOnAnyPage signs in on the general sign-in page and on the sign-in page of a workspace", async ({ actor, newUserSession }) => {
    const user = await actor("anypage");
    for (const [description, path] of [
      ["the general page", GENERAL_LOGIN_PATH],
      ["the workspace page", orgLoginPath(user.orgId)],
    ] as const) {
      const visitor = await newUserSession();
      await visitor.page.goto(path);

      await new LoginPage(visitor.page).signInOnAnyPage(user.email, TEST_PASSWORD);

      await expect(visitor.page, `${description}: the visitor reaches the app list`).toHaveURL(UI_PATHS.APP_LIST);
      await expect(new AppListPage(visitor.page).title, `${description}: the app list is shown`).toBeVisible();
    }
  });
});
