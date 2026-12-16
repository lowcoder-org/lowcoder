import { ConfigResponseData, transToSystemConfig } from "constants/configConstants";
import { ServerAuthTypeInfo, isRouteLink } from "constants/authConstants";
import { UserConnectionSource } from "constants/userConstants";
import { GeneralLoginIcon } from "assets/icons";

const BASE: ConfigResponseData = {
  selfDomain: true,
  cloudHosting: false,
  workspaceMode: "ENTERPRISE",
  featureFlag: { enableCustomBranding: false, enableEnterpriseLogin: false, enableAuditLog: false },
};

const emailConfig = (overrides: Record<string, unknown> = {}) => ({
  authType: "FORM" as const,
  source: UserConnectionSource.email,
  sourceName: "Email",
  id: "email-id",
  enable: true,
  enableRegister: true,
  ...overrides,
});

const githubConfig = {
  authType: "GITHUB" as const,
  source: "GITHUB",
  sourceName: "GitHub",
  authorizeUrl: "https://github.example/authorize",
  clientId: "client-1",
  id: "github-id",
};

describe("transToSystemConfig", () => {
  test("without any auth config the form is disabled and no third party login exists", () => {
    const config = transToSystemConfig(BASE);
    expect(config.authConfigs).toEqual([]);
    expect(config.form).toEqual({ enableRegister: false, enableLogin: false, id: undefined, type: "EMAIL" });
    expect(config.selfDomain).toBe(true);
    expect(config.workspaceMode).toBe("ENTERPRISE");
  });

  test("the email config enables the login and register flags of the form", () => {
    const config = transToSystemConfig({ ...BASE, authConfigs: [emailConfig()] });
    expect(config.form).toEqual({ enableRegister: true, enableLogin: true, id: "email-id", type: "EMAIL" });
    // the form config is not a third party login
    expect(config.authConfigs).toEqual([]);
  });

  test.each([
    ["login only", { enable: true, enableRegister: false }, { enableLogin: true, enableRegister: false }],
    ["register only", { enable: false, enableRegister: true }, { enableLogin: false, enableRegister: true }],
    ["neither flag set", { enable: undefined, enableRegister: undefined }, { enableLogin: false, enableRegister: false }],
  ])("email flags: %s", (_name, flags, expected) => {
    const config = transToSystemConfig({ ...BASE, authConfigs: [emailConfig(flags)] });
    expect(config.form.enableLogin).toBe(expected.enableLogin);
    expect(config.form.enableRegister).toBe(expected.enableRegister);
  });

  test("an OAuth2 config becomes a third party login with the logo of its type", () => {
    const config = transToSystemConfig({ ...BASE, authConfigs: [githubConfig] });
    expect(config.authConfigs).toEqual([
      {
        logo: ServerAuthTypeInfo.GITHUB!.logo,
        icon: "",
        name: "GitHub",
        url: "https://github.example/authorize",
        sourceType: "GITHUB",
        authType: "OAUTH2",
        clientId: "client-1",
        agentId: undefined,
        id: "github-id",
      },
    ]);
    // no email config: the form stays off
    expect(config.form.enableLogin).toBe(false);
  });

  test("a generic OAuth2 login uses the icon of its source and the general logo", () => {
    const config = transToSystemConfig({
      ...BASE,
      authConfigs: [
        {
          authType: "GENERIC",
          source: "GENERIC",
          sourceName: "Company SSO",
          authorizeUrl: "https://sso.example/authorize",
          sourceIcon: "https://sso.example/icon.png",
          agentId: "agent-1",
        },
      ],
    });
    expect(config.authConfigs).toHaveLength(1);
    expect(config.authConfigs[0]).toMatchObject({
      icon: "https://sso.example/icon.png",
      name: "Company SSO",
      agentId: "agent-1",
    });
    expect(config.authConfigs[0].logo).toBe(GeneralLoginIcon);
  });

  test("the icon of a source is only used for the GENERIC type", () => {
    const config = transToSystemConfig({
      ...BASE,
      authConfigs: [{ ...githubConfig, sourceIcon: "https://example/ignored.png" }],
    });
    expect(config.authConfigs[0].icon).toBe("");
  });

  test("a GENERIC login has no logo of its type and falls back to the general logo", () => {
    const config = transToSystemConfig({
      ...BASE,
      authConfigs: [{ ...githubConfig, authType: "GENERIC" as const, source: "X", sourceName: "X" }],
    });
    expect(config.authConfigs[0].logo).toBe(GeneralLoginIcon);
  });

  test("a config of a type that is not OAuth2 and not the email source is dropped", () => {
    const config = transToSystemConfig({
      ...BASE,
      authConfigs: [{ authType: "FORM", source: "PHONE", sourceName: "Phone" }, githubConfig],
    });
    expect(config.authConfigs.map((c) => c.sourceType)).toEqual(["GITHUB"]);
  });

  test("an OAuth2 login is never a route link, because no server auth type is one", () => {
    expect(isRouteLink("GITHUB")).toBe(false);
    const config = transToSystemConfig({ ...BASE, authConfigs: [githubConfig] });
    expect(config.authConfigs[0].routeLink).toBeUndefined();
  });
});
