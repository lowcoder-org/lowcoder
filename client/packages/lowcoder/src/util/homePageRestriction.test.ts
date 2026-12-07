import { ADMIN_ROLE, MEMBER_ROLE, SUPER_ADMIN_ROLE } from "constants/orgConstants";
import { defaultUser, User } from "constants/userConstants";
import { dashboardRedirectOf, RESTRICT_NON_DEVELOPERS_TO_HOME_PAGE } from "./homePageRestriction";

const ORG_ID = "org1";
const OTHER_ORG_ID = "org2";
const HOME_APP_ID = "homeApp1";
const HOME_URL = `/apps/${HOME_APP_ID}/view`;
const RESTRICTING = { defaultHomePage: HOME_APP_ID, [RESTRICT_NON_DEVELOPERS_TO_HOME_PAGE]: true };

/** A signed-in user of ORG_ID with the given role in it. */
const userWith = (role: string, orgDev = false): User => ({
  ...defaultUser,
  id: "user1",
  isAnonymous: false,
  currentOrgId: ORG_ID,
  orgDev,
  orgRoleMap: new Map([[ORG_ID, role]]) as User["orgRoleMap"],
});

function redirectOf(name: string, user: User, settings: Parameters<typeof dashboardRedirectOf>[1]) {
  const result = dashboardRedirectOf(user, settings);
  console.log("[homePageRestriction]", name, {
    input: { isAnonymous: user.isAnonymous, orgDev: user.orgDev, role: user.orgRoleMap.get(user.currentOrgId), settings },
    result,
  });
  return result;
}

/** Where a member of a workspace is sent instead of a dashboard page (#2084 item 2). */
describe("dashboardRedirectOf", () => {
  test("sends a member to the default homepage when the setting is on", () => {
    expect(redirectOf("member", userWith(MEMBER_ROLE), RESTRICTING)).toBe(HOME_URL);
  });

  test("leaves a developer on the dashboard", () => {
    expect(redirectOf("developer", userWith(MEMBER_ROLE, true), RESTRICTING)).toBeNull();
  });

  test.each([ADMIN_ROLE, SUPER_ADMIN_ROLE])("leaves a user with the role %s on the dashboard", (role) => {
    expect(redirectOf(role, userWith(role), RESTRICTING)).toBeNull();
  });

  test("restricts a user who is admin of another workspace only", () => {
    const user = userWith(MEMBER_ROLE);
    user.orgRoleMap.set(OTHER_ORG_ID, ADMIN_ROLE);

    expect(redirectOf("admin elsewhere", user, RESTRICTING)).toBe(HOME_URL);
  });

  test.each([
    ["off", { defaultHomePage: HOME_APP_ID, restrictNonDevelopersToHomePage: false }],
    ["null", { defaultHomePage: HOME_APP_ID, restrictNonDevelopersToHomePage: null }],
    ["missing", { defaultHomePage: HOME_APP_ID }],
    ["the string \"true\"", { defaultHomePage: HOME_APP_ID, restrictNonDevelopersToHomePage: "true" as never }],
  ])("restricts nobody when the setting is %s", (name, settings) => {
    expect(redirectOf(`setting ${name}`, userWith(MEMBER_ROLE), settings)).toBeNull();
  });

  test("restricts nobody before the workspace settings are known", () => {
    expect(redirectOf("no settings", userWith(MEMBER_ROLE), undefined)).toBeNull();
  });

  test.each([null, undefined, "", "   "])("restricts nobody when the default homepage is %j", (defaultHomePage) => {
    const settings = { ...RESTRICTING, defaultHomePage };

    expect(redirectOf(`homepage ${JSON.stringify(defaultHomePage)}`, userWith(MEMBER_ROLE), settings)).toBeNull();
  });

  // The common-settings endpoint stores any JSON value, so the homepage is not necessarily a text.
  test.each([5, true, {}, ["homeApp1"]])("restricts nobody when the default homepage is not a text: %j", (value) => {
    const settings = { ...RESTRICTING, defaultHomePage: value as never };

    expect(redirectOf(`member, homepage ${JSON.stringify(value)}`, userWith(MEMBER_ROLE), settings)).toBeNull();
    expect(redirectOf(`admin, homepage ${JSON.stringify(value)}`, userWith(ADMIN_ROLE), settings)).toBeNull();
  });

  test("does not restrict an anonymous user", () => {
    expect(redirectOf("anonymous", { ...defaultUser }, RESTRICTING)).toBeNull();
  });
});
