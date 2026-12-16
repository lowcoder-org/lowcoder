import { screen, waitFor, within } from "@testing-library/react";
import { trans } from "i18n";
import { rejection, stubAxios } from "test/httpBoundary.test.helpers";
import { setupUser } from "test/user.test.helpers";
import {
  COMPONENT_TEST_TIMEOUT_MS,
  componentTest,
  ENVIRONMENT_API_URL,
  ENVIRONMENT_ID,
  makeApp,
  makeEnvironment,
  renderTab,
  silenceConsole,
  spyWindowOpen,
  TARGET_ENVIRONMENT_ID,
  WORKSPACE_ID,
} from "test/environments/environments.test.helpers";
import AppsTab from "./AppsTab";

const SWITCH_URL = `${ENVIRONMENT_API_URL}/api/organizations/switchOrganization/${WORKSPACE_ID}`;
const APPS_URL = `${ENVIRONMENT_API_URL}/api/applications/list`;
const MANAGED_LIST_URL = "/api/plugins/enterprise/managed-obj/list";
const MANAGED_URL = "/api/plugins/enterprise/managed-obj";
const PAGE_SIZE = 10;
const label = (key: string, params?: Record<string, string | number>) => trans(key, params);

const APPS = [
  makeApp({ applicationId: "app-1", applicationGid: "gid-1", name: "Invoices", published: true }),
  makeApp({ applicationId: "app-2", applicationGid: "gid-2", name: "Orders", published: false }),
  makeApp({ applicationId: "app-3", applicationGid: "gid-3", name: "Archive", applicationStatus: "RECYCLED" }),
];
const managedRow = (objGid: string) => ({ id: "m", managedId: "mid", objGid, environmentId: ENVIRONMENT_ID, objType: "APP" });

const routes = (apps = APPS, managed = [managedRow("gid-1")]) => ({
  put: { [SWITCH_URL]: {} },
  get: { [APPS_URL]: { data: apps }, [MANAGED_LIST_URL]: { data: managed } },
  post: { [MANAGED_URL]: {} },
  delete: { [MANAGED_URL]: {} },
});

const renderApps = (environment = makeEnvironment(), workspaceId = WORKSPACE_ID) =>
  renderTab(<AppsTab environment={environment} workspaceId={workspaceId} />, { environments: [environment, makeEnvironment({ environmentId: TARGET_ENVIRONMENT_ID, environmentName: "Production" })] });

const rowOf = (name: string) => screen.getByText(name).closest("tr") as HTMLElement;
const statValue = (title: string) => (screen.getByText(title).nextElementSibling as HTMLElement).textContent;

describe("AppsTab", () => {
  componentTest("loads the apps of the workspace, merges the managed ones and shows the statistics", async () => {
    stubAxios(routes());

    renderApps();

    expect(await screen.findByText("Invoices")).toBeInTheDocument();
    expect(statValue(label("environments.apps_totalApps"))).toBe("3");
    expect(statValue(label("environments.apps_publishedApps"))).toBe("1");
    expect(statValue(label("environments.apps_managedApps"))).toBe("1");
    expect(statValue(label("environments.apps_unmanagedApps"))).toBe("2");
    expect(within(rowOf("Invoices")).getByRole("switch")).toBeChecked();
    expect(within(rowOf("Orders")).getByRole("switch")).not.toBeChecked();
  });

  componentTest("each row shows the published/draft and managed/unmanaged tags and the id", async () => {
    stubAxios(routes());
    renderApps();
    await screen.findByText("Invoices");

    const invoices = within(rowOf("Invoices"));
    expect(invoices.getByText(label("environments.apps_published"))).toBeInTheDocument();
    expect(invoices.getByText("app-1")).toBeInTheDocument();
    expect(invoices.getAllByText(label("environments.apps_managed")).length).toBeGreaterThan(0);
    const orders = within(rowOf("Orders"));
    expect(orders.getByText(label("environments.apps_draft"))).toBeInTheDocument();
    expect(orders.getByText(label("environments.apps_unmanaged"))).toBeInTheDocument();
  });

  componentTest("a recycled app gets the recycle marker, the others do not", async () => {
    stubAxios(routes());
    renderApps();
    await screen.findByText("Archive");

    expect(within(rowOf("Archive")).getByRole("img", { name: "delete" })).toBeInTheDocument();
    expect(within(rowOf("Invoices")).queryByRole("img", { name: "delete" })).not.toBeInTheDocument();
  });

  componentTest("without a workspace id nothing is requested and the empty state is shown", async () => {
    const http = stubAxios({});

    renderApps(makeEnvironment(), "");

    expect(await screen.findByText(label("environments.apps_noAppsFound"))).toBeInTheDocument();
    expect(http.calls()).toEqual([]);
  });

  componentTest("a workspace without apps shows the empty state and zero statistics", async () => {
    stubAxios(routes([], []));

    renderApps();

    expect(await screen.findByText(label("environments.apps_noAppsFound"))).toBeInTheDocument();
    expect(statValue(label("environments.apps_totalApps"))).toBe("0");
  });

  describe("when loading fails", () => {
    componentTest("an Error shows its message in the alert and as the empty-state text", async () => {
      stubAxios({ put: { [SWITCH_URL]: rejection(new Error("forbidden")) } });
      silenceConsole("error");
      renderApps();

      expect(await screen.findByText(label("environments.apps_errorLoadingApps"))).toBeInTheDocument();
      expect(screen.getAllByText("forbidden").length).toBe(2);
      expect(screen.queryByText(label("environments.apps_configurationIssue"))).not.toBeInTheDocument();
    });

    componentTest("a rejection that is not an Error shows the generic message", async () => {
      stubAxios({ put: { [SWITCH_URL]: rejection("x") } });
      silenceConsole("error");
      renderApps();

      expect(await screen.findByText("Failed to fetch apps", { selector: ".ant-alert-description" })).toBeInTheDocument();
    });

    componentTest("an environment without key or URL shows the missing-key error the service reports", async () => {
      stubAxios({});
      silenceConsole("error");
      renderApps(makeEnvironment({ environmentApikey: "" }));

      expect(await screen.findByText(label("environments.services_environments_apiKeyRequiredForApps"), { selector: ".ant-alert-description" })).toBeInTheDocument();
    });
  });

  componentTest("the refresh button loads the apps again", async () => {
    const user = setupUser();
    let apps = APPS;
    const http = stubAxios({ ...routes(), get: { [APPS_URL]: () => ({ data: apps }), [MANAGED_LIST_URL]: { data: [] } } });
    renderApps();
    await screen.findByText("Invoices");

    apps = [makeApp({ applicationId: "app-9", applicationGid: "gid-9", name: "Fresh" })];
    await user.click(screen.getByRole("button", { name: new RegExp(label("environments.apps_refresh")) }));

    expect(await screen.findByText("Fresh")).toBeInTheDocument();
    expect(screen.queryByText("Invoices")).not.toBeInTheDocument();
    expect(http.callsTo("get", APPS_URL)).toHaveLength(2);
  });

  describe("search and filter", () => {
    componentTest("typing filters by name or id, case-insensitively, and shows how many of the total match", async () => {
      const user = setupUser();
      stubAxios(routes());
      renderApps();
      await screen.findByText("Invoices");

      await user.type(screen.getByPlaceholderText(label("environments.apps_searchApps")), "ORD");

      expect(await screen.findByText(label("environments.apps_showingResults", { count: 1, total: 3 }))).toBeInTheDocument();
      expect(screen.getByText("Orders")).toBeInTheDocument();
      expect(screen.queryByText("Invoices")).not.toBeInTheDocument();
    });

    componentTest("pressing Enter keeps the filter applied, and the clear button of the box shows everything again", async () => {
      const user = setupUser();
      stubAxios(routes());
      renderApps();
      await screen.findByText("Invoices");

      const search = screen.getByPlaceholderText(label("environments.apps_searchApps"));
      await user.type(search, "ORD{Enter}");
      expect(screen.getByText("Orders")).toBeInTheDocument();
      expect(screen.queryByText("Invoices")).not.toBeInTheDocument();

      await user.click(screen.getByRole("button", { name: /close-circle|clear/i }));

      expect(search).toHaveValue("");
      expect(await screen.findByText("Invoices")).toBeInTheDocument();
    });

    componentTest("the id is searched too", async () => {
      const user = setupUser();
      stubAxios(routes());
      renderApps();
      await screen.findByText("Invoices");

      await user.type(screen.getByPlaceholderText(label("environments.apps_searchApps")), "app-3");

      expect(await screen.findByText("Archive")).toBeInTheDocument();
      expect(screen.queryByText("Orders")).not.toBeInTheDocument();
    });

    componentTest("the managed-only toggle keeps the managed apps and switches its label", async () => {
      const user = setupUser();
      stubAxios(routes());
      renderApps();
      await screen.findByText("Invoices");

      await user.click(screen.getByRole("button", { name: new RegExp(label("environments.apps_managedOnly")) }));

      expect(screen.queryByText("Orders")).not.toBeInTheDocument();
      expect(screen.getByText("Invoices")).toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: new RegExp(label("environments.apps_showAll")) }));
      expect(screen.getByText("Orders")).toBeInTheDocument();
    });
  });

  componentTest("more than ten apps are paged with the translated total", async () => {
    const many = Array.from({ length: PAGE_SIZE + 2 }, (_, index) => makeApp({ applicationId: `a-${index}`, applicationGid: `g-${index}`, name: `App ${String(index).padStart(2, "0")}` }));
    stubAxios(routes(many, []));
    renderApps();

    await screen.findByText("App 00");

    expect(screen.queryByText("App 11")).not.toBeInTheDocument();
    expect(screen.getByText(label("environments.apps_paginationTotal", { start: 1, end: PAGE_SIZE, total: PAGE_SIZE + 2 }))).toBeInTheDocument();
  });

  describe("managing an app", () => {
    componentTest("switching an unmanaged app on registers it, updates the row and the statistics and announces it", async () => {
      const user = setupUser();
      const http = stubAxios(routes());
      const view = renderApps();
      await screen.findByText("Orders");

      await user.click(within(rowOf("Orders")).getByRole("switch"));

      await waitFor(() => expect(within(rowOf("Orders")).getByRole("switch")).toBeChecked());
      expect(JSON.parse(String(http.callsTo("post", MANAGED_URL)[0].body))).toEqual({ objGid: "gid-2", environmentId: ENVIRONMENT_ID, objType: "APP" });
      expect(statValue(label("environments.apps_managedApps"))).toBe("2");
      expect(statValue(label("environments.apps_unmanagedApps"))).toBe("1");
      expect(view.messages.success).toHaveBeenCalledWith(label("environments.apps_managedSuccess", { name: "Orders" }));
    });

    componentTest("switching a managed app off unregisters it and announces it", async () => {
      const user = setupUser();
      const http = stubAxios(routes());
      const view = renderApps();
      await screen.findByText("Invoices");

      await user.click(within(rowOf("Invoices")).getByRole("switch"));

      await waitFor(() => expect(within(rowOf("Invoices")).getByRole("switch")).not.toBeChecked());
      expect(http.callsTo("delete", MANAGED_URL)[0].params).toEqual({ objGid: "gid-1", environmentId: ENVIRONMENT_ID, objType: "APP" });
      expect(statValue(label("environments.apps_managedApps"))).toBe("0");
      expect(view.messages.success).toHaveBeenCalledWith(label("environments.apps_unmanagedSuccess", { name: "Invoices" }));
    });

    componentTest("a failing request keeps the switch and shows the error message for the app", async () => {
      const user = setupUser();
      stubAxios({ ...routes(), post: { [MANAGED_URL]: rejection(new Error("denied")) } });
      const view = renderApps();
      await screen.findByText("Orders");

      await user.click(within(rowOf("Orders")).getByRole("switch"));

      await waitFor(() => expect(view.messages.error).toHaveBeenCalledWith(label("environments.apps_managedError", { name: "Orders" })));
      expect(within(rowOf("Orders")).getByRole("switch")).not.toBeChecked();
      expect(statValue(label("environments.apps_managedApps"))).toBe("1");
    });
  });

  describe("actions", () => {
    componentTest("Deploy is disabled for an unmanaged app and enabled for a managed one", async () => {
      stubAxios(routes());
      renderApps();
      await screen.findByText("Invoices");

      expect(within(rowOf("Orders")).getByRole("button", { name: new RegExp(label("environments.apps_deploy")) })).toBeDisabled();
      expect(within(rowOf("Invoices")).getByRole("button", { name: new RegExp(label("environments.apps_deploy")) })).toBeEnabled();
    });

    componentTest("Deploy opens the deploy dialog for the app with the app-specific options", async () => {
      const user = setupUser();
      stubAxios(routes());
      renderApps();
      await screen.findByText("Invoices");

      await user.click(within(rowOf("Invoices")).getByRole("button", { name: new RegExp(label("environments.apps_deploy")) }));

      const dialog = await screen.findByRole("dialog");
      expect(within(dialog).getByText(label("environments.deployModal_deployTitle", { singularLabel: label("environments.config_singularLabels_app"), name: "Invoices" }))).toBeInTheDocument();
      expect(within(dialog).getByText(label("environments.config_fields_publishOnTarget"))).toBeInTheDocument();
    });

    componentTest("Audit opens the audit page for the app in a new tab", async () => {
      const user = setupUser();
      const open = spyWindowOpen();
      stubAxios(routes());
      renderApps();
      await screen.findByText("Invoices");

      await user.click(within(rowOf("Invoices")).getByRole("button", { name: new RegExp(label("environments.apps_audit")) }));

      expect(open).toHaveBeenCalledWith(`/setting/audit?environmentId=${ENVIRONMENT_ID}&orgId=${WORKSPACE_ID}&appId=app-1&pageSize=100&pageNum=1`, "_blank");
    });
  });
});
