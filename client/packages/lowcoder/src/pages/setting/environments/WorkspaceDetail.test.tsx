import { screen, waitFor, within } from "@testing-library/react";
import { trans } from "i18n";
import { rejection, stubAxios } from "test/httpBoundary.test.helpers";
import { setupUser } from "test/user.test.helpers";
import {
  componentFailing,
  componentTest,
  destroyStaticModalsAfterTest,
  ENVIRONMENT_API_URL,
  ENVIRONMENT_ID,
  holdRequestsTo,
  makeEnvironment,
  removeHubspotScriptAfterTest,
  renderEnvironmentsPage,
  silenceConsole,
  spyHistoryPush,
  TARGET_ENVIRONMENT_ID,
} from "test/environments/environments.test.helpers";
import { DeployModalProvider } from "./context/DeployModalContext";
import { SingleEnvironmentProvider } from "./context/SingleEnvironmentContext";
import { WorkspaceProvider } from "./context/WorkspaceContext";
import WorkspaceDetail from "./WorkspaceDetail";

const BY_ID_URL = `/api/plugins/enterprise/environments?environmentId=${ENVIRONMENT_ID}`;
const LICENSE_URL = `${ENVIRONMENT_API_URL}/api/plugins/enterprise/license`;
const ME_URL = `${ENVIRONMENT_API_URL}/api/users/me`;
const MANAGED_LIST_URL = "/api/plugins/enterprise/managed-obj/list";
const MANAGED_URL = "/api/plugins/enterprise/managed-obj";
const SWITCH_URL = `${ENVIRONMENT_API_URL}/api/organizations/switchOrganization/long-workspace-id-1`;
const APPS_URL = `${ENVIRONMENT_API_URL}/api/applications/list`;
const DATASOURCES_URL = `${ENVIRONMENT_API_URL}/api/datasources/listByOrg`;
const QUERIES_URL = `${ENVIRONMENT_API_URL}/api/library-queries/listByOrg`;
const LIST_PATH = "/setting/environments";
const WORKSPACE_ID = "long-workspace-id-1";
// noon in the local time zone of the test run: the page formats in the local zone
const CREATED = new Date(2024, 0, 15, 12).getTime();
const label = (key: string) => trans(key);

const ORGS = (extra = {}) => ({
  success: true,
  data: {
    orgAndRoles: [{ role: "admin", org: { id: WORKSPACE_ID, name: "Sales", state: "ACTIVE", gid: "g1", createTime: CREATED, ...extra } }],
  },
});
const managedRow = (objGid: string) => ({ id: "m", managedId: "mid", objGid, environmentId: ENVIRONMENT_ID, objType: "ORG" });

const routes = (options: { managed?: boolean; org?: object; environment?: Parameters<typeof makeEnvironment>[0] } = {}) => ({
  get: {
    [BY_ID_URL]: { data: makeEnvironment({ environmentName: "Staging", environmentType: "TEST", ...options.environment }) },
    [LICENSE_URL]: { eeActive: true, remainingAPICalls: 5, eeLicenses: [] },
    [ME_URL]: ORGS(options.org),
    [MANAGED_LIST_URL]: { data: options.managed ? [managedRow("g1")] : [] },
    [APPS_URL]: { data: [] },
    [DATASOURCES_URL]: { data: [] },
    [QUERIES_URL]: { data: [], total: 0 },
  },
  put: { [SWITCH_URL]: {} },
  post: { [MANAGED_URL]: {} },
  delete: { [MANAGED_URL]: {} },
});

const renderDetail = (workspaceId = WORKSPACE_ID) => {
  removeHubspotScriptAfterTest();
  destroyStaticModalsAfterTest();
  return renderEnvironmentsPage(
    <SingleEnvironmentProvider>
      <DeployModalProvider>
        <WorkspaceProvider>
          <WorkspaceDetail />
        </WorkspaceProvider>
      </DeployModalProvider>
    </SingleEnvironmentProvider>,
    {
      route: `/environments/${ENVIRONMENT_ID}/workspaces/${workspaceId}`,
      path: "/environments/:envId/workspaces/:workspaceId",
      environments: [makeEnvironment(), makeEnvironment({ environmentId: TARGET_ENVIRONMENT_ID, environmentName: "Production" })],
    }
  );
};

const tile = (title: string) => screen.getByText(title, { selector: "div" }).parentElement as HTMLElement;

describe("WorkspaceDetail", () => {
  // COV-DEF-232: until the environment has loaded, the workspace context reports "not loading, no workspace" and the page
  // shows the not-found error (plans/coverage-defects.md)
  describe("right after mounting, while the environment request is pending", () => {
    let release: () => void;
    let http: ReturnType<typeof stubAxios>;

    beforeEach(() => {
      // the environment request is held until the test releases it (also at teardown, so nothing is left pending)
      ({ release } = holdRequestsTo(BY_ID_URL));
      http = stubAxios(routes());
      renderDetail();
    });

    componentTest("the request is pending, and once released the workspace shows up (precondition, holds before and after a fix)", async () => {
      expect(http.callsTo("get", ME_URL)).toEqual([]);

      release();

      expect(await screen.findByRole("heading", { name: "Sales" })).toBeInTheDocument();
      expect(screen.queryByText("Workspace not found")).not.toBeInTheDocument();
    });

    componentFailing("COV-DEF-232 the loading text is shown, not the not-found page", () => {
      expect(screen.queryByText("Workspace not found")).not.toBeInTheDocument();
      expect(screen.getByText("Loading workspace details...")).toBeInTheDocument();
    });
  });

  componentTest("a workspace the environment does not have shows the not-found page, whose button returns to the list", async () => {
    const user = setupUser();
    const push = spyHistoryPush();
    const http = stubAxios(routes());
    const view = renderDetail("missing");

    // the context shows the failure once the workspace list has been searched; the page is stable after that
    await waitFor(() => expect(view.messages.error).toHaveBeenCalledWith("Workspace not found"));
    expect(http.callsTo("get", ME_URL)).toHaveLength(1);
    await user.click(await screen.findByRole("button", { name: /Return to Environments List/ }));

    expect(push).toHaveBeenCalledWith(LIST_PATH);
  });

  componentTest("shows header, the four tiles and the breadcrumb of the workspace", async () => {
    stubAxios(routes({ managed: true }));
    renderDetail();

    expect(await screen.findByRole("heading", { name: "Sales" })).toBeInTheDocument();
    expect(within(tile("Status")).getByText("Managed")).toBeInTheDocument();
    expect(within(tile("Environment")).getByText("TEST")).toBeInTheDocument();
    // the last eight characters of the id
    expect(within(tile("Workspace ID")).getByText("space-id-1".slice(-8))).toBeInTheDocument();
    expect(within(tile("Created")).getByText("Jan 15")).toBeInTheDocument();
    expect(screen.getByText("Staging", { selector: ".ant-breadcrumb span" })).toBeInTheDocument();
  });

  componentTest("an unmanaged workspace without a creation date and an environment without a type show the fallbacks", async () => {
    stubAxios(routes({ org: { createTime: undefined }, environment: { environmentType: undefined } }));
    renderDetail();

    await screen.findByRole("heading", { name: "Sales" });

    expect(within(tile("Status")).getByText("Unmanaged")).toBeInTheDocument();
    expect(within(tile("Environment")).getByText("Unknown")).toBeInTheDocument();
    expect(within(tile("Created")).getByText("Unknown")).toBeInTheDocument();
  });

  componentTest("the breadcrumb links go to the list and to the environment", async () => {
    const user = setupUser();
    const push = spyHistoryPush();
    stubAxios(routes());
    renderDetail();
    await screen.findByRole("heading", { name: "Sales" });

    await user.click(screen.getByText("Environments", { selector: ".ant-breadcrumb span" }));
    await user.click(screen.getByText("Staging", { selector: ".ant-breadcrumb span" }));

    expect(push.mock.calls).toEqual([[LIST_PATH], [`${LIST_PATH}/${ENVIRONMENT_ID}`]]);
  });

  describe("tabs", () => {
    componentTest("the apps tab is open first; the data sources and queries tabs load on demand", async () => {
      const user = setupUser();
      const http = stubAxios(routes());
      renderDetail();
      await screen.findByRole("heading", { name: "Sales" });
      await screen.findByText(label("environments.apps_noAppsFound"));
      expect(http.callsTo("get", DATASOURCES_URL)).toEqual([]);
      expect(http.callsTo("get", QUERIES_URL)).toEqual([]);

      await user.click(screen.getByRole("tab", { name: /Data Sources/ }));
      expect(await screen.findByText(label("environments.dataSources_noDataSourcesFound"))).toBeInTheDocument();
      expect(http.callsTo("get", QUERIES_URL)).toEqual([]);
      await user.click(screen.getByRole("tab", { name: /Queries/ }));

      expect(await screen.findByText(label("environments.queries_noQueriesFound"))).toBeInTheDocument();
      expect(http.callsTo("get", DATASOURCES_URL)).toHaveLength(1);
      expect(http.callsTo("get", QUERIES_URL)).toHaveLength(1);
    });
  });

  describe("managing the workspace", () => {
    componentTest("switching an unmanaged workspace on registers it and announces it", async () => {
      const user = setupUser();
      const http = stubAxios(routes());
      const view = renderDetail();
      await screen.findByRole("heading", { name: "Sales" });

      await user.click(screen.getAllByRole("switch")[0]);

      await waitFor(() => expect(view.messages.success).toHaveBeenCalledWith("Workspace is now Managed"));
      expect(JSON.parse(String(http.callsTo("post", MANAGED_URL)[0].body))).toEqual({ objGid: "g1", environmentId: ENVIRONMENT_ID, objType: "ORG" });
      expect(within(tile("Status")).getByText("Managed")).toBeInTheDocument();
    });

    componentTest("switching a managed workspace off unregisters it and announces it", async () => {
      const user = setupUser();
      const http = stubAxios(routes({ managed: true }));
      const view = renderDetail();
      await screen.findByRole("heading", { name: "Sales" });

      await user.click(screen.getAllByRole("switch")[0]);

      await waitFor(() => expect(view.messages.success).toHaveBeenCalledWith("Workspace is now Unmanaged"));
      expect(http.callsTo("delete", MANAGED_URL)[0].params).toEqual({ objGid: "g1", environmentId: ENVIRONMENT_ID, objType: "ORG" });
    });

    componentTest("a failing request shows the failure message and keeps the status", async () => {
      const user = setupUser();
      stubAxios({ ...routes(), post: { [MANAGED_URL]: rejection(new Error("denied")) } });
      silenceConsole("error");
      const view = renderDetail();
      await screen.findByRole("heading", { name: "Sales" });

      await user.click(screen.getAllByRole("switch")[0]);

      await waitFor(() => expect(view.messages.error).toHaveBeenCalledWith("Failed to change managed status"));
      expect(within(tile("Status")).getByText("Unmanaged")).toBeInTheDocument();
    });

    componentTest("Deploy is disabled while unmanaged; once the workspace is switched to managed it opens the deploy dialog", async () => {
      const user = setupUser();
      stubAxios(routes());
      renderDetail();
      await screen.findByRole("heading", { name: "Sales" });
      const deploy = () => screen.getByRole("button", { name: /Deploy/ });
      expect(deploy()).toBeDisabled();

      await user.click(screen.getAllByRole("switch")[0]);
      await waitFor(() => expect(deploy()).toBeEnabled());
      await user.click(deploy());

      const dialog = await screen.findByRole("dialog");
      expect(within(dialog).getByText(trans("environments.deployModal_deployTitle", { singularLabel: label("environments.config_singularLabels_workspace"), name: "Sales" }))).toBeInTheDocument();
    });
  });
});
