import {
  ALL_APPLICATIONS_URL,
  APPLICATION_MARKETPLACE_URL,
  APPLICATION_MARKETPLACE_VIEW_URL,
  APPLICATION_VIEW_URL,
  buildAppRouteWithState,
  buildDatasourceCreateUrl,
  buildDatasourceEditUrl,
  buildEnvironmentId,
  buildEnvironmentWorkspaceId,
  buildFolderUrl,
  buildGroupId,
  buildOrgId,
  buildSubscriptionInfoLink,
  buildSubscriptionSettingsLink,
  buildSupportTicketLink,
  COMPONENT_DOC_URL,
  isAuthUnRequired,
  MARKETPLACE_URL_BY_TYPE,
  preview,
  RESTRICTED_DASHBOARD_URLS,
  USER_AUTH_URL,
  USER_PROFILE_URL,
} from "constants/routesURL";
import { stubWindowOpen } from "test/appShell/appShell.test.helpers";

const APP_ID = "app-1";

describe("route builders", () => {
  test("an application view URL is the apps path, the id and the mode", () => {
    expect(APPLICATION_VIEW_URL(APP_ID, "edit")).toBe("/apps/app-1/edit");
    expect(APPLICATION_VIEW_URL(APP_ID, "view_marketplace")).toBe("/apps/app-1/view_marketplace");
  });

  test("a marketplace view URL points at the public marketplace host", () => {
    expect(APPLICATION_MARKETPLACE_VIEW_URL(APP_ID, "view")).toBe("https://app.lowcoder.cloud/apps/app-1/view");
    expect(APPLICATION_MARKETPLACE_URL).toBe("https://app.lowcoder.cloud/apps");
  });

  test("marketplace URLs by type", () => {
    expect(MARKETPLACE_URL_BY_TYPE("local")).toBe("/marketplace/local");
    expect(MARKETPLACE_URL_BY_TYPE("lowcoder")).toBe("/marketplace/lowcoder");
  });

  test("datasource, folder, group, org, subscription, support and environment links", () => {
    expect(buildDatasourceCreateUrl("mysql")).toBe("/datasource/new/mysql");
    expect(buildDatasourceEditUrl("ds-1")).toBe("/datasource/ds-1");
    expect(buildFolderUrl("f-1")).toBe("/folder/f-1");
    expect(buildGroupId("g-1")).toBe("/setting/permission/g-1");
    expect(buildOrgId("o-1")).toBe("/setting/organization/o-1");
    expect(buildSubscriptionSettingsLink("s-1", "p-1")).toBe("/setting/subscription/details/s-1/p-1");
    expect(buildSubscriptionInfoLink("p-1")).toBe("/setting/subscription/info/p-1");
    expect(buildSupportTicketLink("t-1")).toBe("/support/details/t-1");
    expect(buildEnvironmentId("e-1")).toBe("/setting/environments/e-1");
    expect(buildEnvironmentWorkspaceId("e-1", "w-1")).toBe("/setting/environments/e-1/workspaces/w-1");
  });

  test.each([
    [true, true],
    [false, false],
  ])("an editor route carries the new user guide flag %s", (showGuide, expected) => {
    expect(buildAppRouteWithState(APP_ID, showGuide)).toEqual({
      pathname: "/apps/app-1/edit",
      state: { showNewUserGuide: expected },
    });
  });

  test("preview opens the preview of the application in a new window", () => {
    const open = stubWindowOpen();
    preview(APP_ID);
    expect(open).toHaveBeenCalledTimes(1);
    expect(open).toHaveBeenCalledWith("/apps/app-1/preview");
  });
});

describe("isAuthUnRequired", () => {
  test.each([
    ["/invite/abc", true],
    [`${USER_AUTH_URL}/login`, true],
    [USER_AUTH_URL, true],
    ["/org/o1/auth/login", true],
    ["/org/o1/auth/register", true],
    [`${COMPONENT_DOC_URL}/input`, true],
    [ALL_APPLICATIONS_URL, false],
    ["/setting", false],
    ["/org/o1/auth/forgot-password", false],
    ["/apps/auth/login/extra", false],
  ])("%s -> %s", (pathname, expected) => {
    expect(isAuthUnRequired(pathname)).toBe(expected);
  });
});

describe("RESTRICTED_DASHBOARD_URLS", () => {
  test("keeps the user profile reachable and restricts the other dashboard pages", () => {
    expect(RESTRICTED_DASHBOARD_URLS).not.toContain(USER_PROFILE_URL);
    expect(RESTRICTED_DASHBOARD_URLS).toContain(ALL_APPLICATIONS_URL);
    expect(RESTRICTED_DASHBOARD_URLS).toContain("/setting");
    expect(new Set(RESTRICTED_DASHBOARD_URLS).size).toBe(RESTRICTED_DASHBOARD_URLS.length);
  });
});
