import { screen, waitFor, within } from "@testing-library/react";
import { trans } from "i18n";
import { rejection, stubAxios } from "test/httpBoundary.test.helpers";
import { setupUser } from "test/user.test.helpers";
import {
  COMPONENT_TEST_TIMEOUT_MS,
  componentTest,
  ENVIRONMENT_API_URL,
  makeEnvironment,
  removeHubspotScriptAfterTest,
  renderEnvironmentsPage,
  silenceConsole,
  spyHistoryPush,
} from "test/environments/environments.test.helpers";
import UnlicensedEnvironmentView from "./UnlicensedEnvironmentView";

const label = (key: string) => trans(key);
const LIST_PATH = "/setting/environments";

const unlicensed = (overrides = {}) =>
  makeEnvironment({ isLicensed: false, licenseStatus: "unlicensed", licenseError: "License service not available", ...overrides });

const renderView = (environment = unlicensed()) => {
  removeHubspotScriptAfterTest();
  const onEditClick = jest.fn();
  const view = renderEnvironmentsPage(<UnlicensedEnvironmentView environment={environment} onEditClick={onEditClick} />);
  return { ...view, onEditClick };
};

describe("UnlicensedEnvironmentView", () => {
  componentTest("shows the license error as title, the description for the status, and the help text", () => {
    renderView(unlicensed());

    expect(screen.getByRole("heading", { name: "License service not available" })).toBeInTheDocument();
    expect(screen.getByText(label("environments.unlicensed_unlicensedDescription"))).toBeInTheDocument();
    expect(screen.getByText(label("environments.unlicensed_helpText"))).toBeInTheDocument();
  });

  test.each([
    ["unlicensed", "close-circle", "environments.unlicensed_unlicensedDescription", "environments.unlicensed_missing"],
    ["error", "exclamation-circle", "environments.unlicensed_errorDescription", "environments.unlicensed_error"],
    ["checking", "warning", "environments.unlicensed_defaultDescription", "environments.unlicensed_missing"],
    [undefined, "warning", "environments.unlicensed_defaultDescription", "environments.unlicensed_missing"],
  ] as const)("license status %s gets its icon, description and issue tile", (status, iconName, descriptionKey, issueKey) => {
    const { container } = renderView(unlicensed({ licenseStatus: status }));

    // the large status icon is the one with a 48px font size
    const bigIcon = container.querySelector('.anticon[style*="48px"]');
    expect(bigIcon).toHaveAttribute("aria-label", iconName);
    expect(screen.getByText(label(descriptionKey))).toBeInTheDocument();
    const issueTile = screen.getByText(label("environments.unlicensed_licenseIssue")).parentElement as HTMLElement;
    expect(within(issueTile).getByText(label(issueKey))).toBeInTheDocument();
  }, COMPONENT_TEST_TIMEOUT_MS);

  componentTest("the type tile shows the stage, or 'unknown' without one, and the status tile says unlicensed", () => {
    const { unmount } = renderView(unlicensed({ environmentType: "PROD" }));
    const typeTile = screen.getByText(label("environments.unlicensed_type")).parentElement as HTMLElement;
    expect(within(typeTile).getByText("PROD")).toBeInTheDocument();
    const statusTile = screen.getByText(label("environments.unlicensed_status")).parentElement as HTMLElement;
    expect(within(statusTile).getByText(label("environments.detail_unlicensed"))).toBeInTheDocument();
    unmount();

    renderView(unlicensed({ environmentType: undefined }));

    const tile = screen.getByText(label("environments.unlicensed_type")).parentElement as HTMLElement;
    expect(within(tile).getByText(label("environments.detail_unknown"))).toBeInTheDocument();
  });

  componentTest("the master tile follows the environment", () => {
    const { unmount } = renderView(unlicensed({ isMaster: true }));
    let tile = screen.getByText(label("environments.unlicensed_masterEnv")).parentElement as HTMLElement;
    expect(within(tile).getByText(label("environments.yes"))).toBeInTheDocument();
    unmount();

    renderView(unlicensed({ isMaster: false }));

    tile = screen.getByText(label("environments.unlicensed_masterEnv")).parentElement as HTMLElement;
    expect(within(tile).getByText(label("environments.no"))).toBeInTheDocument();
  });

  componentTest("the breadcrumb shows the environment name, or the generic detail title without one", () => {
    const { unmount } = renderView(unlicensed({ environmentName: "Staging" }));
    expect(screen.getAllByText("Staging").length).toBeGreaterThan(0);
    unmount();

    renderView(unlicensed({ environmentName: undefined }));

    expect(screen.getByText(label("environments.detail_environmentDetail"))).toBeInTheDocument();
  });

  componentTest("the breadcrumb link and the back button both go to the environments list", async () => {
    const user = setupUser();
    const push = spyHistoryPush();
    renderView();

    await user.click(screen.getByText(label("environments.title")));
    await user.click(screen.getByRole("button", { name: new RegExp(label("environments.unlicensed_backToEnvironments")) }));

    expect(push.mock.calls).toEqual([[LIST_PATH], [LIST_PATH]]);
  });

  componentTest("both edit buttons (header and card) call onEditClick", async () => {
    const user = setupUser();
    const { onEditClick } = renderView();

    const editButtons = screen.getAllByRole("button", { name: new RegExp(label("environments.unlicensed_editEnvironment")) });
    expect(editButtons).toHaveLength(2);
    for (const button of editButtons) {
      await user.click(button);
    }

    expect(onEditClick).toHaveBeenCalledTimes(2);
  });

  componentTest("closing the contact dialog hides it again", async () => {
    const user = setupUser();
    stubAxios({ get: { [`${ENVIRONMENT_API_URL}/api/configs/deploymentId`]: rejection(new Error("down")) } });
    silenceConsole("error");
    renderView();
    await user.click(screen.getByRole("button", { name: label("environments.unlicensed_contactLowcoderTeam") }));
    const dialog = await screen.findByRole("dialog");

    await user.click(within(dialog).getByRole("button", { name: "Close" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  componentTest("the contact button opens the contact dialog for this environment", async () => {
    const user = setupUser();
    stubAxios({ get: { [`${ENVIRONMENT_API_URL}/api/configs/deploymentId`]: "dep-1" } });
    renderView(unlicensed({ environmentName: "Staging" }));

    await user.click(screen.getByRole("button", { name: label("environments.unlicensed_contactLowcoderTeam") }));

    expect(await screen.findByText(label("enterprise.requestLicense"))).toBeInTheDocument();
  });
});
