import { screen, waitFor, within } from "@testing-library/react";
import { ReduxActionTypes } from "constants/reduxActionConstants";
import { DATASOURCE_URL } from "constants/routesURL";
import { trans } from "i18n";
import { datasourceSagas } from "redux/sagas/datasourceSagas";
import { failure, rejection, stubApi, axiosError } from "test/httpBoundary.test.helpers";
import { setupUser } from "test/user.test.helpers";
import {
  authFailing,
  authTest,
  DATASOURCE_ORG_ID,
  makeDatasourceInfo,
  renderDatasourcePage,
  silenceConsole,
  spyHistory,
} from "test/authDatasource/authDatasource.test.helpers";
import { DatasourceList } from "./datasourceList";

const LIST_URL = `datasources/listByOrg?orgId=${DATASOURCE_ORG_ID}`;
const DELETE_URL = "datasources/ds-1";
const FIXED_TIME_PATTERN = /^2023-11-1[45] \d\d:\d\d$/;
const ORDERS = makeDatasourceInfo({ id: "ds-1", name: "Orders DB", type: "mysql", createTime: 1_700_000_000_000 }, { creatorName: "alice" });
const EVENTS = makeDatasourceInfo(
  { id: "ds-2", name: "Events", type: "postgres", datasourceConfig: { host: "h", database: "events" }, createTime: 1_600_000_000_000 },
  { creatorName: "bob" }
);
const LEGACY = makeDatasourceInfo(
  { id: "ds-3", name: "Legacy", type: "mongodb", datasourceConfig: { serviceName: "svc-1" }, createTime: 1_500_000_000_000 },
  { creatorName: "carol", edit: false }
);
const BARE = makeDatasourceInfo({ id: "ds-4", name: "Bare", type: "snowflake", datasourceConfig: {}, createTime: 1_400_000_000_000 }, { creatorName: undefined });
const page = (rows: unknown[], total: number = rows.length) => ({ success: true, data: rows, total });
const POINT_ICON = "icon-three-point.svg";

const rowOf = (name: string) => screen.getByText(name).closest("tr") as HTMLElement;
const rowNames = () =>
  Array.from(document.querySelectorAll("tbody tr.ant-table-row")).map((row) => row.querySelector("td")?.textContent ?? "");

describe("DatasourceList: the table", () => {
  authTest("the first page is requested for the user's workspace and every data source is one row", async () => {
    const api = stubApi({ get: { [LIST_URL]: page([ORDERS, EVENTS, LEGACY, BARE]) } });
    renderDatasourcePage(<DatasourceList />, { route: DATASOURCE_URL });

    await screen.findByText("Orders DB");
    expect(api.callsTo("get", LIST_URL)[0].params).toEqual({ pageNum: 1, pageSize: 10, name: "" });
    expect(rowNames()).toEqual(expect.arrayContaining(["icon-query-MySQL.svgOrders DB"]));
    const orders = within(rowOf("Orders DB"));
    // the type column shows the type's name, the database column the database, the other columns the creator and the creation time
    expect(orders.getByText("MySQL")).toBeInTheDocument();
    expect(orders.getByText("orders")).toBeInTheDocument();
    expect(orders.getByText("alice")).toBeInTheDocument();
    expect(orders.getByText(FIXED_TIME_PATTERN)).toBeInTheDocument();
    expect(within(rowOf("Events")).getByText("events")).toBeInTheDocument();
    expect(within(rowOf("Events")).getByText("PostgreSQL")).toBeInTheDocument();
  });

  authTest("an Oracle-style service name stands in for the database, and a missing one shows a dash", async () => {
    stubApi({ get: { [LIST_URL]: page([LEGACY, BARE]) } });
    renderDatasourcePage(<DatasourceList />, { route: DATASOURCE_URL });
    await screen.findByText("Legacy");
    expect(within(rowOf("Legacy")).getByText("svc-1")).toBeInTheDocument();
    expect(within(rowOf("Bare")).getByText("--")).toBeInTheDocument();
  });

  authTest("a data source that the user cannot edit has no edit button and no menu", async () => {
    stubApi({ get: { [LIST_URL]: page([ORDERS, LEGACY]) } });
    renderDatasourcePage(<DatasourceList />, { route: DATASOURCE_URL });
    await screen.findByText("Legacy");
    expect(within(rowOf("Orders DB")).getByRole("button", { name: trans("edit") })).toBeInTheDocument();
    expect(within(rowOf("Legacy")).queryByRole("button", { name: trans("edit") })).not.toBeInTheDocument();
    expect(within(rowOf("Legacy")).queryByText(POINT_ICON)).not.toBeInTheDocument();
    expect(within(rowOf("Orders DB")).getByText(POINT_ICON)).toBeInTheDocument();
    expect(rowOf("Legacy")).toHaveClass("datasource-can-not-edit");
    expect(rowOf("Orders DB")).not.toHaveClass("datasource-can-not-edit");
  });

  authTest("a workspace without data sources shows an empty table and no pager", async () => {
    const api = stubApi({ get: { [LIST_URL]: page([]) } });
    renderDatasourcePage(<DatasourceList />, { route: DATASOURCE_URL });
    await waitFor(() => expect(api.callsTo("get", LIST_URL)).toHaveLength(1));
    await waitFor(() => expect(document.querySelector(".ant-spin-spinning")).toBeNull());
    expect(rowNames()).toEqual([]);
    expect(document.querySelector(".ant-pagination")).toBeNull();
  });

  authTest("without a workspace nothing is requested", async () => {
    const api = stubApi();
    renderDatasourcePage(<DatasourceList />, { route: DATASOURCE_URL, user: { currentOrgId: "" } as any });
    await screen.findByText(trans("home.newDatasource"));
    expect(api.calls()).toEqual([]);
  });

  authTest("each column sorts the rows, ascending first and then descending", async () => {
    const user = setupUser();
    stubApi({ get: { [LIST_URL]: page([ORDERS, EVENTS, LEGACY, BARE]) } });
    renderDatasourcePage(<DatasourceList />, { route: DATASOURCE_URL });
    await screen.findByText("Orders DB");
    const names = () => rowNames().map((text) => text.replace(/^icon-[^.]+\.svg/, ""));

    /** The row order after one click and after a second click on the header, then a third click that clears the sort. */
    const sortBy = async (title: string) => {
      const header = () => screen.getByText(title, { selector: ".ant-table-column-title" });
      await user.click(header());
      const ascending = names();
      await user.click(header());
      const descending = names();
      await user.click(header());
      return { ascending, descending };
    };

    expect(await sortBy(trans("home.datasourceName"))).toEqual({
      ascending: ["Bare", "Events", "Legacy", "Orders DB"],
      descending: ["Orders DB", "Legacy", "Events", "Bare"],
    });
    // MongoDB < MySQL < PostgreSQL < Snowflake
    expect(await sortBy(trans("home.type"))).toEqual({
      ascending: ["Legacy", "Orders DB", "Events", "Bare"],
      descending: ["Bare", "Events", "Orders DB", "Legacy"],
    });
    // "" (no creator) < alice < bob < carol; Orders DB has alice
    expect(await sortBy(trans("home.creator"))).toEqual({
      ascending: ["Bare", "Orders DB", "Events", "Legacy"],
      descending: ["Legacy", "Events", "Orders DB", "Bare"],
    });
    expect(await sortBy(trans("home.createTime"))).toEqual({
      ascending: ["Bare", "Legacy", "Events", "Orders DB"],
      descending: ["Orders DB", "Events", "Legacy", "Bare"],
    });
  });

  authTest("the database column sorts by the database name", async () => {
    const user = setupUser();
    stubApi({ get: { [LIST_URL]: page([ORDERS, EVENTS, LEGACY]) } });
    renderDatasourcePage(<DatasourceList />, { route: DATASOURCE_URL });
    await screen.findByText("Orders DB");
    const names = () => rowNames().map((text) => text.replace(/^icon-[^.]+\.svg/, ""));
    const header = () => screen.getByText(trans("home.databaseName"), { selector: ".ant-table-column-title" });
    await user.click(header());
    // events < orders < svc-1
    expect(names()).toEqual(["Events", "Orders DB", "Legacy"]);
    await user.click(header());
    expect(names()).toEqual(["Legacy", "Orders DB", "Events"]);
  });

  authTest("rows that tie in a column keep the order the server gave them", async () => {
    const user = setupUser();
    const first = makeDatasourceInfo({ id: "ds-a", name: "Same", type: "mysql" }, { creatorName: "alice" });
    const second = makeDatasourceInfo({ id: "ds-b", name: "Same", type: "mysql" }, { creatorName: "alice" });
    stubApi({ get: { [LIST_URL]: page([first, second]) } });
    renderDatasourcePage(<DatasourceList />, { route: DATASOURCE_URL });
    await screen.findAllByText("Same");
    const ids = () => Array.from(document.querySelectorAll("tbody tr.ant-table-row")).map((row) => row.getAttribute("data-row-key"));
    expect(ids()).toEqual(["ds-a", "ds-b"]);
    for (const title of ["home.datasourceName", "home.type", "home.databaseName", "home.creator", "home.createTime"]) {
      await user.click(screen.getByText(trans(title), { selector: ".ant-table-column-title" }));
      expect(ids()).toEqual(["ds-a", "ds-b"]);
    }
  });
});

describe("DatasourceList: search and paging", () => {
  authTest("typing in the search asks for the matching names, trimmed, once typing has paused", async () => {
    const user = setupUser();
    const api = stubApi({ get: { [LIST_URL]: (request) => ((request.params as { name: string }).name ? page([EVENTS]) : page([ORDERS, EVENTS])) } });
    renderDatasourcePage(<DatasourceList />, { route: DATASOURCE_URL });
    await screen.findByText("Orders DB");

    await user.type(screen.getByRole("textbox", { name: trans("search") }), " eve ");

    await waitFor(() => expect(rowNames().map((text) => text.replace(/^icon-[^.]+\.svg/, ""))).toEqual(["Events"]));
    const names = api.callsTo("get", LIST_URL).map((call) => (call.params as { name: string }).name);
    expect(names[0]).toBe("");
    expect(names[names.length - 1]).toBe("eve");
    // the debounce keeps the requests for the half-typed words down
    expect(names.length).toBeLessThanOrEqual(3);
  });

  authTest("a list longer than a page has a pager, and choosing page 2 requests it", async () => {
    const user = setupUser();
    const api = stubApi({
      get: {
        [LIST_URL]: (request) =>
          (request.params as { pageNum: number }).pageNum === 1 ? page([ORDERS], 12) : page([EVENTS], 12),
      },
    });
    renderDatasourcePage(<DatasourceList />, { route: DATASOURCE_URL });
    await screen.findByText("Orders DB");
    expect(screen.getByText(trans("admin.resultCount", { start: 1, end: 10, total: 12 }))).toBeInTheDocument();

    await user.click(screen.getByTitle("2"));

    await screen.findByText("Events");
    expect(api.callsTo("get", LIST_URL).map((call) => call.params)).toEqual([
      { pageNum: 1, pageSize: 10, name: "" },
      { pageNum: 2, pageSize: 10, name: "" },
    ]);
  });

  authTest("an unreachable server (502) shows the error with a retry that loads the list again", async () => {
    const user = setupUser();
    silenceConsole("error");
    let attempts = 0;
    stubApi({
      get: {
        [LIST_URL]: () => {
          attempts += 1;
          return attempts === 1 ? failure(axiosError(502)) : page([ORDERS]);
        },
      },
    });
    renderDatasourcePage(<DatasourceList />, { route: DATASOURCE_URL });
    await screen.findByText(trans("admin.loadError"));
    expect(screen.queryByText("Orders DB")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: trans("admin.retry") }));

    await screen.findByText("Orders DB");
    expect(screen.queryByText(trans("admin.loadError"))).not.toBeInTheDocument();
  });
});

describe("DatasourceList: a server error answer", () => {
  let api: ReturnType<typeof stubApi>;

  beforeEach(async () => {
    silenceConsole("error");
    api = stubApi({ get: { [LIST_URL]: failure(axiosError(500, { success: false, message: "boom" })) } });
    renderDatasourcePage(<DatasourceList />, { route: DATASOURCE_URL });
    await waitFor(() => expect(api.callsTo("get", LIST_URL)).toHaveLength(1));
    await waitFor(() => expect(document.querySelector(".ant-spin-spinning")).toBeNull());
  });

  authTest("precondition: the list was requested once and holds no rows", () => {
    expect(api.callsTo("get", LIST_URL)).toHaveLength(1);
    expect(rowNames()).toEqual([]);
  });

  // COV-DEF-558: a 500 answer without a data list is shown as an empty list, not as a failed load (plans/coverage-defects.md)
  authFailing("COV-DEF-558 shows the load error for a 500 answer instead of an empty list", () => {
    expect(screen.getByText(trans("admin.loadError"))).toBeInTheDocument();
  });
});

describe("DatasourceList: opening, creating, sharing and deleting", () => {
  authTest("a click on an editable row opens its edit page, a click on a read-only row does nothing", async () => {
    const user = setupUser();
    const { push } = spyHistory();
    stubApi({ get: { [LIST_URL]: page([ORDERS, LEGACY]) } });
    renderDatasourcePage(<DatasourceList />, { route: DATASOURCE_URL });
    await screen.findByText("Legacy");

    await user.click(within(rowOf("Legacy")).getByText("carol"));
    expect(push).not.toHaveBeenCalled();
    await user.click(within(rowOf("Orders DB")).getByText("alice"));
    expect(push.mock.calls).toEqual([["/datasource/ds-1"]]);
  });

  describe("the edit button of a row", () => {
    let push: ReturnType<typeof spyHistory>["push"];

    beforeEach(async () => {
      const user = setupUser();
      push = spyHistory().push;
      stubApi({ get: { [LIST_URL]: page([ORDERS]) } });
      renderDatasourcePage(<DatasourceList />, { route: DATASOURCE_URL });
      await screen.findByText("Orders DB");
      await user.click(within(rowOf("Orders DB")).getByRole("button", { name: trans("edit") }));
    });

    authTest("precondition: it opens the edit page of its row", () => {
      expect(push).toHaveBeenCalledWith("/datasource/ds-1");
    });

    // COV-DEF-557: the click on the edit button also reaches the row's own click handler (plans/coverage-defects.md)
    authFailing("COV-DEF-557 opens the edit page once", () => {
      expect(push).toHaveBeenCalledTimes(1);
    });
  });

  authTest("'new data source' opens the type picker, and choosing a type opens the creation page and closes the picker", async () => {
    const user = setupUser();
    const { push } = spyHistory();
    stubApi({ get: { [LIST_URL]: page([]) } });
    renderDatasourcePage(<DatasourceList />, { route: DATASOURCE_URL });

    await user.click(screen.getByRole("button", { name: trans("home.newDatasource") }));
    expect(await screen.findByText(trans("home.selectDatasourceType"))).toBeInTheDocument();
    await user.click(screen.getByText("PostgreSQL").closest("button")!);

    expect(push.mock.calls).toEqual([["/datasource/new/postgres"]]);
    await waitFor(() => expect(screen.queryByText(trans("home.selectDatasourceType"))).not.toBeInTheDocument());
  });

  authTest("closing the type picker keeps the list", async () => {
    const user = setupUser();
    spyHistory();
    stubApi({ get: { [LIST_URL]: page([ORDERS]) } });
    renderDatasourcePage(<DatasourceList />, { route: DATASOURCE_URL });
    await screen.findByText("Orders DB");
    await user.click(screen.getByRole("button", { name: trans("home.newDatasource") }));
    await screen.findByText(trans("home.selectDatasourceType"));
    await user.click(screen.getByText("icon-close.svg"));
    await waitFor(() => expect(screen.queryByText(trans("home.selectDatasourceType"))).not.toBeInTheDocument());
    expect(screen.getByText("Orders DB")).toBeInTheDocument();
  });

  authTest("the menu's access control entry opens the permission dialog of that data source", async () => {
    const user = setupUser();
    spyHistory();
    stubApi({ get: { [LIST_URL]: page([ORDERS]) } });
    const view = renderDatasourcePage(<DatasourceList />, { route: DATASOURCE_URL });
    await screen.findByText("Orders DB");

    await user.click(within(rowOf("Orders DB")).getByText(POINT_ICON));
    await user.click(await screen.findByText(trans("accessControl")));

    await waitFor(() => expect(view.actionsOfType(ReduxActionTypes.FETCH_DATASOURCE_PERMISSION_INIT)).toHaveLength(1));
    expect(view.actionsOfType(ReduxActionTypes.FETCH_DATASOURCE_PERMISSION_INIT)[0].payload).toEqual({ datasourceId: "ds-1" });
  });

  authTest("deleting asks the server, and the list is loaded again afterwards", async () => {
    const user = setupUser();
    spyHistory();
    let deleted = false;
    const api = stubApi({
      get: { [LIST_URL]: () => (deleted ? page([EVENTS]) : page([ORDERS, EVENTS])) },
      delete: {
        [DELETE_URL]: () => {
          deleted = true;
          return { success: true, data: { id: "ds-1" } };
        },
      },
    });
    const view = renderDatasourcePage(<DatasourceList />, { route: DATASOURCE_URL, sagas: [datasourceSagas] });
    await screen.findByText("Orders DB");

    await user.click(within(rowOf("Orders DB")).getByText(POINT_ICON));
    await user.click(await screen.findByText(trans("delete")));

    await waitFor(() => expect(api.callsTo("delete", DELETE_URL)).toHaveLength(1));
    await waitFor(() => expect(screen.queryByText("Orders DB")).not.toBeInTheDocument(), { timeout: 4000 });
    expect(screen.getByText("Events")).toBeInTheDocument();
    expect(api.callsTo("get", LIST_URL)).toHaveLength(2);
  });

  authTest("a delete that the server refuses shows the error and keeps the row", async () => {
    const user = setupUser();
    spyHistory();
    silenceConsole("error");
    stubApi({
      get: { [LIST_URL]: page([ORDERS]) },
      delete: { [DELETE_URL]: rejection(new Error("in use")) },
    });
    const view = renderDatasourcePage(<DatasourceList />, { route: DATASOURCE_URL, sagas: [datasourceSagas] });
    await screen.findByText("Orders DB");
    await user.click(within(rowOf("Orders DB")).getByText(POINT_ICON));
    await user.click(await screen.findByText(trans("delete")));
    await waitFor(() => expect(view.messages.error).toHaveBeenCalledWith("in use"));
    expect(screen.getByText("Orders DB")).toBeInTheDocument();
  });
});
