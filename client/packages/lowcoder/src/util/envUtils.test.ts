import { developEnv, isEEEnvironment, isEnterpriseMode, isSaasMode, isSelfDomain, localEnv } from "util/envUtils";

// the build injects these as globals (client/config/test/jest.config.js `globals`): a test sets and restores them
function withGlobal<T>(name: string, value: string, run: () => T): T {
  const original = (global as any)[name];
  (global as any)[name] = value;
  try {
    return run();
  } finally {
    (global as any)[name] = original;
  }
}

describe("environment of the build", () => {
  it.each([
    ["local", true, true],
    ["development", false, true],
    ["production", false, false],
    ["", false, false],
  ])("REACT_APP_ENV=%p -> local %p, develop %p", (env, local, develop) => {
    withGlobal("REACT_APP_ENV", env, () => {
      expect(localEnv()).toBe(local);
      expect(developEnv()).toBe(develop);
    });
  });

  it.each([
    ["enterprise", true],
    ["community", false],
    ["", false],
    ["Enterprise", false],
  ])("REACT_APP_EDITION=%p -> enterprise %p", (edition, expected) => {
    withGlobal("REACT_APP_EDITION", edition, () => {
      expect(isEEEnvironment()).toBe(expected);
    });
  });
});

describe("workspace mode helpers", () => {
  const config = (workspaceMode?: string, selfDomain?: boolean) => ({ workspaceMode, selfDomain }) as any;

  it("isSaasMode is true for the SAAS and the multi-workspace modes only", () => {
    expect(isSaasMode(config("SAAS"))).toBe(true);
    expect(isSaasMode(config("MULTIWORSPACE"))).toBe(true);
    expect(isSaasMode(config("ENTERPRISE"))).toBe(false);
    expect(isSaasMode(config("SINGLEWORKSPACE"))).toBe(false);
    expect(isSaasMode(config(undefined))).toBe(false);
    expect(isSaasMode(undefined)).toBe(false);
  });

  it("isEnterpriseMode is true for the enterprise and the single-workspace modes only", () => {
    expect(isEnterpriseMode(config("ENTERPRISE"))).toBe(true);
    expect(isEnterpriseMode(config("SINGLEWORKSPACE"))).toBe(true);
    expect(isEnterpriseMode(config("SAAS"))).toBe(false);
    expect(isEnterpriseMode(config("MULTIWORSPACE"))).toBe(false);
    expect(isEnterpriseMode(undefined)).toBe(false);
  });

  it("the two modes never overlap", () => {
    for (const mode of ["SAAS", "MULTIWORSPACE", "ENTERPRISE", "SINGLEWORKSPACE"]) {
      expect(isSaasMode(config(mode)) && isEnterpriseMode(config(mode))).toBe(false);
    }
  });

  it("isSelfDomain reads the flag of the config, and is undefined without one", () => {
    expect(isSelfDomain(config("SAAS", true))).toBe(true);
    expect(isSelfDomain(config("SAAS", false))).toBe(false);
    expect(isSelfDomain(undefined)).toBeUndefined();
  });
});
