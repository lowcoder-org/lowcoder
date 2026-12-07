import type { APIRequestContext } from "@playwright/test";
import {
  acceptInvitation,
  createApp,
  createInvitation,
  currentUserId,
  grantAppPermission,
  publishApp,
  registerUser,
  setOrgCommonSetting,
  switchOrganization,
} from "../../src/api/client";
import {
  APP_PAGE,
  DEFAULT_HOME_PAGE_SETTING_KEY,
  RESTRICT_TO_HOME_PAGE_SETTING_KEY,
  TAGS,
  UI_PATHS,
} from "../../src/constants";
import { appDsl, button } from "../../src/dsl/builders";
import { expect, test, uniqueEmail } from "../../src/fixtures";
import { AppListPage } from "../../src/pages/AppListPage";
import { AppViewPage } from "../../src/pages/AppViewPage";
import { PROFILE_PATH, ProfilePage } from "../../src/pages/ProfilePage";

/**
 * "Keep Non-Developers on the Homepage" (#2084 item 2, `client/packages/lowcoder/src/util/homePageRestriction.tsx`): a
 * navigation restriction of the client, not access control, so nothing here asks the server to refuse the member.
 */
const TEST_ID = "e2e-home-button";
const BUTTON_TEXT = "Home app";
const HOME_APP_NAME = "e2e-home-app";

/** A published app of the workspace, set as its Default Homepage. */
async function seedHomeApp(request: APIRequestContext, orgId: string): Promise<string> {
  const dsl = appDsl([button({ id: "b1", name: "button1", text: BUTTON_TEXT, testId: TEST_ID })]);
  const { appId } = await createApp(request, { orgId, name: HOME_APP_NAME, dsl });
  await publishApp(request, appId);
  await setOrgCommonSetting(request, orgId, DEFAULT_HOME_PAGE_SETTING_KEY, appId);
  return appId;
}

test(
  "a member is sent from the app list to the workspace home app once the workspace keeps non-developers there",
  { tag: TAGS.CORE, annotation: { type: "defect", description: "D-127" } },
  async ({ page, apiUser, newUserSession }, testInfo) => {
    const appId = await seedHomeApp(page.request, apiUser.orgId);
    const member = await newUserSession();
    const memberRequest = member.context.request;
    await registerUser(memberRequest, uniqueEmail("restricted", testInfo.workerIndex));
    await acceptInvitation(memberRequest, await createInvitation(page.request, apiUser.orgId));
    await switchOrganization(memberRequest, apiUser.orgId);
    await grantAppPermission(page.request, appId, { role: "viewer", userIds: [await currentUserId(memberRequest)] });
    const memberList = new AppListPage(member.page);
    const memberView = new AppViewPage(member.page);

    await memberList.open();
    await expect(memberList.appNamed(HOME_APP_NAME), "setting off: the member sees the app list").toBeVisible();
    await expect(member.page, "setting off: the member stays on the app list").toHaveURL(UI_PATHS.APP_LIST_PATH);

    await setOrgCommonSetting(page.request, apiUser.orgId, RESTRICT_TO_HOME_PAGE_SETTING_KEY, true);

    for (const path of [UI_PATHS.APP_LIST_PATH, UI_PATHS.FOLDERS]) {
      await member.page.goto(path);
      await expect(member.page, `setting on: ${path} leads to the home app`).toHaveURL(APP_PAGE.VIEW(appId));
      await expect(
        memberView.byTestId(TEST_ID).getByRole("button", { name: BUTTON_TEXT }),
        `setting on: the home app is shown for ${path}`,
      ).toBeVisible();
    }

    const profile = new ProfilePage(member.page);
    await profile.open();
    await expect(profile.nameInput, "setting on: the profile page is shown").toBeVisible();
    await expect(member.page, "setting on: the profile page stays").toHaveURL(PROFILE_PATH);
  },
);

test("the workspace admin still sees the app list with the setting on", { tag: TAGS.CORE }, async ({ page, apiUser }) => {
  await seedHomeApp(page.request, apiUser.orgId);
  // listed only: the home app's own view does not show this name, so seeing it proves the list
  const listedName = "e2e-listed-app";
  await createApp(page.request, { orgId: apiUser.orgId, name: listedName });
  await setOrgCommonSetting(page.request, apiUser.orgId, RESTRICT_TO_HOME_PAGE_SETTING_KEY, true);
  const list = new AppListPage(page);

  await list.open();

  await expect(list.appNamed(listedName), "the admin sees the app list").toBeVisible();
  await expect(page, "the admin stays on the app list").toHaveURL(UI_PATHS.APP_LIST_PATH);
});
