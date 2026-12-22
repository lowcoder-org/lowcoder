import { screen, within } from "@testing-library/react";
import { trans } from "i18n";
import { stubAxios } from "test/httpBoundary.test.helpers";
import { COMPONENT_TEST_TIMEOUT_MS, componentTest, ENVIRONMENT_API_URL, makeEnvironment, renderEnvironmentsPage } from "test/environments/environments.test.helpers";
import { Environment } from "./types/environment.types";
import { useSingleEnvironmentContext } from "./context/SingleEnvironmentContext";
import EnvironmentDetail from "./EnvironmentDetail";

// The real provider only ever produces a licensed environment whose status is 'licensed' (getEnvironmentById sets
// isLicensed and licenseStatus together), so the other status tags of the overview, the missing-key tile and the "no license
// details" page are reached by giving the page those states directly. Only the hook that hands the page its data is replaced;
// the page, its tabs and the dialogs are real and the HTTP boundary is stubbed.
jest.mock("./context/SingleEnvironmentContext", () => ({ useSingleEnvironmentContext: jest.fn() }));

const ME_URL = `${ENVIRONMENT_API_URL}/api/users/me`;
const MANAGED_LIST_URL = "/api/plugins/enterprise/managed-obj/list";
const label = (key: string, params?: Record<string, string | number>) => trans(key, params);

/** The content cell under a label of the (vertical) overview table: labels and contents share their index. */
function overviewValue(labelKey: string) {
  const labels = Array.from(document.querySelectorAll(".ant-descriptions-item-label")).map((cell) => cell.textContent);
  const index = labels.indexOf(label(labelKey));
  expect(index).toBeGreaterThanOrEqual(0);
  return document.querySelectorAll(".ant-descriptions-item-content")[index] as HTMLElement;
}

function showEnvironment(environment: Environment | null, extra: { isLoading?: boolean; error?: string | null } = {}) {
  (useSingleEnvironmentContext as jest.Mock).mockReturnValue({
    environment,
    isLoading: extra.isLoading ?? false,
    error: extra.error ?? null,
    refreshEnvironment: jest.fn(),
    updateEnvironmentData: jest.fn().mockResolvedValue(environment),
  });
  stubAxios({ get: { [ME_URL]: { success: true, data: { orgAndRoles: [] } }, [MANAGED_LIST_URL]: { data: [] } } });
  return renderEnvironmentsPage(<EnvironmentDetail />);
}

describe("EnvironmentDetail states", () => {
  test.each([
    ["checking", "environments.licenseStatus_checking"],
    ["licensed", "environments.licenseStatus_licensed"],
    ["unlicensed", "environments.detail_licenseNeeded"],
    ["error", "environments.detail_setupRequired"],
    [undefined, "environments.detail_unknown"],
  ] as const)("license status %s is tagged with its translated text in the overview", (status, key) => {
    showEnvironment(makeEnvironment({ licenseStatus: status, isLicensed: true }));

    expect(within(overviewValue("environments.detail_licenseStatus")).getByText(label(key))).toBeInTheDocument();
  }, COMPONENT_TEST_TIMEOUT_MS);

  componentTest("without an API key the key tile says 'not set', and a non-master environment says no", () => {
    showEnvironment(makeEnvironment({ environmentApikey: "", isMaster: false }));

    const tile = (title: string) => screen.getByText(title, { selector: "div" }).parentElement as HTMLElement;
    expect(within(tile(label("environments.detail_apiKey"))).getByText(label("environments.detail_notSet"))).toBeInTheDocument();
    expect(within(tile(label("environments.detail_masterEnv"))).getByText(label("environments.no"))).toBeInTheDocument();
  });

  componentTest("an environment without a type shows 'unknown' in the type tile, and without a creation date in the overview", () => {
    showEnvironment(makeEnvironment({ environmentType: undefined, createdAt: "" }));

    const typeTile = screen.getByText(label("environments.detail_type"), { selector: "div" }).parentElement as HTMLElement;
    expect(within(typeTile).getByText(label("environments.detail_unknown"))).toBeInTheDocument();
    expect(within(overviewValue("environments.detail_created")).getByText(label("environments.detail_unknown"))).toBeInTheDocument();
  });

  componentTest("an environment whose license state is unknown (not explicitly false) shows the status tile as unlicensed", () => {
    showEnvironment(makeEnvironment({ isLicensed: undefined, licenseStatus: undefined }));

    const tile = screen.getByText(label("environments.detail_status"), { selector: "div" }).parentElement as HTMLElement;
    expect(within(tile).getByText(label("environments.detail_unlicensed"))).toBeInTheDocument();
    expect(screen.queryByText(label("environments.detail_licenseDetails"))).not.toBeInTheDocument();
  });

  componentTest("an environment without a name uses the generic title in the breadcrumb", () => {
    showEnvironment(makeEnvironment({ environmentName: undefined }));

    expect(screen.getByText(label("environments.detail_environmentDetail"), { selector: ".ant-breadcrumb div" })).toBeInTheDocument();
  });

  componentTest("a licensed environment without license details shows no license card", () => {
    showEnvironment(makeEnvironment({ licenseDetails: undefined }));

    expect(screen.queryByText(label("environments.detail_licenseDetails"))).not.toBeInTheDocument();
  });

  componentTest("an inactive edition is tagged inactive", () => {
    showEnvironment(makeEnvironment({ licenseDetails: { eeActive: false, remainingAPICalls: 0, eeLicenses: [], totalAPICallsLimit: 0 } }));

    expect(screen.getByText(label("environments.detail_inactive"))).toBeInTheDocument();
    expect(screen.getByText(label("environments.percentUsed", { percent: 0 }))).toBeInTheDocument();
    expect(screen.getByText(`0 ${label("environments.detail_licenses")}`)).toBeInTheDocument();
  });

  componentTest("while loading only the spinner is shown", () => {
    showEnvironment(null, { isLoading: true });

    expect(document.querySelector(".ant-spin")).toBeInTheDocument();
  });

  componentTest("an error from the context, or no environment, shows the not-found page", () => {
    const { unmount } = showEnvironment(makeEnvironment(), { error: "boom" });
    expect(screen.getByText(label("environments.detail_environmentNotFound"))).toBeInTheDocument();
    unmount();

    showEnvironment(null);

    expect(screen.getByText(label("environments.detail_environmentNotFound"))).toBeInTheDocument();
  });
});
