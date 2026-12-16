import { defaultUser } from "constants/userConstants";
import { SystemConfig } from "constants/configConstants";
import { customerService, showCustomerServicePanel, showHelpDropdown, showSwitchOrg } from "./customerService";

const configOf = (workspaceMode: string) => ({ workspaceMode } as unknown as SystemConfig);

describe("customerService", () => {
  it("has no customer service panel in this edition", () => {
    expect(customerService).toBeUndefined();
    expect(showCustomerServicePanel()).toBeUndefined();
  });

  it.each([
    ["SAAS", true],
    ["MULTIWORSPACE", true],
    ["ENTERPRISE", false],
    ["SINGLEWORKSPACE", false],
  ])("showSwitchOrg is %s -> %s", (mode, expected) => {
    expect(showSwitchOrg(defaultUser, configOf(mode))).toBe(expected);
  });

  it("showSwitchOrg is false without a config", () => {
    expect(showSwitchOrg(defaultUser)).toBe(false);
  });

  it("showHelpDropdown follows the edit flag", () => {
    expect(showHelpDropdown(true)).toBe(true);
    expect(showHelpDropdown(false)).toBe(false);
  });
});
