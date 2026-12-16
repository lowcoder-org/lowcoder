import { screen, waitFor, within } from "@testing-library/react";
import { trans } from "i18n";
import { rejection, stubAxios } from "test/httpBoundary.test.helpers";
import { setupUser } from "test/user.test.helpers";
import {
  componentTest,
  ENVIRONMENT_API_URL,
  ENVIRONMENT_ID,
  makeDataSource,
  makeEnvironment,
  renderTab,
  silenceConsole,
  spyWindowOpen,
  TARGET_ENVIRONMENT_ID,
  WORKSPACE_ID,
} from "test/environments/environments.test.helpers";
import DataSourcesTab from "./DataSourcesTab";

const LIST_URL = `${ENVIRONMENT_API_URL}/api/datasources/listByOrg`;
const MANAGED_LIST_URL = "/api/plugins/enterprise/managed-obj/list";
const MANAGED_URL = "/api/plugins/enterprise/managed-obj";
const PAGE_SIZE = 10;
const DEFAULT_TYPE_COLOUR = "rgb(24, 144, 255)";
const label = (key: string, params?: Record<string, string | number>) => trans(key, params);

const withMeta = (overrides = {}) => ({ datasource: makeDataSource(overrides), edit: true, creatorName: "Ada" });
const SOURCES = [
  withMeta({ id: "ds-1", gid: "gid-1", name: "Orders DB", type: "postgres" }),
  withMeta({ id: "ds-2", gid: "gid-2", name: "Cache", type: "redis" }),
  withMeta({ id: "ds-3", gid: "gid-3", name: "Legacy", type: "postgres" }),
];
const managedRow = (objGid: string) => ({ id: "m", managedId: "mid", objGid, environmentId: ENVIRONMENT_ID, objType: "DATASOURCE" });

const routes = (sources = SOURCES, managed = [managedRow("gid-1")]) => ({
  get: { [LIST_URL]: { data: sources }, [MANAGED_LIST_URL]: { data: managed } },
  post: { [MANAGED_URL]: {} },
  delete: { [MANAGED_URL]: {} },
});

const renderSources = (environment = makeEnvironment(), workspaceId = WORKSPACE_ID) =>
  renderTab(<DataSourcesTab environment={environment} workspaceId={workspaceId} />, {
    environments: [environment, makeEnvironment({ environmentId: TARGET_ENVIRONMENT_ID, environmentName: "Production" })],
  });

const rowOf = (name: string) => screen.getByText(name).closest("tr") as HTMLElement;
// the statistic titles are divs; the same words also head a table column and tag the rows
const statValue = (title: string) => (screen.getByText(title, { selector: "div" }).nextElementSibling as HTMLElement).textContent;

describe("DataSourcesTab", () => {
  componentTest("loads the data sources, merges the managed ones and shows the statistics including the type count", async () => {
    stubAxios(routes());

    renderSources();

    expect(await screen.findByText("Orders DB")).toBeInTheDocument();
    expect(statValue(label("environments.dataSources_totalDataSources"))).toBe("3");
    expect(statValue(label("environments.dataSources_availableTypes"))).toBe("2");
    expect(within(rowOf("Orders DB")).getByRole("switch")).toBeChecked();
    expect(within(rowOf("Cache")).getByRole("switch")).not.toBeChecked();
  });

  componentTest("each row shows the type, the managed status and the id", async () => {
    stubAxios(routes());
    renderSources();
    await screen.findByText("Orders DB");

    const cache = within(rowOf("Cache"));
    expect(cache.getByText("redis")).toBeInTheDocument();
    expect(cache.getByText("ds-2")).toBeInTheDocument();
    expect(cache.getByText(label("environments.dataSources_unmanaged"))).toBeInTheDocument();
    expect(within(rowOf("Orders DB")).getAllByText(label("environments.dataSources_managed")).length).toBeGreaterThan(0);
  });

  componentTest("the type tag colour is fixed per known type, case-insensitively, with a default for unknown types", async () => {
    stubAxios(
      routes(
        [
          withMeta({ id: "1", gid: "g1", name: "A", type: "MySQL" }),
          withMeta({ id: "2", gid: "g2", name: "B", type: "mongodb" }),
          withMeta({ id: "3", gid: "g3", name: "C", type: "somethingNew" }),
        ],
        []
      )
    );
    renderSources();
    await screen.findByText("A");

    const tagColour = (rowName: string, type: string) => (within(rowOf(rowName)).getByText(type).closest(".ant-tag") as HTMLElement).style.backgroundColor;
    expect(tagColour("A", "MySQL")).toBe("rgb(68, 121, 161)");
    expect(tagColour("B", "mongodb")).toBe("rgb(77, 179, 61)");
    expect(tagColour("C", "somethingNew")).toBe(DEFAULT_TYPE_COLOUR);
  });

  componentTest("without a workspace id nothing is requested and the empty state is shown", async () => {
    const http = stubAxios({});

    renderSources(makeEnvironment(), "");

    expect(await screen.findByText(label("environments.dataSources_noDataSourcesFound"))).toBeInTheDocument();
    expect(http.calls()).toEqual([]);
  });

  componentTest("a workspace without data sources shows the empty state and zero statistics", async () => {
    stubAxios(routes([], []));

    renderSources();

    expect(await screen.findByText(label("environments.dataSources_noDataSourcesFound"))).toBeInTheDocument();
    expect(statValue(label("environments.dataSources_totalDataSources"))).toBe("0");
  });

  describe("when loading fails", () => {
    componentTest("an Error shows its message in the alert and as the empty-state text", async () => {
      stubAxios({ get: { [LIST_URL]: rejection(new Error("forbidden")) } });
      renderSources();

      expect(await screen.findByText(label("environments.dataSources_errorLoadingDataSources"))).toBeInTheDocument();
      expect(screen.getAllByText("forbidden")).toHaveLength(2);
    });

    componentTest("a rejection that is not an Error shows the generic message", async () => {
      stubAxios({ get: { [LIST_URL]: rejection("x") } });
      renderSources();

      expect(await screen.findByText("Failed to fetch data sources", { selector: ".ant-alert-description" })).toBeInTheDocument();
    });

    componentTest("an environment without a URL shows the missing-URL error the service reports", async () => {
      stubAxios({});
      renderSources(makeEnvironment({ environmentApiServiceUrl: "" }));

      expect(
        await screen.findByText(label("environments.services_datasources_apiServiceUrlRequiredToFetchDataSources"), { selector: ".ant-alert-description" })
      ).toBeInTheDocument();
    });
  });

  componentTest("the refresh button loads the data sources again", async () => {
    const user = setupUser();
    let rows = SOURCES;
    const http = stubAxios({ ...routes(), get: { [LIST_URL]: () => ({ data: rows }), [MANAGED_LIST_URL]: { data: [] } } });
    renderSources();
    await screen.findByText("Orders DB");

    rows = [withMeta({ id: "ds-9", gid: "gid-9", name: "Fresh" })];
    await user.click(screen.getByRole("button", { name: new RegExp(label("environments.dataSources_refresh")) }));

    expect(await screen.findByText("Fresh")).toBeInTheDocument();
    expect(http.callsTo("get", LIST_URL)).toHaveLength(2);
  });

  describe("search and filter", () => {
    componentTest("typing filters by name or id and shows how many of the total match", async () => {
      const user = setupUser();
      stubAxios(routes());
      renderSources();
      await screen.findByText("Orders DB");

      await user.type(screen.getByPlaceholderText(label("environments.dataSources_searchDataSources")), "cache");

      expect(await screen.findByText(label("environments.dataSources_showingResults", { count: 1, total: 3 }))).toBeInTheDocument();
      expect(screen.queryByText("Orders DB")).not.toBeInTheDocument();
    });

    componentTest("pressing Enter keeps the filter applied, and the clear button of the box shows everything again", async () => {
      const user = setupUser();
      stubAxios(routes());
      renderSources();
      await screen.findByText("Orders DB");

      const search = screen.getByPlaceholderText(label("environments.dataSources_searchDataSources"));
      await user.type(search, "cache{Enter}");
      expect(screen.getByText("Cache")).toBeInTheDocument();
      expect(screen.queryByText("Orders DB")).not.toBeInTheDocument();

      await user.click(screen.getByRole("button", { name: /close-circle|clear/i }));

      expect(search).toHaveValue("");
      expect(await screen.findByText("Orders DB")).toBeInTheDocument();
    });

    componentTest("the id is searched too", async () => {
      const user = setupUser();
      stubAxios(routes());
      renderSources();
      await screen.findByText("Orders DB");

      await user.type(screen.getByPlaceholderText(label("environments.dataSources_searchDataSources")), "ds-3");

      expect(await screen.findByText("Legacy")).toBeInTheDocument();
      expect(screen.queryByText("Cache")).not.toBeInTheDocument();
    });

    componentTest("the managed-only toggle keeps the managed data sources and switches its label", async () => {
      const user = setupUser();
      stubAxios(routes());
      renderSources();
      await screen.findByText("Orders DB");

      await user.click(screen.getByRole("button", { name: new RegExp(label("environments.dataSources_managedOnly")) }));

      expect(screen.queryByText("Cache")).not.toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: new RegExp(label("environments.dataSources_showAll")) }));
      expect(screen.getByText("Cache")).toBeInTheDocument();
    });
  });

  componentTest("more than ten data sources are paged with the translated total", async () => {
    const many = Array.from({ length: PAGE_SIZE + 2 }, (_, index) => withMeta({ id: `d-${index}`, gid: `g-${index}`, name: `Source ${String(index).padStart(2, "0")}` }));
    stubAxios(routes(many, []));
    renderSources();

    await screen.findByText("Source 00");

    expect(screen.queryByText("Source 11")).not.toBeInTheDocument();
    expect(screen.getByText(label("environments.dataSources_paginationTotal", { start: 1, end: PAGE_SIZE, total: PAGE_SIZE + 2 }))).toBeInTheDocument();
  });

  describe("managing a data source", () => {
    componentTest("switching one on registers it by gid, updates the row and the statistics and announces it", async () => {
      const user = setupUser();
      const http = stubAxios(routes());
      const view = renderSources();
      await screen.findByText("Cache");

      await user.click(within(rowOf("Cache")).getByRole("switch"));

      await waitFor(() => expect(within(rowOf("Cache")).getByRole("switch")).toBeChecked());
      expect(JSON.parse(String(http.callsTo("post", MANAGED_URL)[0].body))).toEqual({ objGid: "gid-2", environmentId: ENVIRONMENT_ID, objType: "DATASOURCE" });
      expect(statValue(label("environments.dataSources_managed"))).toBe("2");
      expect(statValue(label("environments.dataSources_unmanaged"))).toBe("1");
      expect(view.messages.success).toHaveBeenCalledWith(label("environments.dataSources_managedSuccess", { name: "Cache" }));
    });

    componentTest("switching a managed one off unregisters it and announces it", async () => {
      const user = setupUser();
      const http = stubAxios(routes());
      const view = renderSources();
      await screen.findByText("Orders DB");

      await user.click(within(rowOf("Orders DB")).getByRole("switch"));

      await waitFor(() => expect(within(rowOf("Orders DB")).getByRole("switch")).not.toBeChecked());
      expect(http.callsTo("delete", MANAGED_URL)[0].params).toEqual({ objGid: "gid-1", environmentId: ENVIRONMENT_ID, objType: "DATASOURCE" });
      expect(view.messages.success).toHaveBeenCalledWith(label("environments.dataSources_unmanagedSuccess", { name: "Orders DB" }));
    });

    componentTest("a failing request keeps the switch and shows the error message for the data source", async () => {
      const user = setupUser();
      stubAxios({ ...routes(), post: { [MANAGED_URL]: rejection(new Error("denied")) } });
      const view = renderSources();
      await screen.findByText("Cache");

      await user.click(within(rowOf("Cache")).getByRole("switch"));

      await waitFor(() => expect(view.messages.error).toHaveBeenCalledWith(label("environments.dataSources_managedError", { name: "Cache" })));
      expect(within(rowOf("Cache")).getByRole("switch")).not.toBeChecked();
    });
  });

  describe("actions", () => {
    componentTest("Deploy is disabled for an unmanaged data source and enabled for a managed one", async () => {
      stubAxios(routes());
      renderSources();
      await screen.findByText("Orders DB");

      expect(within(rowOf("Cache")).getByRole("button", { name: new RegExp(label("environments.dataSources_deploy")) })).toBeDisabled();
      expect(within(rowOf("Orders DB")).getByRole("button", { name: new RegExp(label("environments.dataSources_deploy")) })).toBeEnabled();
    });

    componentTest("Deploy opens the deploy dialog with the credential option", async () => {
      const user = setupUser();
      stubAxios(routes());
      renderSources();
      await screen.findByText("Orders DB");

      await user.click(within(rowOf("Orders DB")).getByRole("button", { name: new RegExp(label("environments.dataSources_deploy")) }));

      const dialog = await screen.findByRole("dialog");
      expect(
        within(dialog).getByText(label("environments.deployModal_deployTitle", { singularLabel: label("environments.config_singularLabels_dataSource"), name: "Orders DB" }))
      ).toBeInTheDocument();
      expect(within(dialog).getByText(label("environments.config_fields_overwriteCredentials"))).toBeInTheDocument();
    });

    componentTest("Audit opens the audit page for the data source in a new tab", async () => {
      const user = setupUser();
      const open = spyWindowOpen();
      stubAxios(routes());
      renderSources();
      await screen.findByText("Orders DB");

      await user.click(within(rowOf("Orders DB")).getByRole("button", { name: new RegExp(label("environments.dataSources_audit")) }));

      expect(open).toHaveBeenCalledWith(`/setting/audit?environmentId=${ENVIRONMENT_ID}&orgId=${WORKSPACE_ID}&datasourceId=ds-1&pageSize=100&pageNum=1`, "_blank");
    });
  });
});
