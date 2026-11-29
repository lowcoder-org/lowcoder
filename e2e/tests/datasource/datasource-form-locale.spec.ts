import type { Page } from "@playwright/test";
import { currentUser, updateProfile, type RegisteredUser } from "../../src/api/client";
import { TAGS } from "../../src/constants";
import { expect, test } from "../../src/fixtures";
import { DatasourcePage } from "../../src/pages/DatasourcePage";

/** The authentication types of the data source forms follow the user's language. The forms are only opened, never saved. */
const CHINESE = { language: "zh", label: "身份验证类型", section: "身份验证", options: ["无", "基本认证", "摘要认证", "OAuth 2.0（继承登录）"] };
const ENGLISH = { label: "Authentication Type", section: "Authentication", options: ["None", "Basic", "Digest", "OAuth 2.0 (Inherit from login)"] };

async function useChinese(page: Page, apiUser: RegisteredUser): Promise<void> {
  await updateProfile(page.request, { uiLanguage: CHINESE.language });
  const user = await currentUser(page.request);
  expect(user.connections?.map((connection) => connection.email), "control: the test's user").toContain(apiUser.email);
  expect(user.uiLanguage, "control: the language is stored").toBe(CHINESE.language);
}

/** Opens a type's create form and the list of its authentication types; returns the option rows. */
async function authOptions(page: Page, type: string, labels: { label: string; section: string }) {
  await new DatasourcePage(page).openNewForm(type);
  await expect(page.getByText(labels.section, { exact: true }), "control: the section is in the user's language").toBeVisible();
  // the form row and the select have no role or label link: the design system's wrapper class, picked by its label text
  await page.locator(".taco-form-item-wrapper").filter({ has: page.getByText(labels.label, { exact: true }) }).locator(".ant-select").click();
  return page.locator(".ant-select-dropdown:visible .ant-select-item-option");
}

for (const [title, type, tags] of [
  ["the GraphQL datasource form lists its authentication types in Chinese", "graphql", []],
  ["the REST API datasource form lists its authentication types in Chinese", "restApi", []],
  ["a plugin datasource form lists its authentication types in Chinese", "openApi", [TAGS.NODE_SERVICE]],
] as const) {
  test(title, { tag: [...tags] }, async ({ page, apiUser }) => {
    await useChinese(page, apiUser);

    const options = await authOptions(page, type, CHINESE);

    await expect(options).toHaveText(CHINESE.options);
  });
}

test("the datasource forms list their authentication types in English by default", async ({ page, apiUser: _user }) => {
  const options = await authOptions(page, "graphql", ENGLISH);

  await expect(options).toHaveText(ENGLISH.options);
});
