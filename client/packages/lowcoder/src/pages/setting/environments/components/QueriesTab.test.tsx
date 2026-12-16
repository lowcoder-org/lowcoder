import { screen, waitFor, within } from "@testing-library/react";
import { trans } from "i18n";
import { rejection, stubAxios } from "test/httpBoundary.test.helpers";
import { setupUser } from "test/user.test.helpers";
import {
  componentTest,
  ENVIRONMENT_API_URL,
  ENVIRONMENT_ID,
  makeEnvironment,
  makeQuery,
  renderTab,
  spyWindowOpen,
  TARGET_ENVIRONMENT_ID,
  WORKSPACE_ID,
} from "test/environments/environments.test.helpers";
import QueriesTab from "./QueriesTab";

const LIST_URL = `${ENVIRONMENT_API_URL}/api/library-queries/listByOrg`;
const MANAGED_LIST_URL = "/api/plugins/enterprise/managed-obj/list";
const MANAGED_URL = "/api/plugins/enterprise/managed-obj";
const PAGE_SIZE = 10;
const label = (key: string, params?: Record<string, string | number>) => trans(key, params);

const QUERIES = [
  makeQuery({ id: "q-1", gid: "gid-1", name: "List orders", creatorName: "Ada" }),
  makeQuery({ id: "q-2", gid: "gid-2", name: "Update stock", creatorName: "Grace" }),
  makeQuery({ id: "q-3", gid: "gid-3", name: "Delete old", creatorName: "Linus" }),
];
const managedRow = (objGid: string) => ({ id: "m", managedId: "mid", objGid, environmentId: ENVIRONMENT_ID, objType: "QUERY" });

const routes = (queries = QUERIES, managed = [managedRow("gid-1")]) => ({
  get: { [LIST_URL]: { data: queries, total: queries.length }, [MANAGED_LIST_URL]: { data: managed } },
  post: { [MANAGED_URL]: {} },
  delete: { [MANAGED_URL]: {} },
});

const renderQueries = (environment = makeEnvironment(), workspaceId = WORKSPACE_ID) =>
  renderTab(<QueriesTab environment={environment} workspaceId={workspaceId} />, {
    environments: [environment, makeEnvironment({ environmentId: TARGET_ENVIRONMENT_ID, environmentName: "Production" })],
  });

const rowOf = (name: string) => screen.getByText(name).closest("tr") as HTMLElement;
// the statistic titles are divs; the same words also head a table column and tag the rows
const statValue = (title: string) => (screen.getByText(title, { selector: "div" }).nextElementSibling as HTMLElement).textContent;

describe("QueriesTab", () => {
  componentTest("loads the queries of the workspace, merges the managed ones and shows the statistics", async () => {
    stubAxios(routes());

    renderQueries();

    expect(await screen.findByText("List orders")).toBeInTheDocument();
    expect(statValue(label("environments.queries_totalQueries"))).toBe("3");
    expect(statValue(label("environments.queries_managed"))).toBe("1");
    expect(statValue(label("environments.queries_unmanaged"))).toBe("2");
    expect(within(rowOf("List orders")).getByRole("switch")).toBeChecked();
    expect(within(rowOf("Update stock")).getByRole("switch")).not.toBeChecked();
  });

  componentTest("each row shows the id, the creator and the managed status", async () => {
    stubAxios(routes());
    renderQueries();
    await screen.findByText("List orders");

    const stock = within(rowOf("Update stock"));
    expect(stock.getByText("q-2")).toBeInTheDocument();
    expect(stock.getByText("Grace")).toBeInTheDocument();
    expect(stock.getByText(label("environments.queries_unmanaged"))).toBeInTheDocument();
  });

  componentTest("without a workspace id nothing is requested and the empty state is shown", async () => {
    const http = stubAxios({});

    renderQueries(makeEnvironment(), "");

    expect(await screen.findByText(label("environments.queries_noQueriesFound"))).toBeInTheDocument();
    expect(http.calls()).toEqual([]);
  });

  componentTest("a workspace without queries shows the empty state and zero statistics", async () => {
    stubAxios(routes([], []));

    renderQueries();

    expect(await screen.findByText(label("environments.queries_noQueriesFound"))).toBeInTheDocument();
    expect(statValue(label("environments.queries_totalQueries"))).toBe("0");
  });

  describe("when loading fails", () => {
    componentTest("an Error shows its message in the alert and as the empty-state text", async () => {
      stubAxios({ get: { [LIST_URL]: rejection(new Error("forbidden")), [MANAGED_LIST_URL]: { data: [] } } });
      const { messages } = renderQueries();

      expect(await screen.findByText(label("environments.queries_errorLoadingQueries"))).toBeInTheDocument();
      expect(screen.getAllByText("forbidden")).toHaveLength(2);
      expect(messages.error).not.toHaveBeenCalled();
    });

    componentTest("a rejection that is not an Error shows the generic message", async () => {
      stubAxios({ get: { [LIST_URL]: rejection("x") } });
      renderQueries();

      expect(await screen.findByText("Failed to fetch queries", { selector: ".ant-alert-description" })).toBeInTheDocument();
    });

    componentTest("an environment without a key shows the missing-key error the service reports", async () => {
      stubAxios({});
      renderQueries(makeEnvironment({ environmentApikey: "" }));

      expect(await screen.findByText(label("environments.services_environments_apiKeyRequiredForQueries"), { selector: ".ant-alert-description" })).toBeInTheDocument();
    });
  });

  componentTest("the refresh button loads the queries again", async () => {
    const user = setupUser();
    let rows = QUERIES;
    const http = stubAxios({ ...routes(), get: { [LIST_URL]: () => ({ data: rows, total: rows.length }), [MANAGED_LIST_URL]: { data: [] } } });
    renderQueries();
    await screen.findByText("List orders");

    rows = [makeQuery({ id: "q-9", gid: "gid-9", name: "Fresh" })];
    await user.click(screen.getByRole("button", { name: new RegExp(label("environments.queries_refresh")) }));

    expect(await screen.findByText("Fresh")).toBeInTheDocument();
    expect(http.callsTo("get", LIST_URL)).toHaveLength(2);
  });

  describe("search and filter", () => {
    componentTest("typing filters by name or id and shows how many of the total match", async () => {
      const user = setupUser();
      stubAxios(routes());
      renderQueries();
      await screen.findByText("List orders");

      await user.type(screen.getByPlaceholderText(label("environments.queries_searchQueries")), "STOCK");

      expect(await screen.findByText(label("environments.queries_showingResults", { count: 1, total: 3 }))).toBeInTheDocument();
      expect(screen.queryByText("List orders")).not.toBeInTheDocument();
    });

    componentTest("pressing Enter keeps the filter applied, and the clear button of the box shows everything again", async () => {
      const user = setupUser();
      stubAxios(routes());
      renderQueries();
      await screen.findByText("List orders");

      const search = screen.getByPlaceholderText(label("environments.queries_searchQueries"));
      await user.type(search, "stock{Enter}");
      expect(screen.getByText("Update stock")).toBeInTheDocument();
      expect(screen.queryByText("List orders")).not.toBeInTheDocument();

      await user.click(screen.getByRole("button", { name: /close-circle|clear/i }));

      expect(search).toHaveValue("");
      expect(await screen.findByText("List orders")).toBeInTheDocument();
    });

    componentTest("the id is searched too", async () => {
      const user = setupUser();
      stubAxios(routes());
      renderQueries();
      await screen.findByText("List orders");

      await user.type(screen.getByPlaceholderText(label("environments.queries_searchQueries")), "q-3");

      expect(await screen.findByText("Delete old")).toBeInTheDocument();
      expect(screen.queryByText("Update stock")).not.toBeInTheDocument();
    });

    componentTest("the managed-only toggle keeps the managed queries and switches its label", async () => {
      const user = setupUser();
      stubAxios(routes());
      renderQueries();
      await screen.findByText("List orders");

      await user.click(screen.getByRole("button", { name: new RegExp(label("environments.queries_managedOnly")) }));

      expect(screen.queryByText("Update stock")).not.toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: new RegExp(label("environments.queries_showAll")) }));
      expect(screen.getByText("Update stock")).toBeInTheDocument();
    });
  });

  componentTest("more than ten queries are paged with the translated total", async () => {
    const many = Array.from({ length: PAGE_SIZE + 2 }, (_, index) => makeQuery({ id: `q-${index}`, gid: `g-${index}`, name: `Query ${String(index).padStart(2, "0")}` }));
    stubAxios(routes(many, []));
    renderQueries();

    await screen.findByText("Query 00");

    expect(screen.queryByText("Query 11")).not.toBeInTheDocument();
    expect(screen.getByText(label("environments.queries_paginationTotal", { start: 1, end: PAGE_SIZE, total: PAGE_SIZE + 2 }))).toBeInTheDocument();
  });

  describe("managing a query", () => {
    componentTest("switching one on registers it by gid, updates the row and the statistics and announces it", async () => {
      const user = setupUser();
      const http = stubAxios(routes());
      const view = renderQueries();
      await screen.findByText("Update stock");

      await user.click(within(rowOf("Update stock")).getByRole("switch"));

      await waitFor(() => expect(within(rowOf("Update stock")).getByRole("switch")).toBeChecked());
      expect(JSON.parse(String(http.callsTo("post", MANAGED_URL)[0].body))).toEqual({ objGid: "gid-2", environmentId: ENVIRONMENT_ID, objType: "QUERY" });
      expect(statValue(label("environments.queries_managed"))).toBe("2");
      expect(statValue(label("environments.queries_unmanaged"))).toBe("1");
      expect(view.messages.success).toHaveBeenCalledWith(label("environments.queries_managedSuccess", { name: "Update stock" }));
    });

    componentTest("switching a managed one off unregisters it and announces it", async () => {
      const user = setupUser();
      const http = stubAxios(routes());
      const view = renderQueries();
      await screen.findByText("List orders");

      await user.click(within(rowOf("List orders")).getByRole("switch"));

      await waitFor(() => expect(within(rowOf("List orders")).getByRole("switch")).not.toBeChecked());
      expect(http.callsTo("delete", MANAGED_URL)[0].params).toEqual({ objGid: "gid-1", environmentId: ENVIRONMENT_ID, objType: "QUERY" });
      expect(view.messages.success).toHaveBeenCalledWith(label("environments.queries_unmanagedSuccess", { name: "List orders" }));
    });

    componentTest("a failing request keeps the switch and shows the error message for the query", async () => {
      const user = setupUser();
      stubAxios({ ...routes(), post: { [MANAGED_URL]: rejection(new Error("denied")) } });
      const view = renderQueries();
      await screen.findByText("Update stock");

      await user.click(within(rowOf("Update stock")).getByRole("switch"));

      await waitFor(() => expect(view.messages.error).toHaveBeenCalledWith(label("environments.queries_managedError", { name: "Update stock" })));
      expect(within(rowOf("Update stock")).getByRole("switch")).not.toBeChecked();
    });
  });

  describe("actions", () => {
    componentTest("Deploy is disabled for an unmanaged query and enabled for a managed one", async () => {
      stubAxios(routes());
      renderQueries();
      await screen.findByText("List orders");

      expect(within(rowOf("Update stock")).getByRole("button", { name: new RegExp(label("environments.queries_deploy")) })).toBeDisabled();
      expect(within(rowOf("List orders")).getByRole("button", { name: new RegExp(label("environments.queries_deploy")) })).toBeEnabled();
    });

    componentTest("Deploy opens the deploy dialog with the credential option", async () => {
      const user = setupUser();
      stubAxios(routes());
      renderQueries();
      await screen.findByText("List orders");

      await user.click(within(rowOf("List orders")).getByRole("button", { name: new RegExp(label("environments.queries_deploy")) }));

      const dialog = await screen.findByRole("dialog");
      expect(
        within(dialog).getByText(label("environments.deployModal_deployTitle", { singularLabel: label("environments.config_singularLabels_query"), name: "List orders" }))
      ).toBeInTheDocument();
      expect(within(dialog).getByText(label("environments.config_fields_overwriteCredentials"))).toBeInTheDocument();
    });

    componentTest("Audit opens the audit page for the query in a new tab", async () => {
      const user = setupUser();
      const open = spyWindowOpen();
      stubAxios(routes());
      renderQueries();
      await screen.findByText("List orders");

      await user.click(within(rowOf("List orders")).getByRole("button", { name: new RegExp(label("environments.queries_audit")) }));

      expect(open).toHaveBeenCalledWith(`/setting/audit?environmentId=${ENVIRONMENT_ID}&orgId=${WORKSPACE_ID}&queryId=q-1&pageSize=100&pageNum=1`, "_blank");
    });
  });
});
