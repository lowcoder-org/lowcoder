import { ApplicationMeta } from "constants/applicationConstants";
import { User } from "constants/userConstants";
import { canEditApp, canManageApp, currentOrgAdmin, currentOrgAdminOrDev, isGroupAdmin } from "util/permissionUtils";

const ORG_ID = "org-1";
const OTHER_ORG_ID = "org-2";

const userWith = (roles: Record<string, string>, extra: Partial<User> = {}) =>
  ({ currentOrgId: ORG_ID, orgDev: false, orgRoleMap: new Map(Object.entries(roles)), ...extra }) as User;

const appOf = (role: string | undefined, orgId = ORG_ID) => ({ orgId, role }) as unknown as ApplicationMeta;

describe("currentOrgAdmin", () => {
  it.each([
    ["admin", true],
    ["super_admin", true],
    ["member", false],
    ["developer", false],
  ])("role %s in the current organization -> %s", (role, expected) => {
    expect(currentOrgAdmin(userWith({ [ORG_ID]: role }))).toBe(expected);
  });

  it("is false without a role in the current organization, even when admin elsewhere", () => {
    expect(currentOrgAdmin(userWith({ [OTHER_ORG_ID]: "admin" }))).toBe(false);
    expect(currentOrgAdmin(userWith({}))).toBe(false);
  });
});

describe("currentOrgAdminOrDev", () => {
  it("is true for a developer who is no admin", () => {
    expect(currentOrgAdminOrDev(userWith({ [ORG_ID]: "member" }, { orgDev: true }))).toBe(true);
  });

  it("is true for an admin who is no developer", () => {
    expect(currentOrgAdminOrDev(userWith({ [ORG_ID]: "admin" }))).toBe(true);
  });

  it("is false for a plain member", () => {
    expect(currentOrgAdminOrDev(userWith({ [ORG_ID]: "member" }))).toBe(false);
  });
});

describe("isGroupAdmin", () => {
  it.each([
    ["admin", true],
    ["super_admin", true],
    ["member", false],
    ["", false],
    [undefined, false],
  ])("%p -> %p", (role, expected) => {
    expect(isGroupAdmin(role)).toBe(expected);
  });
});

describe("canManageApp", () => {
  it("is false without an application", () => {
    expect(canManageApp(userWith({ [ORG_ID]: "admin" }), undefined)).toBe(false);
  });

  it("is true for the owner of the application, whatever the organization role", () => {
    expect(canManageApp(userWith({ [ORG_ID]: "member" }), appOf("owner"))).toBe(true);
  });

  it("is true for an admin of the organization that owns the application", () => {
    expect(canManageApp(userWith({ [ORG_ID]: "admin" }), appOf("viewer"))).toBe(true);
  });

  it("is false for an editor or viewer who is no admin of that organization", () => {
    expect(canManageApp(userWith({ [ORG_ID]: "member" }), appOf("editor"))).toBe(false);
    expect(canManageApp(userWith({ [ORG_ID]: "member" }), appOf("viewer"))).toBe(false);
    expect(canManageApp(userWith({ [ORG_ID]: "member" }), appOf(undefined))).toBe(false);
  });

  it("looks at the role in the organization of the application, not the current one", () => {
    expect(canManageApp(userWith({ [ORG_ID]: "admin" }), appOf("viewer", OTHER_ORG_ID))).toBe(false);
    expect(canManageApp(userWith({ [OTHER_ORG_ID]: "admin" }), appOf("viewer", OTHER_ORG_ID))).toBe(true);
  });
});

describe("canEditApp", () => {
  it("is false without an application", () => {
    expect(canEditApp(userWith({ [ORG_ID]: "admin" }), undefined)).toBe(false);
  });

  it("is true for an owner or an editor of the application", () => {
    expect(canEditApp(userWith({}), appOf("owner"))).toBe(true);
    expect(canEditApp(userWith({}), appOf("editor"))).toBe(true);
  });

  it("is true for an admin of the organization of the application", () => {
    expect(canEditApp(userWith({ [ORG_ID]: "admin" }), appOf("viewer"))).toBe(true);
  });

  it("is false for a viewer who is no admin", () => {
    expect(canEditApp(userWith({ [ORG_ID]: "member" }), appOf("viewer"))).toBe(false);
    expect(canEditApp(userWith({ [OTHER_ORG_ID]: "admin" }), appOf("viewer"))).toBe(false);
  });
});
