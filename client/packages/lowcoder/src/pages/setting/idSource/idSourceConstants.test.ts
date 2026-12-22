import { authConfig, AuthType, authTypeDisabled, FreeTypes, IdSource, ManualSyncTypes } from "./idSourceConstants";

describe("idSourceConstants", () => {
  it("has a form definition for every login type the list shows", () => {
    for (const type of IdSource) {
      expect(authConfig[type]).toEqual(expect.objectContaining({ sourceValue: type, form: expect.any(Object) }));
    }
  });

  it("asks the email login for no fields and the other providers for their credentials", () => {
    expect(Object.keys(authConfig[AuthType.Form].form)).toEqual([]);
    expect(Object.keys(authConfig[AuthType.Github].form)).toEqual(["clientId", "clientSecret"]);
    expect(Object.keys(authConfig[AuthType.KeyCloak].form)).toEqual(["clientId", "clientSecret", "baseUrl", "realm", "scope"]);
    expect(authConfig[AuthType.Github].form.clientSecret).toEqual(expect.objectContaining({ isPassword: true }));
  });

  it("marks only the generic provider's identity, endpoint and toggle fields as such", () => {
    const form = authConfig[AuthType.Generic].form as Record<string, any>;

    expect(form.sourceIcon).toEqual(expect.objectContaining({ isIcon: true, isRequire: true }));
    expect(form.sourceDescription.isRequire).toBe(false);
    expect(form.userInfoIntrospection).toEqual(expect.objectContaining({ isSwitch: true, isRequire: false }));
    expect(form.userCanSelectAccounts.isSwitch).toBe(true);
    expect(form.source.isList).toBe(true);
    expect(form.sourceCategory.options.map((option: { value: string }) => option.value)).toEqual([
      "ENTERPISE_ENTITY",
      "CLOUD_SERVICES",
      "SOCIAL_MEDIA",
      "DEVELOPMENT",
      "TOOLS_AND_PRODUCTIVITY",
    ]);
  });

  it.each(FreeTypes)("does not disable the free login type %s, with or without enterprise login", (type) => {
    expect(authTypeDisabled(type)).toBe(false);
    expect(authTypeDisabled(type, true)).toBe(false);
  });

  it("disables a login type that is not free", () => {
    expect(authTypeDisabled("LDAP" as AuthType)).toBe(true);
    expect(authTypeDisabled("LDAP" as AuthType, true)).toBe(true);
  });

  it("syncs no address book for any provider", () => {
    expect(ManualSyncTypes).toEqual([]);
  });
});
