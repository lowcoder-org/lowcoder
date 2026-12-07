import type { Page } from "@playwright/test";
import { signIn, updateProfile, type RegisteredUser } from "../../src/api/client";
import { UI_PATHS } from "../../src/constants";
import { expect, test } from "../../src/fixtures";
import { AppListPage } from "../../src/pages/AppListPage";
import { UserMenu } from "../../src/pages/UserMenu";

/** Which UI language the browser shows around a sign-out and the next sign-in (#887). */

/** The sign-out entry of the avatar menu in Chinese (`profile.logout`, `client/packages/lowcoder/src/i18n/locales/zh.ts`). */
const ZH_LOG_OUT = "退出登录";
/** The same entry in English (`profile.logout`, `en.ts`). */
const EN_LOG_OUT = "Log Out";
/**
 * The e-mail field of the sign-in page in Chinese (`userAuth.inputEmail`, `zh.ts`); `LoginPage` locates the English one,
 * "Please enter your email".
 */
const ZH_EMAIL_PLACEHOLDER = "请输入您的电子邮件";
/** The browser's storage key of the language (`client/packages/lowcoder/src/util/uiLanguageStorage.ts`). */
const UI_LANGUAGE_KEY = "lowcoder_uiLanguage";
/**
 * A window property of this spec that holds what the stored language was when the current document started:
 * lowcoder-core reads the key once, when its module loads (`client/packages/lowcoder-core/src/i18n/index.tsx`).
 */
const START_LANGUAGE_PROPERTY = "e2eStartUiLanguage";

/** Makes the signed-in user of `page` a Chinese one, and signs out through the avatar menu of its app list. */
async function signOutAsChineseUser(page: Page, user: RegisteredUser): Promise<void> {
  await updateProfile(page.request, { uiLanguage: "zh" });
  const list = new AppListPage(page);
  const menu = new UserMenu(page);
  await list.open();
  await page.getByTitle(user.email).first().click();
  await expect(page.getByText(ZH_LOG_OUT, { exact: true }), "control: the UI is Chinese").toBeVisible();
  // a fresh page, whose menu is closed
  await list.open();

  await menu.signOutWithLabel(user.email, ZH_LOG_OUT);

  await expect(page, "signed out").toHaveURL(UI_PATHS.LOGIN);
  // by role, whatever the language: the page after the sign-out has drawn its form before the test goes on
  await expect(page.getByRole("textbox").first(), "the sign-in form is shown").toBeVisible();
}

test(
  "the sign-in page after a sign-out keeps the user's language",
  { annotation: { type: "defect", description: "D-121" } },
  async ({ page, apiUser }) => {
    await signOutAsChineseUser(page, apiUser);

    await expect(page.getByPlaceholder(ZH_EMAIL_PLACEHOLDER)).toBeVisible();
  },
);

test("the account's language replaces a kept language at sign-in", async ({ page, apiUser, actor }) => {
  await signOutAsChineseUser(page, apiUser);
  const english = await actor("en");
  await updateProfile(english.request, { uiLanguage: "en" });
  await page.addInitScript(
    ([property, key]) => {
      (window as unknown as Record<string, string | null>)[property!] = localStorage.getItem(key!);
    },
    [START_LANGUAGE_PROPERTY, UI_LANGUAGE_KEY],
  );

  // through the API: the sign-in page may be in either language
  await signIn(page.request, english.email);
  await new AppListPage(page).open();
  await page.getByTitle(english.email).first().click();

  await expect(page.getByText(EN_LOG_OUT, { exact: true }), "the account's language").toBeVisible();
  await expect
    .poll(() => page.evaluate((property) => (window as unknown as Record<string, string | null>)[property], START_LANGUAGE_PROPERTY), {
      message: "the page the user sees also started in the account's language",
    })
    .toBe("en");
});
