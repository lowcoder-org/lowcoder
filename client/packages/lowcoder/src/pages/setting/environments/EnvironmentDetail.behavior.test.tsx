import { screen, waitFor, within } from "@testing-library/react";
import { trans } from "i18n";
import { rejection, stubAxios } from "test/httpBoundary.test.helpers";
import { setupUser } from "test/user.test.helpers";
import {
  componentTest,
  ENVIRONMENT_API_URL,
  ENVIRONMENT_ID,
  makeEnvironment,
  renderEnvironmentsPage,
  silenceConsole,
  spyHistoryPush,
} from "test/environments/environments.test.helpers";
import { SingleEnvironmentProvider } from "./context/SingleEnvironmentContext";
import EnvironmentDetail from "./EnvironmentDetail";

// EnvironmentDetail.test.tsx (mocked context) covers the secret-free logging of a failed update; this file renders the page
// with the real provider, tabs and edit dialog and only the HTTP boundary replaced.

const ENVIRONMENTS_URL = "/api/plugins/enterprise/environments";
const BY_ID_URL = `${ENVIRONMENTS_URL}?environmentId=${ENVIRONMENT_ID}`;
const LICENSE_URL = `${ENVIRONMENT_API_URL}/api/plugins/enterprise/license`;
const ME_URL = `${ENVIRONMENT_API_URL}/api/users/me`;
const MANAGED_LIST_URL = "/api/plugins/enterprise/managed-obj/list";
const GROUPS_URL = `${ENVIRONMENT_API_URL}/api/groups/list`;
const LIST_PATH = "/setting/environments";
const label = (key: string, params?: Record<string, string | number>) => trans(key, params);

const LICENSE = {
  eeActive: true,
  remainingAPICalls: 250,
  eeLicenses: [
    { uuid: "abcdef0123456789", customerId: "cust-1", customerName: "Acme", apiCallsLimit: 600 },
    { uuid: "fedcba9876543210", customerId: "cust-2", customerName: "Globex", apiCallsLimit: 400 },
  ],
};
const ORGS = { success: true, data: { orgAndRoles: [{ role: "admin", org: { id: "o1", name: "Sales", state: "ACTIVE", gid: "g1", createTime: 1 } }] } };

const routes = (environment = makeEnvironment({ environmentName: "Staging" }), license: object = LICENSE) => ({
  get: {
    [BY_ID_URL]: { data: environment },
    [LICENSE_URL]: license,
    [ME_URL]: ORGS,
    [MANAGED_LIST_URL]: { data: [] },
    [GROUPS_URL]: { data: [] },
  },
});

const renderDetail = () =>
  renderEnvironmentsPage(
    <SingleEnvironmentProvider>
      <EnvironmentDetail />
    </SingleEnvironmentProvider>,
    { route: `/environments/${ENVIRONMENT_ID}`, path: "/environments/:envId", environments: [makeEnvironment()] }
  );

describe("EnvironmentDetail with the real provider", () => {
  componentTest("shows a spinner while the environment loads", () => {
    stubAxios(routes());

    renderDetail();

    expect(document.querySelector(".ant-spin")).toBeInTheDocument();
    expect(screen.queryByText("Staging")).not.toBeInTheDocument();
  });

  componentTest("an environment that cannot be loaded shows the not-found page, whose button returns to the list", async () => {
    const user = setupUser();
    const push = spyHistoryPush();
    stubAxios({ get: { [BY_ID_URL]: rejection(new Error("gone")) } });
    silenceConsole("error");
    renderDetail();

    expect(await screen.findByText(label("environments.detail_environmentNotFound"))).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: new RegExp(label("environments.detail_returnToEnvironmentsList")) }));

    expect(push).toHaveBeenCalledWith(LIST_PATH);
  });

  componentTest("an environment whose license check fails shows the unlicensed view with the reason", async () => {
    stubAxios(routes(makeEnvironment({ environmentName: "Staging" }), { eeActive: false, remainingAPICalls: 0, eeLicenses: [] }));

    renderDetail();

    expect(await screen.findByText(label("environments.unlicensed_unlicensedDescription"))).toBeInTheDocument();
    expect(screen.getByText(label("environments.unlicensed_contactLowcoderTeam"))).toBeInTheDocument();
  });

  describe("a licensed environment", () => {
    componentTest("shows header, the four tiles, the overview and the license details", async () => {
      stubAxios(routes(makeEnvironment({ environmentName: "Staging", environmentType: "PROD", isMaster: true, environmentFrontendUrl: "https://app.example.com", createdAt: "2024-03-05T10:00:00.000Z" })));

      renderDetail();

      expect(await screen.findByRole("heading", { name: "Staging" })).toBeInTheDocument();
      const tile = (title: string) => screen.getByText(title, { selector: "div" }).parentElement as HTMLElement;
      expect(within(tile(label("environments.detail_type"))).getByText("PROD")).toBeInTheDocument();
      expect(within(tile(label("environments.detail_status"))).getByText(label("environments.detail_licensed"))).toBeInTheDocument();
      expect(within(tile(label("environments.detail_apiKey"))).getByText(label("environments.detail_configured"))).toBeInTheDocument();
      expect(within(tile(label("environments.detail_masterEnv"))).getByText(label("environments.yes"))).toBeInTheDocument();
      expect(screen.getByRole("link", { name: /app\.example\.com/ })).toHaveAttribute("href", "https://app.example.com");
      expect(screen.getByText(label("environments.licenseStatus_licensed"), { selector: ".ant-tag span" })).toBeInTheDocument();
      expect(screen.getByText(new Date("2024-03-05T10:00:00.000Z").toLocaleDateString())).toBeInTheDocument();
    });

    componentTest("the license card shows the remaining calls, the total limit with its licence count, and the edition status", async () => {
      stubAxios(routes());
      renderDetail();
      await screen.findByText(label("environments.detail_licenseDetails"));

      expect(screen.getByText("250")).toBeInTheDocument();
      // 600 + 400, formatted by the page with the host locale
      expect(screen.getByText((1000).toLocaleString())).toBeInTheDocument();
      expect(screen.getByText(`2 ${label("environments.detail_licenses")}`)).toBeInTheDocument();
      expect(screen.getByText(label("environments.percentUsed", { percent: 75 }))).toBeInTheDocument();
      expect(screen.getByText(label("environments.detail_active"))).toBeInTheDocument();
      expect(screen.getByText("Acme")).toBeInTheDocument();
      expect(screen.getByText("abcdef01...")).toBeInTheDocument();
      expect(screen.getByText(`600 ${label("environments.detail_calls")}`)).toBeInTheDocument();
    });

    componentTest("a single licence is counted in the singular", async () => {
      stubAxios(routes(undefined, { ...LICENSE, eeLicenses: [LICENSE.eeLicenses[0]] }));
      renderDetail();
      await screen.findByText(label("environments.detail_licenseDetails"));

      expect(screen.getByText(`1 ${label("environments.detail_license")}`)).toBeInTheDocument();
    });

    componentTest("an environment without a frontend URL says so", async () => {
      stubAxios(routes(makeEnvironment({ environmentName: "Staging", environmentFrontendUrl: "" })));
      renderDetail();

      expect(await screen.findByText(label("environments.detail_noDomainSet"))).toBeInTheDocument();
    });

    componentTest("the breadcrumb goes back to the list", async () => {
      const user = setupUser();
      const push = spyHistoryPush();
      stubAxios(routes());
      renderDetail();
      await screen.findByRole("heading", { name: "Staging" });

      await user.click(screen.getByText(label("environments.title")));

      expect(push).toHaveBeenCalledWith(LIST_PATH);
    });
  });

  describe("tabs", () => {
    componentTest("the workspaces tab is open first and loads the workspaces; the user groups tab loads its list on demand", async () => {
      const user = setupUser();
      const http = stubAxios(routes());
      renderDetail();

      expect(await screen.findByText("Sales")).toBeInTheDocument();
      expect(http.callsTo("get", GROUPS_URL)).toEqual([]);

      await user.click(screen.getByRole("tab", { name: new RegExp(label("environments.detail_userGroups")) }));

      expect(await screen.findByText(label("environments.userGroups_noUserGroupsFound"))).toBeInTheDocument();
      expect(http.callsTo("get", GROUPS_URL)).toHaveLength(1);
    });
  });

  describe("editing", () => {
    componentTest("the edit button opens the dialog with the environment's values", async () => {
      const user = setupUser();
      stubAxios(routes());
      renderDetail();
      await screen.findByRole("heading", { name: "Staging" });

      await user.click(screen.getByRole("button", { name: new RegExp(label("environments.unlicensed_editEnvironment")) }));

      const dialog = await screen.findByRole("dialog");
      await waitFor(() => expect(within(dialog).getByLabelText(label("environments.modal_environmentName"))).toHaveValue("Staging"));
    });

    componentTest("saving closes the dialog, puts the update, reloads the environment and refreshes the list", async () => {
      const user = setupUser();
      let name = "Staging";
      const http = stubAxios({
        ...routes(),
        get: { ...routes().get, [BY_ID_URL]: () => ({ data: makeEnvironment({ environmentName: name }) }) },
        put: { [ENVIRONMENTS_URL]: makeEnvironment({ environmentName: "Renamed" }) },
      });
      const view = renderDetail();
      await screen.findByRole("heading", { name: "Staging" });
      await user.click(screen.getByRole("button", { name: new RegExp(label("environments.unlicensed_editEnvironment")) }));
      const dialog = await screen.findByRole("dialog");
      const nameField = within(dialog).getByLabelText(label("environments.modal_environmentName"));
      await waitFor(() => expect(nameField).toHaveValue("Staging"));

      name = "Renamed";
      await user.clear(nameField);
      await user.type(nameField, "Renamed");
      await user.click(within(dialog).getByRole("button", { name: label("environments.modal_saveChanges") }));

      await waitFor(() => expect(http.callsTo("put", ENVIRONMENTS_URL)).toHaveLength(1));
      expect(JSON.parse(String(http.callsTo("put", ENVIRONMENTS_URL)[0].body)).environment_name).toBe("Renamed");
      expect(await screen.findByRole("heading", { name: "Renamed" })).toBeInTheDocument();
      await waitFor(() => expect(view.store.getState().ui.enterprise.environmentsLoading).toBe(true));
      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    });

    componentTest("a failing update leaves the page as it was, and the error is logged", async () => {
      const user = setupUser();
      const http = stubAxios({ ...routes(), put: { [ENVIRONMENTS_URL]: rejection(new Error("denied")) } });
      const log = silenceConsole("error");
      renderDetail();
      await screen.findByRole("heading", { name: "Staging" });
      await user.click(screen.getByRole("button", { name: new RegExp(label("environments.unlicensed_editEnvironment")) }));
      const dialog = await screen.findByRole("dialog");
      const nameField = within(dialog).getByLabelText(label("environments.modal_environmentName"));
      await waitFor(() => expect(nameField).toHaveValue("Staging"));

      await user.clear(nameField);
      await user.type(nameField, "Rejected name");
      await user.click(within(dialog).getByRole("button", { name: label("environments.modal_saveChanges") }));

      await waitFor(() => expect(log).toHaveBeenCalledWith("Failed to update environment:", expect.objectContaining({ message: "denied" })));
      expect(JSON.parse(String(http.callsTo("put", ENVIRONMENTS_URL)[0].body)).environment_name).toBe("Rejected name");
      // the page keeps the stored environment: the rejected name is not shown and the environment is not reloaded with it
      expect(screen.getByRole("heading", { name: "Staging" })).toBeInTheDocument();
      expect(screen.queryByText("Rejected name")).not.toBeInTheDocument();
      expect(http.callsTo("get", BY_ID_URL)).toHaveLength(1);
    });
  });
});
