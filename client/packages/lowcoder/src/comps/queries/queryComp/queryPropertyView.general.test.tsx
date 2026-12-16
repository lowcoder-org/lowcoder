import "@testing-library/jest-dom";
import { act, screen, waitFor, within } from "@testing-library/react";
import { Modal } from "antd";
import { editorText, findCodeEditors } from "test/controls/controls.test.helpers";
import { silenceConsole } from "test/queries/queries.test.helpers";
import { trans } from "i18n";
import { JS_CODE_ID, QUICK_REST_API_ID } from "constants/datasourceConstants";
// loaded first, as the application does: the comp modules import each other in a cycle
import "../queryComp";
import {
  checkboxLabeled,
  choose,
  datasource,
  DATASOURCE_ID,
  MYSQL_TYPE,
  OTHER_DATASOURCE_ID,
  POSTGRES_TYPE,
  queryDsl,
  QUERY_NAME,
  renderPanel,
  selectLabeled,
} from "test/queries/queryPanel.test.helpers";
import { QueryGeneralPropertyView, QueryVariablesPropertyView } from "./queryPropertyView";

jest.mock("lowcoder-design/src/components/GlobalInstances", () => ({
  messageInstance: { open: jest.fn(), destroy: jest.fn(), error: jest.fn(), success: jest.fn() },
  notificationInstance: {},
  // the confirmation dialogs are antd's own static modal
  modalInstance: jest.requireActual("antd/es/modal").default,
}));

const LOG = "[queryPropertyView.general]";

// the confirmation dialogs are static modals outside the tree of the test: a test that fails before answering one must not leave it for the next
afterEach(() => {
  act(() => Modal.destroyAll());
});
/** The panels mount antd selects, code editors and tabs: cold, they exceed the default 5 s under the load of the full suite. */
const COLD_RENDER_TIMEOUT_MS = 20000;
const GENERAL = { Panel: QueryGeneralPropertyView };
const mysqlSources = () => [datasource(DATASOURCE_ID, "mysql"), datasource(OTHER_DATASOURCE_ID, "mysql")];
/** The select of the data source (resource) of the query. */
const resourceSelect = () => selectLabeled(trans("query.chooseDataSource"));
const dataSourceLabel = (id: string, type = "mysql") => `${type}-${id}(MySQL)`;

describe("the trigger rows of the general tab", () => {
  test(
    "the timeout trigger asks for its delay",
    async () => {
      const { query } = await renderPanel({
        queries: [queryDsl({ triggerType: "onTimeout" })],
        datasources: mysqlSources(),
        types: [MYSQL_TYPE],
        ...GENERAL,
      });

      expect(screen.getByText(trans("query.delayTime"))).toBeInTheDocument();
      expect(screen.queryByText(trans("eventHandler.selectQuery"))).not.toBeInTheDocument();
      expect(query().children.triggerType.getView()).toBe("onTimeout");
    },
    COLD_RENDER_TIMEOUT_MS
  );

  test.each(["manual", "automatic", "onPageLoad", "onInputChange"])(
    "a %s trigger shows neither the delay nor the query to follow",
    async (triggerType) => {
      await renderPanel({ queries: [queryDsl({ triggerType })], datasources: mysqlSources(), types: [MYSQL_TYPE], ...GENERAL });

      expect(screen.queryByText(trans("query.delayTime"))).not.toBeInTheDocument();
      expect(screen.queryByText(trans("eventHandler.selectQuery"))).not.toBeInTheDocument();
    },
    COLD_RENDER_TIMEOUT_MS
  );
});

describe("choosing another data source", () => {
  test(
    "another data source of the same type keeps the trigger and the query's own settings",
    async () => {
      const { user, query } = await renderPanel({
        queries: [queryDsl({ triggerType: "onPageLoad", comp: { mode: "SQL", sql: "select 1" } })],
        datasources: mysqlSources(),
        types: [MYSQL_TYPE],
        ...GENERAL,
      });

      await choose(user, resourceSelect(), dataSourceLabel(OTHER_DATASOURCE_ID));

      await waitFor(() => expect(query().children.datasourceId.getView()).toBe(OTHER_DATASOURCE_ID));
      console.log(LOG, "after the change", JSON.stringify(query().toJsonValue()).slice(0, 300));
      expect(query().children.compType.getView()).toBe("mysql");
      expect(query().children.triggerType.getView()).toBe("onPageLoad");
      expect((query().children.comp as any).children.sql.toJsonValue()).toBe("select 1");
    },
    COLD_RENDER_TIMEOUT_MS
  );

  test(
    "a data source of another type starts the query anew: the new type, its default trigger and no settings",
    async () => {
      const { user, query } = await renderPanel({
        queries: [queryDsl({ triggerType: "onPageLoad", comp: { mode: "SQL", sql: "select 1" } })],
        datasources: [...mysqlSources(), datasource("pg-1", "postgres")],
        types: [MYSQL_TYPE, POSTGRES_TYPE],
        ...GENERAL,
      });

      await choose(user, resourceSelect(), "postgres-pg-1(PostgreSQL)");

      await waitFor(() => expect(query().children.compType.getView()).toBe("postgres"));
      expect(query().children.datasourceId.getView()).toBe("pg-1");
      expect(query().children.triggerType.getView()).toBe("automatic");
      expect((query().children.comp as any).children.sql.toJsonValue()).toBe("");
    },
    COLD_RENDER_TIMEOUT_MS
  );

  test.each([
    [trans("query.executeJSCode"), "js", JS_CODE_ID, "manual"],
    [trans("query.quickRestAPI"), "restApi", QUICK_REST_API_ID, "automatic"],
    [trans("query.quickAlasql"), "alasql", "", "automatic"],
  ])(
    "the built-in resource %s makes a %s query with the trigger it starts with",
    async (label, compType, datasourceId, triggerType) => {
      const { user, query } = await renderPanel({ datasources: mysqlSources(), types: [MYSQL_TYPE], ...GENERAL });

      await choose(user, resourceSelect(), label);

      await waitFor(() => expect(query().children.compType.getView()).toBe(compType));
      expect(query().children.datasourceId.getView()).toBe(datasourceId);
      expect(query().children.triggerType.getView()).toBe(triggerType);
    },
    COLD_RENDER_TIMEOUT_MS
  );

  test(
    "moving a query off a data source that is gone offers to move the other queries that use it, and does so on confirmation",
    async () => {
      const { app, user, query } = await renderPanel({
        queries: [queryDsl({ datasourceId: "gone" }), queryDsl({ datasourceId: "gone" }, "other1"), queryDsl({ datasourceId: "gone" }, "other2"), queryDsl({}, "elsewhere")],
        datasources: mysqlSources(),
        types: [MYSQL_TYPE],
        ...GENERAL,
      });

      await choose(user, resourceSelect(), dataSourceLabel(OTHER_DATASOURCE_ID));

      const dialog = await screen.findByRole("dialog");
      expect(within(dialog).getByText(trans("query.updateExceptionDataSourceTitle"))).toBeInTheDocument();
      expect(within(dialog).getByText("other1")).toBeInTheDocument();
      expect(within(dialog).getByText("other2")).toBeInTheDocument();
      expect(within(dialog).queryByText("elsewhere")).not.toBeInTheDocument();
      await user.click(within(dialog).getByRole("button", { name: trans("query.update") }));
      app.flush();

      const datasourceOf = (name: string) =>
        app
          .root()
          .children.queries.getView()
          .find((q) => q.children.name.getView() === name)!
          .children.datasourceId.getView();
      await waitFor(() => expect(datasourceOf("other1")).toBe(OTHER_DATASOURCE_ID));
      expect(datasourceOf("other2")).toBe(OTHER_DATASOURCE_ID);
      expect(datasourceOf("elsewhere")).toBe(DATASOURCE_ID);
      expect(query().children.datasourceId.getView()).toBe(OTHER_DATASOURCE_ID);
    },
    COLD_RENDER_TIMEOUT_MS
  );

  test(
    "no confirmation is offered when no other query uses the missing data source",
    async () => {
      const { user, query } = await renderPanel({
        queries: [queryDsl({ datasourceId: "gone" })],
        datasources: mysqlSources(),
        types: [MYSQL_TYPE],
        ...GENERAL,
      });

      await choose(user, resourceSelect(), dataSourceLabel(OTHER_DATASOURCE_ID));

      await waitFor(() => expect(query().children.datasourceId.getView()).toBe(OTHER_DATASOURCE_ID));
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    },
    COLD_RENDER_TIMEOUT_MS
  );
});

describe("the SQL mode", () => {
  test(
    "a SQL query offers the SQL and GUI modes and shows the table and operation of the GUI mode when it is chosen",
    async () => {
      const { user, query } = await renderPanel({
        datasources: mysqlSources(),
        types: [MYSQL_TYPE],
        ...GENERAL,
      });
      expect(screen.queryByText(trans("sqlQuery.operation"))).not.toBeInTheDocument();

      await choose(user, trans("sqlQuery.sqlMode"), trans("sqlQuery.guiMode"));

      await waitFor(() => expect((query().children.comp as any).children.mode.getView()).toBe("GUI"));
      expect(await screen.findByText(trans("sqlQuery.operation"))).toBeInTheDocument();
      expect(screen.getByText(trans("sqlQuery.table"))).toBeInTheDocument();
    },
    COLD_RENDER_TIMEOUT_MS
  );

  test.each(["clickHouse", "snowflake", "tdengine", "dameng", "alasql"])(
    "a %s query has no GUI mode",
    async (compType) => {
      await renderPanel({ queries: [queryDsl({ compType, datasourceId: "", comp: {} })], ...GENERAL });

      expect(screen.queryByText(trans("sqlQuery.sqlMode"))).not.toBeInTheDocument();
    },
    COLD_RENDER_TIMEOUT_MS
  );
});

describe("the placement of the panel", () => {
  test(
    "in the query library there is no trigger and no event handler, and the prepared statement option comes with the settings",
    async () => {
      const { user, query } = await renderPanel({
        datasources: [datasource(DATASOURCE_ID, "mysql", { enableTurnOffPreparedStatement: true })],
        types: [MYSQL_TYPE],
        ...GENERAL,
        panelProps: { placement: "queryLibrary" },
      });

      expect(screen.queryByText(trans("query.triggerType"))).not.toBeInTheDocument();
      expect(screen.queryByText(trans("eventHandler.eventHandlers"))).not.toBeInTheDocument();
      await user.click(checkboxLabeled(trans("query.disablePreparedStatement")));
      await waitFor(() => expect((query().children.comp as any).children.disablePreparedStatement.getView()).toBe(true));
    },
    COLD_RENDER_TIMEOUT_MS
  );

  test(
    "in the editor the trigger and the event handlers are there, and so is no prepared statement option next to the settings",
    async () => {
      await renderPanel({
        datasources: [datasource(DATASOURCE_ID, "mysql", { enableTurnOffPreparedStatement: true })],
        types: [MYSQL_TYPE],
        ...GENERAL,
      });

      expect(screen.getByText(trans("query.triggerType"))).toBeInTheDocument();
      expect(screen.getByText(trans("eventHandler.eventHandlers"))).toBeInTheDocument();
      expect(screen.queryByText(trans("query.disablePreparedStatement"))).not.toBeInTheDocument();
    },
    COLD_RENDER_TIMEOUT_MS
  );

  test.each([
    ["postgres", true],
    ["mysql", true],
    ["restApi", true],
    ["js", false],
  ])(
    "the interactive demo of a %s query is offered: %s",
    async (compType, offered) => {
      await renderPanel({
        queries: [queryDsl({ compType, datasourceId: compType === "js" ? JS_CODE_ID : compType === "restApi" ? QUICK_REST_API_ID : DATASOURCE_ID, comp: compType === "restApi" ? { httpMethod: "GET", path: "" } : {} })],
        datasources: mysqlSources(),
        types: [MYSQL_TYPE, POSTGRES_TYPE],
        ...GENERAL,
      });

      expect(screen.queryByText(trans("editorTutorials.interactiveDemo")) !== null).toBe(offered);
    },
    COLD_RENDER_TIMEOUT_MS
  );
});

describe("the data source list of the panel", () => {
  test(
    "a developer of the organization is offered to create a data source from the list",
    async () => {
      const { user } = await renderPanel({ datasources: mysqlSources(), types: [MYSQL_TYPE], orgDev: true, ...GENERAL });

      await user.click(resourceSelect().querySelector(".ant-select-selector") as HTMLElement);

      expect(await screen.findByText(trans("query.createDataSource"))).toBeInTheDocument();
    },
    COLD_RENDER_TIMEOUT_MS
  );

  test(
    "another member is not",
    async () => {
      const { user } = await renderPanel({ datasources: mysqlSources(), types: [MYSQL_TYPE], orgDev: false, ...GENERAL });

      await user.click(resourceSelect().querySelector(".ant-select-selector") as HTMLElement);

      await screen.findByText(trans("query.executeJSCode"));
      expect(screen.queryByText(trans("query.createDataSource"))).not.toBeInTheDocument();
    },
    COLD_RENDER_TIMEOUT_MS
  );
});

describe("the variables view of a query", () => {
  test(
    "shows the settings of the query's own data source type, without the data source choice",
    async () => {
      // the view writes a debug line of the data source id to the console
      silenceConsole("log");
      const { query } = await renderPanel({
        queries: [queryDsl({ compType: "js", datasourceId: JS_CODE_ID, comp: { script: "return 1" } })],
        Panel: QueryVariablesPropertyView,
      });

      const [editor] = await findCodeEditors(1);

      expect(editorText(editor)).toBe("return 1");
      expect(screen.queryByText(trans("query.chooseDataSource"))).not.toBeInTheDocument();
      expect(query().children.name.getView()).toBe(QUERY_NAME);
    },
    COLD_RENDER_TIMEOUT_MS
  );
});
