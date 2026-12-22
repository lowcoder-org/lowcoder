import "@testing-library/jest-dom";
import { act, screen, waitFor } from "@testing-library/react";
import { trans } from "i18n";
import { registerRestorer } from "test/teardown.test.helpers";
import { JS_CODE_ID, QUICK_REST_API_ID } from "constants/datasourceConstants";
import { DatasourceInfo } from "api/datasourceApi";
// loaded first, as the application does: the comp modules import each other in a cycle
import "../queryComp";
import {
  checkboxLabeled,
  choose,
  datasource,
  DATASOURCE_ID,
  MYSQL_TYPE,
  openSelect,
  queryDsl,
  QUERY_NAME,
  renderPanel,
  RUN_BUTTON,
  selectLabeled,
  optionNamed,
  tab,
} from "test/queries/queryPanel.test.helpers";
import { QueryGeneralPropertyView, QueryPropertyView } from "./queryPropertyView";

jest.mock("lowcoder-design/src/components/GlobalInstances", () => ({
  messageInstance: { open: jest.fn(), destroy: jest.fn(), error: jest.fn(), success: jest.fn() },
  notificationInstance: {},
  // the confirmation dialogs are antd's own static modal
  modalInstance: jest.requireActual("antd/es/modal").default,
}));

const LOG = "[queryPropertyView]";
/** The panels mount antd selects, code editors and tabs: cold, they exceed the default 5 s under the load of the full suite. */
const COLD_RENDER_TIMEOUT_MS = 20000;
const OLD_QUICK_REST_ID = "old-quick-rest";

describe("the property panel of a query", () => {
  test(
    "shows the tabs and the name of the query, and runs it from the Run button, then shows its result",
    async () => {
      const { app, user, query } = await renderPanel({
        queries: [queryDsl({ compType: "js", datasourceId: JS_CODE_ID, comp: { script: "return 7" } })],
      });

      for (const title of ["query.generalTab", "query.notificationTab", "query.advancedTab", "query.variablesTab"]) {
        expect(tab(trans(title))).toBeInTheDocument();
      }
      expect(screen.getByText(QUERY_NAME)).toBeInTheDocument();
      expect(app.store.getState().showResultCompName).toBe("");

      await user.click(screen.getByRole("button", RUN_BUTTON));

      await waitFor(() => expect(query().children.data.getView()).toBe(7));
      await waitFor(() => expect(app.store.getState().showResultCompName).toBe(QUERY_NAME));
    },
    COLD_RENDER_TIMEOUT_MS
  );

  test(
    "the notification tab holds the failure and success notification settings",
    async () => {
      const { user } = await renderPanel();

      await user.click(tab(trans("query.notificationTab")));

      expect(await screen.findByText(trans("query.showFailNotification"))).toBeInTheDocument();
      expect(screen.getByText(trans("query.showSuccessNotification"))).toBeInTheDocument();
      expect(screen.getByText(trans("query.notifyDuration"))).toBeInTheDocument();
    },
    COLD_RENDER_TIMEOUT_MS
  );

  test(
    "the advanced tab of a manual query offers the confirmation, the timeout and cancelPrevious, not the periodic run",
    async () => {
      const { user } = await renderPanel();

      await user.click(tab(trans("query.advancedTab")));

      expect(await screen.findByText(trans("query.showConfirmationModal"))).toBeInTheDocument();
      expect(screen.getByText(trans("query.timeout"))).toBeInTheDocument();
      expect(screen.getByText(trans("query.cancelPrevious"))).toBeInTheDocument();
      expect(screen.queryByText(trans("query.periodic"))).not.toBeInTheDocument();
    },
    COLD_RENDER_TIMEOUT_MS
  );

  test(
    "the advanced tab of an automatic query offers the periodic run, with its period once it is on, and no confirmation",
    async () => {
      const { user, query } = await renderPanel({ queries: [queryDsl({ triggerType: "automatic" })] });

      await user.click(tab(trans("query.advancedTab")));
      await screen.findByText(trans("query.periodic"));
      const periodic = checkboxLabeled(trans("query.periodic"));
      expect(screen.queryByText(trans("query.showConfirmationModal"))).not.toBeInTheDocument();
      expect(screen.queryByText(trans("query.periodicTime"))).not.toBeInTheDocument();
      await user.click(periodic);

      await waitFor(() => expect(query().children.periodic.getView()).toBe(true));
      expect(await screen.findByText(trans("query.periodicTime"))).toBeInTheDocument();
    },
    COLD_RENDER_TIMEOUT_MS
  );

  test(
    "the cancel-previous option is switched from the advanced tab",
    async () => {
      const { user, query } = await renderPanel();

      await user.click(tab(trans("query.advancedTab")));
      await screen.findByText(trans("query.cancelPrevious"));
      await user.click(checkboxLabeled(trans("query.cancelPrevious")));

      await waitFor(() => expect(query().children.cancelPrevious.getView()).toBe(true));
    },
    COLD_RENDER_TIMEOUT_MS
  );

  test.each([
    ["a data source that allows it", { enableTurnOffPreparedStatement: true }, true],
    ["a data source that does not", { enableTurnOffPreparedStatement: false }, false],
  ])(
    "the prepared statement option is offered for %s",
    async (_name, config, offered) => {
      const { user, query } = await renderPanel({
        datasources: [datasource(DATASOURCE_ID, "mysql", config)],
        types: [MYSQL_TYPE],
      });

      await user.click(tab(trans("query.advancedTab")));
      await screen.findByText(trans("query.timeout"));

      const offeredNow = screen.queryByText(trans("query.disablePreparedStatement")) !== null;
      console.log(LOG, _name, "->", offeredNow);
      expect(offeredNow).toBe(offered);
      if (offeredNow) {
        await user.click(checkboxLabeled(trans("query.disablePreparedStatement")));
        await waitFor(() => expect((query().children.comp as any).children.disablePreparedStatement.getView()).toBe(true));
      }
    },
    COLD_RENDER_TIMEOUT_MS
  );

  test(
    "the variables tab lists the query's variables and adds one",
    async () => {
      const { user, query } = await renderPanel({ queries: [queryDsl({ variables: [{ key: "var1", value: "a" }] })] });

      await user.click(tab(trans("query.variablesTab")));
      expect(await screen.findByDisplayValue("var1")).toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: /Add$/ }));

      await waitFor(() => expect(query().children.variables.toJsonValue()).toHaveLength(2));
      const keys = (query().children.variables.toJsonValue() as { key: string }[]).map((variable) => variable.key);
      console.log(LOG, "variables", keys);
      expect(keys[0]).toBe("var1");
      expect(keys[1]).toMatch(/^variable\d+$/);
    },
    COLD_RENDER_TIMEOUT_MS
  );

  test.each([
    ["a data source that is missing", [], [MYSQL_TYPE], true],
    ["a type that is missing", [datasource(DATASOURCE_ID, "mysql")], [], true],
    ["a data source and its type that exist", [datasource(DATASOURCE_ID, "mysql")], [MYSQL_TYPE], false],
  ])(
    "the status of the data source for %s: alert shown is %s",
    async (_name, datasources, types, alert) => {
      await renderPanel({ datasources: datasources as DatasourceInfo[], types: types as unknown[] });

      expect(screen.queryByText(trans("query.dataSourceStatusError")) !== null).toBe(alert);
    },
    COLD_RENDER_TIMEOUT_MS
  );

  test.each(["js", "streamApi", "libraryQuery", "alasql"])(
    "a %s query has no data source to be missing",
    async (compType) => {
      await renderPanel({ queries: [queryDsl({ compType, datasourceId: "" })] });

      expect(screen.queryByText(trans("query.dataSourceStatusError"))).not.toBeInTheDocument();
    },
    COLD_RENDER_TIMEOUT_MS
  );

  test(
    "a quick REST API query needs no data source either",
    async () => {
      await renderPanel({ queries: [queryDsl({ compType: "restApi", datasourceId: QUICK_REST_API_ID, comp: { httpMethod: "GET", path: "" } })] });

      expect(screen.queryByText(trans("query.dataSourceStatusError"))).not.toBeInTheDocument();
    },
    COLD_RENDER_TIMEOUT_MS
  );
});

describe("the stream query in the panel", () => {
  test(
    "offers Run while the socket is closed and Disconnect once it is connected; Disconnect closes it",
    async () => {
      const { user, query } = await renderPanel({
        queries: [queryDsl({ compType: "streamApi", datasourceId: "", triggerType: "manual", comp: { path: "wss://stream.example.test" } })],
      });
      expect(screen.getByRole("button", RUN_BUTTON)).toBeInTheDocument();

      // the real `destroy` still runs (it closes the socket and clears the flag); the spy shows that the button is what called it
      const destroy = jest.spyOn(Object.getPrototypeOf(query().children.comp), "destroy");
      registerRestorer(() => destroy.mockRestore());
      act(() => {
        (query().children.comp as any).children.isSocketConnected.dispatchChangeValueAction(true);
      });

      const disconnect = await screen.findByRole("button", { name: "Disconnect" });
      expect(screen.queryByRole("button", RUN_BUTTON)).not.toBeInTheDocument();
      expect(destroy).not.toHaveBeenCalled();
      await user.click(disconnect);
      expect(destroy).toHaveBeenCalledTimes(1);

      await waitFor(() => expect((query().children.comp as any).children.isSocketConnected.getView()).toBe(false));
      expect(await screen.findByRole("button", RUN_BUTTON)).toBeInTheDocument();
    },
    COLD_RENDER_TIMEOUT_MS
  );
});

describe("the general tab", () => {
  test(
    "a query that still points at the old quick REST API data source is moved to the new one",
    async () => {
      const { query } = await renderPanel({
        queries: [queryDsl({ compType: "restApi", datasourceId: OLD_QUICK_REST_ID, comp: { httpMethod: "GET", path: "" } })],
        datasources: [datasource(OLD_QUICK_REST_ID, "restApi", {}, { creationSource: 2 })],
        types: [{ id: "restApi", name: "REST API" }],
        Panel: QueryGeneralPropertyView,
      });

      await waitFor(() => expect(query().children.datasourceId.getView()).toBe(QUICK_REST_API_ID));
    },
    COLD_RENDER_TIMEOUT_MS
  );

  test(
    "a JavaScript query without a data source gets the JavaScript one",
    async () => {
      const { query } = await renderPanel({
        queries: [queryDsl({ compType: "js", datasourceId: "", comp: { script: "" } })],
        Panel: QueryGeneralPropertyView,
      });

      await waitFor(() => expect(query().children.datasourceId.getView()).toBe(JS_CODE_ID));
    },
    COLD_RENDER_TIMEOUT_MS
  );

  test(
    "the trigger of a SQL query is chosen among the data-query triggers, that of a JavaScript query among its own",
    async () => {
      const sql = await renderPanel({ datasources: [datasource(DATASOURCE_ID, "mysql")], types: [MYSQL_TYPE], Panel: QueryGeneralPropertyView });
      const sqlOptions = await openSelect(sql.user, trans("query.triggerTypeManual"));
      const sqlLabels = sqlOptions();
      sql.view.unmount();
      const js = await renderPanel({
        queries: [queryDsl({ compType: "js", datasourceId: JS_CODE_ID, comp: { script: "" } })],
        Panel: QueryGeneralPropertyView,
      });
      const jsLabels = (await openSelect(js.user, trans("query.triggerTypeManual")))();

      console.log(LOG, "sql triggers", sqlLabels, "js triggers", jsLabels);
      expect(sqlLabels).toContain(trans("query.triggerTypePageLoad"));
      expect(sqlLabels).not.toContain(trans("query.triggerTypeBeforeUnload"));
      expect(jsLabels).toContain(trans("query.triggerTypeBeforeUnload"));
    },
    COLD_RENDER_TIMEOUT_MS
  );

  test(
    "choosing a trigger changes the query's trigger type",
    async () => {
      const { user, query } = await renderPanel({
        datasources: [datasource(DATASOURCE_ID, "mysql")],
        types: [MYSQL_TYPE],
        Panel: QueryGeneralPropertyView,
      });

      await choose(user, trans("query.triggerTypeManual"), trans("query.triggerTypePageLoad"));

      await waitFor(() => expect(query().children.triggerType.getView()).toBe("onPageLoad"));
    },
    COLD_RENDER_TIMEOUT_MS
  );

  test(
    "the query-execution trigger asks which query to follow and lists the other queries, not itself",
    async () => {
      const { user, query } = await renderPanel({
        queries: [
          queryDsl({ triggerType: "onQueryExecution" }),
          queryDsl({ triggerType: "manual" }, "other1"),
          queryDsl({ triggerType: "manual" }, "other2"),
        ],
        selected: QUERY_NAME,
        datasources: [datasource(DATASOURCE_ID, "mysql")],
        types: [MYSQL_TYPE],
        Panel: QueryGeneralPropertyView,
      });

      const labels = (await openSelect(user, selectLabeled(trans("eventHandler.selectQuery"))))();

      console.log(LOG, "queries to follow", labels);
      expect(labels).toEqual(["other1", "other2"]);
      await user.click(await waitFor(() => optionNamed("other2")));
      await waitFor(() => expect(query().children.depQueryName.getView()).toBe("other2"));
    },
    COLD_RENDER_TIMEOUT_MS
  );
});
