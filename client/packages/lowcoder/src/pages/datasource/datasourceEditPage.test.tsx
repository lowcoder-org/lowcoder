import { screen, waitFor } from "@testing-library/react";
import { Route } from "react-router-dom";
import { DATASOURCE_URL } from "constants/routesURL";
import { trans } from "i18n";
import { datasourceSagas } from "redux/sagas/datasourceSagas";
import { rejection, stubApi } from "test/httpBoundary.test.helpers";
import { setupUser } from "test/user.test.helpers";
import {
  authTest,
  DATASOURCE_ORG_ID,
  DATASOURCE_TYPES,
  fieldInput,
  makeDatasource,
  makeTypeInfo,
  renderDatasourcePage,
  silenceConsole,
  spyHistory,
  spyWindowOpen,
  stubBuildVariable,
} from "test/authDatasource/authDatasource.test.helpers";
import { JsPluginQueryMap } from "constants/queryConstants";
import { registerRestorer } from "test/teardown.test.helpers";
import { DatasourceEditPage } from "./datasourceEditPage";

const CREATE_PATH = "/datasource/new/:datasourceType";
const EDIT_PATH = "/datasource/:datasourceId";
const CREATE_URL = "datasources";
const TEST_URL = "datasources/test";
const GET_URL = "datasources/ds-1";
const PUT_URL = "datasources/ds-1";
const SAVE = trans("query.save");
const TEST_CONNECTION = trans("query.testConnection");
const SAVED = makeDatasource({ id: "ds-new", name: "Billing" });

const page = (route: string, path: string) => renderDatasourcePage(<DatasourceEditPage />, { route, path, sagas: [datasourceSagas] });

async function fillMysqlForm(user: ReturnType<typeof setupUser>) {
  await user.type(fieldInput("name"), "Billing");
  await user.type(fieldInput("host"), "db.example.com");
  await user.type(fieldInput("database"), "billing");
  await user.type(fieldInput("username"), "app");
}

describe("DatasourceEditPage: creating a data source", () => {
  authTest("the type's name and form are shown, with the buttons to go back, test and save", async () => {
    spyHistory();
    page("/datasource/new/mysql", CREATE_PATH);
    expect(await screen.findByText("MySQL", { selector: "div" })).toBeInTheDocument();
    expect(screen.getByText(trans("query.returnList"))).toBeInTheDocument();
    expect(fieldInput("name")).not.toBeNull();
    expect(fieldInput("port").value).toBe("3306");
    expect(screen.getByRole("button", { name: TEST_CONNECTION })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: SAVE })).toBeEnabled();
  });

  authTest("the way back opens the list and the documents button opens the type's tutorial in a new tab", async () => {
    const user = setupUser();
    const { push } = spyHistory();
    const open = spyWindowOpen();
    page("/datasource/new/googleSheets", CREATE_PATH);
    await user.click(await screen.findByText(trans("query.viewDocuments")));
    expect(open).toHaveBeenCalledWith("https://docs.lowcoder.cloud/connect-your-data/apis-as-datasource/google-sheets", "_blank");
    await user.click(screen.getByText(trans("query.returnList")));
    expect(push.mock.calls).toEqual([[DATASOURCE_URL]]);
  });

  authTest("a type without a tutorial has no documents button", async () => {
    spyHistory();
    page("/datasource/new/snowflake", CREATE_PATH);
    await screen.findByText("Snowflake", { selector: "div" });
    expect(screen.queryByText(trans("query.viewDocuments"))).not.toBeInTheDocument();
  });

  authTest("saving a filled form creates the data source with the typed settings, tells the user and opens the list", async () => {
    const user = setupUser();
    const { push } = spyHistory();
    const api = stubApi({ post: { [CREATE_URL]: { success: true, data: SAVED } } });
    const view = page("/datasource/new/mysql", CREATE_PATH);
    await screen.findByText("MySQL", { selector: "div" });

    await fillMysqlForm(user);
    await user.click(screen.getByRole("button", { name: SAVE }));

    await waitFor(() => expect(push.mock.calls).toEqual([[DATASOURCE_URL]]));
    const [request] = api.callsTo("post", CREATE_URL);
    console.log("[datasourceEditPage] create request", JSON.stringify(request.body));
    expect(request.body).toMatchObject({
      name: "Billing",
      type: "mysql",
      organizationId: DATASOURCE_ORG_ID,
      datasourceConfig: { host: "db.example.com", port: "3306", database: "billing", username: "app" },
    });
    expect((request.body as { id?: string }).id).toBeUndefined();
    expect(view.messages.success).toHaveBeenCalledWith(trans("query.saveSuccessfully"));
  });

  authTest("a form with required fields left empty is not sent", async () => {
    const user = setupUser();
    spyHistory();
    const api = stubApi();
    page("/datasource/new/mysql", CREATE_PATH);
    await screen.findByText("MySQL", { selector: "div" });
    await user.click(screen.getByRole("button", { name: SAVE }));
    await screen.findByText(trans("query.datasourceNameRuleMessage"));
    expect(api.calls()).toEqual([]);
  });

  authTest("a refused creation shows the server's message, stays on the page and offers saving again", async () => {
    const user = setupUser();
    const { push } = spyHistory();
    silenceConsole("error");
    stubApi({ post: { [CREATE_URL]: rejection(new Error("name taken")) } });
    const view = page("/datasource/new/mysql", CREATE_PATH);
    await screen.findByText("MySQL", { selector: "div" });
    await fillMysqlForm(user);
    await user.click(screen.getByRole("button", { name: SAVE }));
    await waitFor(() => expect(view.messages.error).toHaveBeenCalledWith("name taken"));
    expect(push).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.getByRole("button", { name: SAVE })).toBeEnabled());
  });

  authTest("the connection test posts the settings to the test address and reports a success", async () => {
    const user = setupUser();
    spyHistory();
    const api = stubApi({ post: { [TEST_URL]: { success: true, code: 1 } } });
    const view = page("/datasource/new/mysql", CREATE_PATH);
    await screen.findByText("MySQL", { selector: "div" });
    await fillMysqlForm(user);
    await user.click(screen.getByRole("button", { name: TEST_CONNECTION }));
    await waitFor(() => expect(view.messages.success).toHaveBeenCalledWith(trans("query.connectSuccessfully")));
    expect(api.callsTo("post", TEST_URL)[0].body).toMatchObject({ name: "Billing", type: "mysql" });
  });

  authTest("a type that cannot be tested (REST API) has no test button", async () => {
    spyHistory();
    page("/datasource/new/restApi", CREATE_PATH);
    await screen.findByText("REST API", { selector: "div" });
    expect(screen.queryByRole("button", { name: TEST_CONNECTION })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: SAVE })).toBeInTheDocument();
  });

  authTest("a type that needs a whitelist lists the server addresses, a type that does not has no such section", async () => {
    stubBuildVariable("REACT_APP_SERVER_IPS", "10.0.0.1,,10.0.0.2");
    spyHistory();
    const { unmount } = page("/datasource/new/mysql", CREATE_PATH);
    await screen.findByText(trans("query.whitelist"));
    expect(screen.getByText(/Address/)).toBeInTheDocument();
    expect(screen.getByText("10.0.0.1")).toBeInTheDocument();
    expect(screen.getByText("10.0.0.2")).toBeInTheDocument();
    unmount();

    page("/datasource/new/smtp", CREATE_PATH);
    await screen.findByText("SMTP", { selector: "div" });
    expect(screen.queryByText(trans("query.whitelist"))).not.toBeInTheDocument();
  });

  authTest("without server addresses the whitelist notice is shown without a list", async () => {
    stubBuildVariable("REACT_APP_SERVER_IPS", "");
    spyHistory();
    page("/datasource/new/mysql", CREATE_PATH);
    await screen.findByText(trans("query.whitelist"));
    expect(screen.queryByText(/Address/)).not.toBeInTheDocument();
  });

  authTest("a plugin type is drawn with the generic plugin form and its test button follows the plugin's validation flag", async () => {
    spyHistory();
    const plugin = makeTypeInfo({
      id: "duck",
      name: "DuckDB",
      definition: {
        id: "duck",
        icon: "duck.svg",
        shouldValidateDataSourceConfig: true,
        dataSourceConfig: { type: "dataSource", params: [{ type: "textInput", key: "file", label: "File" }] },
        queryConfig: { type: "query", label: "q", actions: [] },
      },
    });
    renderDatasourcePage(<DatasourceEditPage />, { route: "/datasource/new/duck", path: CREATE_PATH, types: [...DATASOURCE_TYPES, plugin] });
    expect((await screen.findAllByText("DuckDB", { selector: "div" })).length).toBeGreaterThan(0);
    expect(screen.getAllByText("File").length).toBeGreaterThan(0);
    expect(screen.getAllByRole("button", { name: TEST_CONNECTION }).length).toBeGreaterThan(0);
  });

  authTest("saving a new plugin data source makes its queries available under the data source's own type", async () => {
    const user = setupUser();
    spyHistory();
    const definition = {
      id: "duck",
      icon: "duck.svg",
      dataSourceConfig: { type: "dataSource", params: [{ type: "textInput", key: "file", label: "File" }] },
      queryConfig: {
        type: "query",
        label: "Query",
        actions: [{ actionName: "run", label: "Run", params: [{ type: "textInput", key: "sql", label: "SQL" }] }],
      },
    };
    const plugin = makeTypeInfo({ id: "duck", name: "DuckDB", definition });
    const created = makeDatasource({ id: "ds-duck", name: "My duck", type: "duck", datasourceConfig: { file: "a.db" }, pluginDefinition: definition });
    stubApi({ post: { [CREATE_URL]: { success: true, data: created } } });
    registerRestorer(() => delete JsPluginQueryMap["duck:ds-duck"]);
    renderDatasourcePage(<DatasourceEditPage />, {
      route: "/datasource/new/duck",
      path: CREATE_PATH,
      types: [...DATASOURCE_TYPES, plugin],
      sagas: [datasourceSagas],
    });
    await screen.findByRole("button", { name: SAVE });
    expect(JsPluginQueryMap["duck:ds-duck"]).toBeUndefined();

    await user.type(fieldInput("name"), "My duck");
    await user.click(screen.getByRole("button", { name: SAVE }));

    await waitFor(() => expect(JsPluginQueryMap["duck:ds-duck"]).toBeDefined());
  });

  authTest("a type that nobody offers a form for shows its header but no form and no buttons", async () => {
    spyHistory();
    renderDatasourcePage(<DatasourceEditPage />, { route: "/datasource/new/unknown", path: CREATE_PATH });
    await screen.findByText(trans("query.chooseDatasourceType"));
    expect(screen.queryByRole("button", { name: SAVE })).not.toBeInTheDocument();
  });
});

describe("DatasourceEditPage: editing a data source", () => {
  const stored = makeDatasource({ id: "ds-1", name: "Orders DB", type: "mysql" });

  authTest("a spinner is shown while the data source loads, then its name and stored settings fill the form", async () => {
    spyHistory();
    stubApi({ get: { [GET_URL]: { success: true, data: stored } } });
    page("/datasource/ds-1", EDIT_PATH);
    expect(document.querySelector(".ant-spin")).not.toBeNull();
    expect(screen.queryByRole("button", { name: SAVE })).not.toBeInTheDocument();

    await screen.findByRole("button", { name: SAVE });
    expect(fieldInput("name").value).toBe("Orders DB");
    expect(fieldInput("host").value).toBe("db.example.com");
    expect(fieldInput("database").value).toBe("orders");
    expect(screen.getByText("Orders DB", { selector: "div" })).toBeInTheDocument();
  });

  authTest("saving updates that data source with the changed settings and opens the list", async () => {
    const user = setupUser();
    const { push } = spyHistory();
    const api = stubApi({
      get: { [GET_URL]: { success: true, data: stored } },
      put: { [PUT_URL]: { success: true, data: stored } },
    });
    const view = page("/datasource/ds-1", EDIT_PATH);
    await screen.findByRole("button", { name: SAVE });

    await user.clear(fieldInput("database"));
    await user.type(fieldInput("database"), "orders2");
    await user.click(screen.getByRole("button", { name: SAVE }));

    await waitFor(() => expect(push.mock.calls).toEqual([[DATASOURCE_URL]]));
    const [request] = api.callsTo("put", PUT_URL);
    expect(request.body).toMatchObject({
      id: "ds-1",
      type: "mysql",
      organizationId: DATASOURCE_ORG_ID,
      name: "Orders DB",
      datasourceConfig: { host: "db.example.com", database: "orders2" },
    });
    expect(view.messages.success).toHaveBeenCalledWith(trans("query.saveSuccessfully"));
  });

  authTest("the connection test of a stored data source carries its id and type", async () => {
    const user = setupUser();
    spyHistory();
    const api = stubApi({
      get: { [GET_URL]: { success: true, data: stored } },
      post: { [TEST_URL]: { success: true, code: 1 } },
    });
    const view = page("/datasource/ds-1", EDIT_PATH);
    await screen.findByRole("button", { name: SAVE });
    await user.click(screen.getByRole("button", { name: TEST_CONNECTION }));
    await waitFor(() => expect(view.messages.success).toHaveBeenCalledWith(trans("query.connectSuccessfully")));
    expect(api.callsTo("post", TEST_URL)[0].body).toMatchObject({ id: "ds-1", type: "mysql" });
  });

  authTest("a stored plugin data source is drawn with the plugin form from its own definition", async () => {
    spyHistory();
    const pluginSource = makeDatasource({
      id: "ds-1",
      name: "My duck",
      type: "duck",
      datasourceConfig: { file: "a.db" },
      pluginDefinition: {
        id: "duck",
        icon: "duck.svg",
        dataSourceConfig: { type: "dataSource", params: [{ type: "textInput", key: "file", label: "File" }] },
        queryConfig: { type: "query", label: "q", actions: [] },
      },
    });
    stubApi({ get: { [GET_URL]: { success: true, data: pluginSource } } });
    page("/datasource/ds-1", EDIT_PATH);
    await screen.findByRole("button", { name: SAVE });
    expect(fieldInput("file").value).toBe("a.db");
    expect(screen.queryByRole("button", { name: TEST_CONNECTION })).not.toBeInTheDocument();
  });

  authTest("a data source that the server refuses to give has no form and no save button", async () => {
    spyHistory();
    silenceConsole("error");
    const api = stubApi({ get: { [GET_URL]: { success: false, code: 5, message: "gone" } } });
    page("/datasource/ds-1", EDIT_PATH);
    await waitFor(() => expect(api.callsTo("get", GET_URL)).toHaveLength(1));
    await waitFor(() => expect(document.querySelector(".ant-spin")).toBeNull());
    expect(screen.queryByRole("button", { name: SAVE })).not.toBeInTheDocument();
    expect(fieldInput("name")).toBeNull();
  });

  authTest("a data source whose request fails has no form and no save button either", async () => {
    spyHistory();
    silenceConsole("error");
    const api = stubApi({ get: { [GET_URL]: rejection(new Error("offline")) } });
    page("/datasource/ds-1", EDIT_PATH);
    await waitFor(() => expect(api.callsTo("get", GET_URL)).toHaveLength(1));
    await waitFor(() => expect(document.querySelector(".ant-spin")).toBeNull());
    expect(screen.queryByRole("button", { name: SAVE })).not.toBeInTheDocument();
    expect(fieldInput("name")).toBeNull();
  });

  authTest("without an id in the address nothing is fetched", async () => {
    spyHistory();
    const api = stubApi();
    renderDatasourcePage(
      <Route path="/datasource/new/:datasourceType">
        <DatasourceEditPage />
      </Route>,
      { route: "/datasource/new/mysql" }
    );
    await screen.findByText("MySQL", { selector: "div" });
    expect(api.calls()).toEqual([]);
  });
});
