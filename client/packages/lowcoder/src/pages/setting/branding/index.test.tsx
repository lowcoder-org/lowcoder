import { screen, waitFor } from "@testing-library/react";
import { ReduxActionTypes } from "constants/reduxActionConstants";
import { trans } from "i18n";
import { stubAxios } from "test/httpBoundary.test.helpers";
import {
  makeUser,
  mergeSlices,
  ORG_ID,
  renderThemePage,
  SETTING_TIMEOUT_MS,
  userSlice,
} from "test/settingTheme/settingTheme.test.helpers";
import { Branding } from "./index";

const BRANDING_URL = "/api/plugins/enterprise/branding?orgId=";
const ACTIVE_LICENSE = { eeActive: true, remainingAPICalls: 5 };

const slice = (enterprise: Record<string, unknown>, org: Record<string, unknown> = {}) =>
  mergeSlices(userSlice(makeUser("admin")), { ui: { enterprise: { enterprise }, org } } as any);

function renderBranding(enterprise: Record<string, unknown>, org: Record<string, unknown> = {}) {
  stubAxios({ get: { [BRANDING_URL]: { config_set: "{}" } } });
  return renderThemePage(<Branding />, { preloadedState: slice(enterprise, org) });
}

describe("Branding page", () => {
  it("shows the settings form when the licence is active and has API calls left", async () => {
    renderBranding(ACTIVE_LICENSE);
    expect(await screen.findByText(trans("branding.saveButton"))).toBeInTheDocument();
    expect(screen.queryByText(trans("enterprise.BrandingIntroTitle"))).not.toBeInTheDocument();
  }, SETTING_TIMEOUT_MS);

  it.each([
    ["an inactive licence", { eeActive: false, remainingAPICalls: 5 }],
    ["an active licence without API calls left", { eeActive: true, remainingAPICalls: 0 }],
    ["the default enterprise state (inactive, no calls)", {}],
  ])("shows the promotion instead of the form for %s", (_label, enterprise) => {
    renderBranding(enterprise);
    expect(screen.getByText(trans("enterprise.BrandingIntroTitle"))).toBeInTheDocument();
    expect(screen.queryByText(trans("branding.saveButton"))).not.toBeInTheDocument();
  });

  describe("promotion", () => {
    const INACTIVE = { eeActive: false, remainingAPICalls: 0 };

    it("asks for the API usage of the current month and of the last month, for the user's organization", () => {
      const { actionsOfType } = renderBranding(INACTIVE);
      expect(actionsOfType(ReduxActionTypes.FETCH_ORG_API_USAGE).map((action) => action.payload)).toEqual([{ orgId: ORG_ID }]);
      expect(actionsOfType(ReduxActionTypes.FETCH_ORG_LAST_MONTH_API_USAGE).map((action) => action.payload)).toEqual([{ orgId: ORG_ID }]);
    });

    it("shows the loading text while the usage is zero", () => {
      renderBranding(INACTIVE, { apiUsage: 0, lastMonthApiUsage: 0 });
      const section = screen.getByText(new RegExp(trans("advanced.overallAPIConsumption"))).closest("div") as HTMLElement;
      expect(section.textContent).toContain(`${trans("advanced.overallAPIConsumption")} : ${trans("enterprise.loadingApiUsage")}`);
      expect(section.textContent).toContain(`${trans("advanced.lastMonthAPIConsumption")} : ${trans("enterprise.loadingApiUsage")}`);
    });

    it("shows the usage with thousands separators and at most two decimals", () => {
      renderBranding(INACTIVE, { apiUsage: 1234567.891, lastMonthApiUsage: 42 });
      const section = screen.getByText(new RegExp(trans("advanced.overallAPIConsumption"))).closest("div") as HTMLElement;
      expect(section.textContent).toContain(`${trans("advanced.overallAPIConsumption")} : 1,234,567.89 ${trans("enterprise.apiUsage")}`);
      expect(section.textContent).toContain(`${trans("advanced.lastMonthAPIConsumption")} : 42 ${trans("enterprise.apiUsage")}`);
    });
  });
});
