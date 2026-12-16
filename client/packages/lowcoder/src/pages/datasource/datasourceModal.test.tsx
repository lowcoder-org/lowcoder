import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { trans } from "i18n";
import { datasourceSagas } from "redux/sagas/datasourceSagas";
import { rejection, stubApi } from "test/httpBoundary.test.helpers";
import { setupUser } from "test/user.test.helpers";
import {
  authTest,
  DATASOURCE_ORG_ID,
  fieldInput,
  makeDatasource,
  renderDatasourcePage,
  silenceConsole,
  spyWindowOpen,
} from "test/authDatasource/authDatasource.test.helpers";
import { DatasourceFormManifest } from "./form/datasourceFormRegistry";
import {
  CreateDataSourceModal,
  DatasourceModal,
  DatasourceModalFooter,
  DataSourceModalTitle,
} from "./datasourceModal";

const CREATE_URL = "datasources";
const TEST_URL = "datasources/test";
const PUT_URL = "datasources/ds-1";
const SAVE = trans("query.save");
const TEST_CONNECTION = trans("query.testConnection");
const TRIGGER = "New data source";
const SAVED = makeDatasource({ id: "ds-new", name: "Billing" });
const GOOGLE_DOCS = "https://docs.lowcoder.cloud/connect-your-data/apis-as-datasource/google-sheets";

/** A footer form state, as `useDatasourceForm` hands it to the footer. */
function formState(overrides: Record<string, unknown> = {}) {
  return {
    testLoading: false,
    createLoading: false,
    isReadyToSubmit: true,
    genRequest: jest.fn(() => ({ name: "n", type: "mysql", organizationId: "o", datasourceConfig: {} })),
    resolveTest: jest.fn(),
    resolveCreate: jest.fn(),
    ...overrides,
  } as any;
}
const MANIFEST: DatasourceFormManifest = { form: () => <div /> };

async function fillMysqlForm(user: ReturnType<typeof setupUser>) {
  await user.type(fieldInput("name"), "Billing");
  await user.type(fieldInput("host"), "db.example.com");
  await user.type(fieldInput("database"), "billing");
}

describe("DataSourceModalTitle", () => {
  test("a title alone has no documents button", () => {
    render(<DataSourceModalTitle title="Pick" />);
    expect(screen.getByText("Pick")).toBeInTheDocument();
    expect(screen.queryByText(trans("query.viewDocuments"))).not.toBeInTheDocument();
  });

  test("a type with a tutorial offers it in a new tab", async () => {
    const user = setupUser();
    const open = spyWindowOpen();
    render(<DataSourceModalTitle title="Sheets" dataSourceType="googleSheets" />);
    await user.click(screen.getByText(trans("query.viewDocuments")));
    expect(open).toHaveBeenCalledWith(GOOGLE_DOCS, "_blank");
  });

  test("a type without a tutorial has no documents button", () => {
    render(<DataSourceModalTitle title="Snow" dataSourceType="snowflake" />);
    expect(screen.queryByText(trans("query.viewDocuments"))).not.toBeInTheDocument();
  });
});

describe("DatasourceModalFooter", () => {
  test("without a type nothing is drawn", () => {
    const { container } = render(<DatasourceModalFooter datasourceForm={formState()} formManifest={MANIFEST} />);
    expect(container).toBeEmptyDOMElement();
  });

  test("without a form for the type nothing is drawn", () => {
    const { container } = render(<DatasourceModalFooter datasourceForm={formState()} dataSourceType="mysql" />);
    expect(container).toBeEmptyDOMElement();
  });

  test("test and save buttons run the form's test and create with the request it generates", async () => {
    const user = setupUser();
    const form = formState();
    const onCreated = jest.fn();
    render(
      <DatasourceModalFooter datasourceForm={form} dataSourceType="mysql" dataSourceId="ds-9" formManifest={MANIFEST} onCreated={onCreated} />
    );
    await user.click(screen.getByRole("button", { name: TEST_CONNECTION }));
    expect(form.genRequest).toHaveBeenCalledWith({ datasourceId: "ds-9", datasourceType: "mysql" });
    expect(form.resolveTest).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole("button", { name: SAVE }));
    expect(form.resolveCreate).toHaveBeenCalledWith({
      datasourceId: "ds-9",
      request: { name: "n", type: "mysql", organizationId: "o", datasourceConfig: {} },
      afterCreate: onCreated,
    });
  });

  test("a form that cannot be tested has no test button, and a form that is not ready cannot be saved", () => {
    render(
      <DatasourceModalFooter
        datasourceForm={formState({ isReadyToSubmit: false })}
        dataSourceType="restApi"
        formManifest={{ ...MANIFEST, enableTest: false }}
      />
    );
    expect(screen.queryByRole("button", { name: TEST_CONNECTION })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: SAVE })).toBeDisabled();
  });

  test("while saving the save button shows no label", () => {
    render(<DatasourceModalFooter datasourceForm={formState({ createLoading: true })} dataSourceType="mysql" formManifest={MANIFEST} />);
    expect(screen.queryByText(SAVE)).not.toBeInTheDocument();
  });
});

describe("CreateDataSourceModal", () => {
  authTest("a new data source goes through the type step to the form step and is saved", async () => {
    const user = setupUser();
    const api = stubApi({ post: { [CREATE_URL]: { success: true, data: SAVED } } });
    const onCreated = jest.fn();
    const view = renderDatasourcePage(<CreateDataSourceModal open onCreated={onCreated} />, { sagas: [datasourceSagas] });

    expect(await screen.findByText(trans("query.chooseDatasourceType"))).toBeInTheDocument();
    await user.click(screen.getByText("MySQL").closest("button")!);
    await screen.findByText(trans("query.testConnection"));
    expect(fieldInput("name")).not.toBeNull();
    expect(fieldInput("port").value).toBe("3306");

    await fillMysqlForm(user);
    await user.click(screen.getByRole("button", { name: SAVE }));

    await waitFor(() => expect(onCreated).toHaveBeenCalledWith(SAVED));
    expect(api.callsTo("post", CREATE_URL)[0].body).toMatchObject({
      name: "Billing",
      type: "mysql",
      organizationId: DATASOURCE_ORG_ID,
      datasourceConfig: { host: "db.example.com", database: "billing" },
    });
    expect(view.messages.success).toHaveBeenCalledWith(trans("query.saveSuccessfully"));
  });

  authTest("the back link of the form step returns to the type step, and cancelling asks the owner to close", async () => {
    const user = setupUser();
    const onCancel = jest.fn();
    renderDatasourcePage(<CreateDataSourceModal open onCreated={jest.fn()} onCancel={onCancel} />);
    await user.click((await screen.findByText("PostgreSQL")).closest("button")!);
    await screen.findByText(SAVE);

    await user.click(screen.getByText("icon-Pack-up.svg"));
    expect(await screen.findByText(trans("query.chooseDatasourceType"))).toBeInTheDocument();

    await user.click(screen.getByText("icon-close.svg"));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  authTest("a stored data source opens on the form step, filled in, without a back link, and saving updates it", async () => {
    const user = setupUser();
    const stored = makeDatasource({ id: "ds-1", name: "Orders DB", type: "mysql" });
    const api = stubApi({ put: { [PUT_URL]: { success: true, data: stored } } });
    const onCreated = jest.fn();
    renderDatasourcePage(<CreateDataSourceModal open dataSource={stored} onCreated={onCreated} />, { sagas: [datasourceSagas] });

    await screen.findByRole("button", { name: SAVE });
    expect(fieldInput("name").value).toBe("Orders DB");
    expect(fieldInput("host").value).toBe("db.example.com");
    expect(screen.queryByText("icon-Pack-up.svg")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: SAVE }));
    await waitFor(() => expect(onCreated).toHaveBeenCalledWith(stored));
    expect(api.callsTo("put", PUT_URL)[0].body).toMatchObject({ id: "ds-1", name: "Orders DB" });
  });

  authTest("a save that the server refuses shows the message and does not report a new data source", async () => {
    const user = setupUser();
    silenceConsole("error");
    stubApi({ post: { [CREATE_URL]: rejection(new Error("name taken")) } });
    const onCreated = jest.fn();
    const view = renderDatasourcePage(<CreateDataSourceModal open onCreated={onCreated} />, { sagas: [datasourceSagas] });
    await user.click((await screen.findByText("MySQL")).closest("button")!);
    await screen.findByText(SAVE);
    await fillMysqlForm(user);
    await user.click(screen.getByRole("button", { name: SAVE }));
    await waitFor(() => expect(view.messages.error).toHaveBeenCalledWith("name taken"));
    expect(onCreated).not.toHaveBeenCalled();
  });

  authTest("the connection test runs from the modal's footer", async () => {
    const user = setupUser();
    const api = stubApi({ post: { [TEST_URL]: { success: true, code: 1 } } });
    const view = renderDatasourcePage(<CreateDataSourceModal open onCreated={jest.fn()} />);
    await user.click((await screen.findByText("MySQL")).closest("button")!);
    await screen.findByText(SAVE);
    await fillMysqlForm(user);
    await user.click(screen.getByRole("button", { name: TEST_CONNECTION }));
    await waitFor(() => expect(view.messages.success).toHaveBeenCalledWith(trans("query.connectSuccessfully")));
    expect(api.callsTo("post", TEST_URL)).toHaveLength(1);
  });

  authTest("a type without a registered form opens a form step with a title but no form and no buttons", async () => {
    const user = setupUser();
    renderDatasourcePage(<CreateDataSourceModal open onCreated={jest.fn()} />, {
      types: [{ id: "alasql", name: "AlaSQL", version: "1", hasStructureInfo: false }],
    });
    await user.click((await screen.findByText("AlaSQL")).closest("button")!);
    await screen.findByText("icon-Pack-up.svg");
    expect(screen.queryByText(trans("query.chooseDatasourceType"))).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: SAVE })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: TEST_CONNECTION })).not.toBeInTheDocument();
    expect(fieldInput("name")).toBeNull();
  });
});

describe("DatasourceModal", () => {
  authTest("the create button opens the modal on a mouse press, tells the owner and keeps the press from reaching its parents", async () => {
    const afterMouseDown = jest.fn();
    const parentMouseDown = jest.fn();
    renderDatasourcePage(
      <div onMouseDown={parentMouseDown}>
        <DatasourceModal mode="create" text={TRIGGER} afterMouseDown={afterMouseDown} />
      </div>
    );
    expect(screen.queryByText(trans("query.chooseDatasourceType"))).not.toBeInTheDocument();

    fireEvent.mouseDown(screen.getByText(TRIGGER));

    expect(await screen.findByText(trans("query.chooseDatasourceType"))).toBeInTheDocument();
    expect(afterMouseDown).toHaveBeenCalledTimes(1);
    expect(parentMouseDown).not.toHaveBeenCalled();
  });

  authTest("the edit button of a stored data source opens its form; a created data source closes the modal and is reported", async () => {
    const user = setupUser();
    const stored = makeDatasource({ id: "ds-1", name: "Orders DB", type: "mysql" });
    stubApi({ put: { [PUT_URL]: { success: true, data: stored } } });
    const onDatasourceChange = jest.fn();
    renderDatasourcePage(<DatasourceModal mode="edit" text="Edit it" datasource={stored} onDatasourceChange={onDatasourceChange} />, {
      sagas: [datasourceSagas],
    });

    fireEvent.mouseDown(screen.getByText("Edit it"));
    await screen.findByRole("button", { name: SAVE });
    await user.click(screen.getByRole("button", { name: SAVE }));

    await waitFor(() => expect(onDatasourceChange).toHaveBeenCalledWith(stored));
    await waitFor(() => expect(screen.queryByRole("button", { name: SAVE })).not.toBeInTheDocument());
  });

  authTest("a hidden edit button is not shown, and keys and clicks inside the modal do not reach the parents", async () => {
    const parent = jest.fn();
    renderDatasourcePage(
      <div onKeyDown={parent} onClick={parent} onMouseDown={parent}>
        <DatasourceModal mode="edit" text="Edit it" hidden />
      </div>
    );
    expect(screen.getByText("Edit it")).not.toBeVisible();
    fireEvent.mouseDown(screen.getByText("Edit it"));
    await screen.findByText(trans("query.chooseDatasourceType"));
    fireEvent.keyDown(screen.getByText(trans("query.chooseDatasourceType")), { key: "a" });
    fireEvent.click(screen.getByText(trans("query.chooseDatasourceType")));
    expect(parent).not.toHaveBeenCalled();
  });
});
