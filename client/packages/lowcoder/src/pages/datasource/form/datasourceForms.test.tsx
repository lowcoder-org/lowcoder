import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { ReactElement } from "react";
import { HttpConfig, SSLCertVerificationEnum } from "api/datasourceApi";
import { Datasource } from "constants/datasourceConstants";
import { trans } from "i18n";
import { setupUser } from "test/user.test.helpers";
import {
  authTest,
  fieldInput,
  makeDatasource,
  makeSystemConfig,
  renderDatasourcePage,
  signedInUser,
} from "test/authDatasource/authDatasource.test.helpers";
import { DatasourceFormProps } from "./datasourceFormRegistry";
import { GoogleSheetsDatasourceForm } from "./googleSheetsDatasourceForm";
import { GraphqlDatasourceForm } from "./graphqlDatasourceForm";
import { HttpDatasourceForm } from "./httpDatasourceForm";
import { MongoDatasourceForm } from "./mongoDatasourceForm";
import { OracleDatasourceForm } from "./oracleDatasourceForm";
import { RedisDatasourceForm } from "./redisDatasourceForm";
import { PluginDataSourceForm } from "./pluginDataSourceForm";
import { useDatasourceForm } from "./useDatasourceForm";

let form: ReturnType<typeof useDatasourceForm>;

type FormComponent = (props: DatasourceFormProps) => JSX.Element;

/** One data source form inside the real `useDatasourceForm`, as the pages put it. */
function Harness(props: { Form: FormComponent; datasource?: Datasource; typeInfo?: DatasourceFormProps["dataSourceTypeInfo"] }) {
  form = useDatasourceForm();
  return (
    <props.Form
      form={form.form}
      datasource={props.datasource as Datasource}
      dataSourceTypeInfo={props.typeInfo}
      onFormReadyStatusChange={() => undefined}
    />
  );
}

const renderForm = (ui: ReactElement, user = signedInUser()) => renderDatasourcePage(ui, { user });
const hasField = (name: string) => fieldInput(name) !== null;

/** The names of the fields that the validation rejected. */
async function rejectedFields(): Promise<string[]> {
  try {
    await act(async () => {
      await form.form.validateFields();
    });
    return [];
  } catch (error: any) {
    return error.errorFields.map((field: { name: string[] }) => field.name[0]);
  }
}

/** The wrapper of the form item with the label `label` (the selects of the design package carry no element id). */
const itemOf = (label: string) => screen.getByText(label).closest(".taco-form-item-wrapper") as HTMLElement;
const hasItem = (label: string) => screen.queryByText(label) !== null;

/** Opens the select of the item labelled `label` and picks the option with the text `option`. */
function choose(label: string, option: string) {
  fireEvent.mouseDown(itemOf(label).querySelector(".ant-select-selector")!);
  const entry = Array.from(document.querySelectorAll(".ant-select-item-option")).find((item) => item.textContent === option);
  fireEvent.click(entry!);
}

const CONNECTION_TYPE = trans("query.connectionType");
const AUTH_TYPE = trans("query.authenticationType");
const AUTH_SOURCE = "User Authentication Source";
const CERT_TYPE = trans("query.sslCertVerificationType");

describe.each([
  ["MongoDB", MongoDatasourceForm, "mongodb", "27017", "My MongoDB1"],
  ["Redis", RedisDatasourceForm, "redis", "6379", "My Redis1"],
] as const)("%s form", (_name, Form, type, port, placeholder) => {
  authTest("a new data source asks for the connection fields of a regular connection", () => {
    renderForm(<Harness Form={Form} />);
    expect(fieldInput("name").placeholder).toBe(placeholder);
    expect(fieldInput("port").value).toBe(port);
    expect(hasField("host")).toBe(true);
    expect(hasField("username")).toBe(true);
    expect(hasField("password")).toBe(true);
    expect(hasField("uri")).toBe(false);
    expect(form.form.getFieldValue("usingUri")).toBe("regular");
  });

  authTest("the connection type URI swaps the host fields for an address, and the request says it uses one", async () => {
    renderForm(<Harness Form={Form} />);
    choose(CONNECTION_TYPE, "URI");
    await waitFor(() => expect(hasField("uri")).toBe(true));
    expect(hasField("host")).toBe(false);
    act(() => form.form.setFieldsValue({ name: "Cache", uri: `${type}://u:p@db.example.com:1/x` }));
    const config = form.genRequest({ datasourceType: type }).datasourceConfig as unknown as Record<string, unknown>;
    expect(config.usingUri).toBe(true);
    expect(config.uri).toBe(`${type}://u:p@db.example.com:1/x`);
  });

  authTest("a regular connection is sent as not using an address", () => {
    renderForm(<Harness Form={Form} />);
    expect((form.genRequest({ datasourceType: type }).datasourceConfig as unknown as Record<string, unknown>).usingUri).toBe(false);
  });

  authTest("an address is required for a new data source, but not when the stored one already has one", async () => {
    const { unmount } = renderForm(<Harness Form={Form} />);
    choose(CONNECTION_TYPE, "URI");
    await waitFor(() => expect(hasField("uri")).toBe(true));
    act(() => form.form.setFieldsValue({ name: "Cache" }));
    expect(await rejectedFields()).toContain("uri");
    unmount();

    const stored = makeDatasource({ id: "ds-1", name: "Cache", type, datasourceConfig: { usingUri: true } });
    renderForm(<Harness Form={Form} datasource={stored} />);
    await waitFor(() => expect(hasField("uri")).toBe(true));
    expect(fieldInput("uri").placeholder).toBe(trans("query.encryptedServer"));
    act(() => form.form.setFieldsValue({ name: "Cache" }));
    expect(await rejectedFields()).not.toContain("uri");
  });

  authTest("a stored regular data source shows its host, port and user", () => {
    const stored = makeDatasource({
      id: "ds-1",
      name: "Cache",
      type,
      datasourceConfig: { host: "cache.example.com", port: 1234, username: "svc", usingUri: false },
    });
    renderForm(<Harness Form={Form} datasource={stored} />);
    expect(fieldInput("host").value).toBe("cache.example.com");
    expect(fieldInput("port").value).toBe("1234");
    expect(fieldInput("username").value).toBe("svc");
    expect(fieldInput("password").placeholder).toBe(trans("query.encryptedServer"));
  });
});

describe("MongoDB address rules", () => {
  const cases: Array<[string, string, boolean]> = [
    ["a plain address", "mongodb://db.example.com:27017/app", true],
    ["an address with credentials and options", "mongodb://u:p@db.example.com/app?retryWrites=true", true],
    ["an srv address", "mongodb+srv://db.example.com/app", true],
    ["an address of another scheme", "postgres://db.example.com/app", false],
    ["text that is no address", "db.example.com", false],
  ];
  for (const [name, uri, accepted] of cases) {
    authTest(`${name} is ${accepted ? "accepted" : "refused"}`, async () => {
      renderForm(<Harness Form={MongoDatasourceForm} />);
      choose(CONNECTION_TYPE, "URI");
      await waitFor(() => expect(hasField("uri")).toBe(true));
      act(() => form.form.setFieldsValue({ name: "M", uri }));
      expect((await rejectedFields()).includes("uri")).toBe(!accepted);
    });
  }
});

describe("the host rule of the connection forms", () => {
  const typeHost = async (value: string) => {
    const user = setupUser();
    await user.type(fieldInput("host"), value);
  };

  authTest("a host on the user's own machine gets the self-hosting hint, without blocking the form", async () => {
    renderDatasourcePage(<Harness Form={MongoDatasourceForm} />, { user: signedInUser(), systemConfig: makeSystemConfig({ cloudHosting: false }) });
    await typeHost("localhost");
    expect(await screen.findByText(new RegExp(trans("query.notCloudHosting")))).toBeInTheDocument();
    act(() => form.form.setFieldsValue({ name: "M", database: "d" }));
    expect(await rejectedFields()).not.toContain("host");
  });

  authTest("on the cloud the hint says the machine cannot be reached", async () => {
    renderDatasourcePage(<Harness Form={MongoDatasourceForm} />, { user: signedInUser(), systemConfig: makeSystemConfig({ cloudHosting: true }) });
    await typeHost("127.0.0.1");
    expect(await screen.findByText(trans("query.cloudHosting"))).toBeInTheDocument();
  });

  authTest("a public host gets no hint", async () => {
    renderDatasourcePage(<Harness Form={MongoDatasourceForm} />, { user: signedInUser(), systemConfig: makeSystemConfig({ cloudHosting: true }) });
    await typeHost("db.example.com");
    await waitFor(() => expect(fieldInput("host").value).toBe("db.example.com"));
    expect(screen.queryByText(trans("query.cloudHosting"))).not.toBeInTheDocument();
    expect(screen.queryByText(new RegExp(trans("query.notCloudHosting")))).not.toBeInTheDocument();
  });
});

describe("Oracle form", () => {
  authTest("a new data source asks for the service name and uses port 1521", () => {
    renderForm(<Harness Form={OracleDatasourceForm} />);
    expect(fieldInput("port").value).toBe("1521");
    expect(hasField("serviceName")).toBe(true);
    expect(fieldInput("name").placeholder).toBe("My Oracle1");
    expect(hasItem(trans("query.useSID"))).toBe(true);
  });

  authTest("a connection by SID sends the typed service name as the SID", () => {
    renderForm(<Harness Form={OracleDatasourceForm} />);
    act(() => form.form.setFieldsValue({ name: "O", host: "h", serviceName: "ORCL", usingSid: true }));
    const config = form.genRequest({ datasourceType: "oracle" }).datasourceConfig as unknown as Record<string, unknown>;
    expect(config.sid).toBe("ORCL");
    expect(config).not.toHaveProperty("serviceName");
  });

  authTest("a connection by service name sends it as it is", () => {
    renderForm(<Harness Form={OracleDatasourceForm} />);
    act(() => form.form.setFieldsValue({ name: "O", host: "h", serviceName: "ORCL", usingSid: false }));
    const config = form.genRequest({ datasourceType: "oracle" }).datasourceConfig as unknown as Record<string, unknown>;
    expect(config.serviceName).toBe("ORCL");
    expect(config).not.toHaveProperty("sid");
  });

  authTest("a stored data source shows its service name", () => {
    const stored = makeDatasource({ id: "ds-1", name: "O", type: "oracle", datasourceConfig: { host: "h", port: 1521, serviceName: "XE", usingSid: false } });
    renderForm(<Harness Form={OracleDatasourceForm} datasource={stored} />);
    expect(fieldInput("serviceName").value).toBe("XE");
  });
});

describe("Google Sheets form", () => {
  authTest("a new data source shows a sample service account and requires one", async () => {
    renderForm(<Harness Form={GoogleSheetsDatasourceForm} />);
    expect(fieldInput("serviceAccount").placeholder).toContain("service_account");
    act(() => form.form.setFieldsValue({ name: "Sheets" }));
    expect(await rejectedFields()).toContain("serviceAccount");
  });

  authTest("a stored data source hides its secret and does not require one again", async () => {
    const stored = makeDatasource({ id: "ds-1", name: "Sheets", type: "googleSheets", datasourceConfig: {} });
    renderForm(<Harness Form={GoogleSheetsDatasourceForm} datasource={stored} />);
    expect(fieldInput("serviceAccount").placeholder).toBe(trans("query.encryptedServer"));
    act(() => form.form.setFieldsValue({ name: "Sheets" }));
    expect(await rejectedFields()).not.toContain("serviceAccount");
  });
});

describe("authentication by the login of the user (REST API, GraphQL, plugin)", () => {
  const connections = [
    { source: "EMAIL", authId: "auth-email", name: "alice", avatar: "", rawUserInfo: {} },
    { source: "GITHUB", authId: "auth-gh", name: "alice", avatar: "", rawUserInfo: {} },
    { source: "GOOGLE", authId: "auth-g", name: "alice", avatar: "", rawUserInfo: {} },
  ] as any;
  const pluginType = {
    id: "duck",
    name: "DuckDB",
    version: "1",
    hasStructureInfo: false,
    definition: {
      id: "duck",
      dataSourceConfig: { type: "dataSource", params: [] },
      queryConfig: { type: "query", label: "q", actions: [] },
    },
  } as any;

  const forms: Array<[string, FormComponent, string, boolean]> = [
    ["REST API", HttpDatasourceForm, "restApi", false],
    ["GraphQL", GraphqlDatasourceForm, "graphql", false],
    ["plugin", PluginDataSourceForm, "duck", true],
  ];

  describe.each(forms)("%s form", (_name, Form, type, isPlugin) => {
    const draw = (datasource?: Datasource) =>
      renderForm(<Harness Form={Form} datasource={datasource} typeInfo={isPlugin && !datasource ? pluginType : undefined} />, signedInUser({ connections }));

    authTest("the source selector appears for that authentication type and offers the user's sign-in sources except e-mail", async () => {
      draw();
      expect(hasItem(AUTH_SOURCE)).toBe(false);
      choose(AUTH_TYPE, trans("query.authTypeOAuth2InheritFromLogin"));
      await waitFor(() => expect(hasItem(AUTH_SOURCE)).toBe(true));
      fireEvent.mouseDown(itemOf(AUTH_SOURCE).querySelector(".ant-select-selector")!);
      // the dropdown that was opened last (the one of the authentication type is closed, not removed)
      const dropdowns = Array.from(document.querySelectorAll(".ant-select-dropdown")).filter((d) => !d.classList.contains("ant-select-dropdown-hidden"));
      const options = Array.from(dropdowns[dropdowns.length - 1].querySelectorAll(".ant-select-item-option")).map((item) => item.textContent);
      expect(options).toEqual(["GITHUB", "GOOGLE"]);
    });

    authTest("the chosen source is sent with the request", async () => {
      draw();
      choose(AUTH_TYPE, trans("query.authTypeOAuth2InheritFromLogin"));
      await waitFor(() => expect(hasItem(AUTH_SOURCE)).toBe(true));
      choose(AUTH_SOURCE, "GOOGLE");
      act(() => form.form.setFieldsValue({ name: "X", url: "https://api.example.com" }));
      expect(form.form.getFieldValue("authId")).toBe("auth-g");
      const config = form.genRequest({ datasourceType: type as any }).datasourceConfig as unknown as HttpConfig & { authId?: string };
      if (isPlugin) {
        expect(config.authId).toBe("auth-g");
      } else {
        expect(config.authConfig).toMatchObject({ type: "OAUTH2_INHERIT_FROM_LOGIN", authId: "auth-g" });
      }
    });

    authTest("a stored data source that uses this authentication shows the selector at once", async () => {
      const stored = makeDatasource({
        id: "ds-1",
        name: "X",
        type,
        datasourceConfig: { url: "https://api.example.com", authConfig: { type: "OAUTH2_INHERIT_FROM_LOGIN", authId: "auth-gh" }, authConfigType: "OAUTH2_INHERIT_FROM_LOGIN", authId: "auth-gh" },
        pluginDefinition: isPlugin ? pluginType.definition : undefined,
      });
      draw(stored);
      await waitFor(() => expect(hasItem(AUTH_SOURCE)).toBe(true));
    });
  });
});

describe("certificate and cookie settings (REST API form)", () => {
  authTest("choosing the self-signed certificate check asks for the certificate", async () => {
    renderForm(<Harness Form={HttpDatasourceForm} />);
    expect(hasField("selfSignedCert")).toBe(false);
    choose(CERT_TYPE, trans("query.sslCertVerificationTypeSelf"));
    await waitFor(() => expect(hasField("selfSignedCert")).toBe(true));
    expect(fieldInput("selfSignedCert").placeholder).toContain("BEGIN CERTIFICATE");
    act(() => form.form.setFieldsValue({ name: "X", url: "https://api.example.com" }));
    expect(await rejectedFields()).toContain("selfSignedCert");
  });

  authTest("a stored self-signed setting keeps its certificate hidden and does not ask for it again", async () => {
    const stored = makeDatasource({
      id: "ds-1",
      name: "X",
      type: "restApi",
      datasourceConfig: { url: "https://api.example.com", sslConfig: { sslCertVerificationType: SSLCertVerificationEnum.VERIFY_SELF_SIGNED_CERT } },
    });
    renderForm(<Harness Form={HttpDatasourceForm} datasource={stored} />);
    await waitFor(() => expect(hasField("selfSignedCert")).toBe(true));
    expect(fieldInput("selfSignedCert").placeholder).toBe(trans("query.encryptedServer"));
    expect(await rejectedFields()).not.toContain("selfSignedCert");
  });

  authTest("the forwarded cookies and the forward-all switch are sent back as typed", () => {
    const stored = makeDatasource({
      id: "ds-1",
      name: "X",
      type: "restApi",
      datasourceConfig: { url: "https://api.example.com", forwardCookies: ["sid"], forwardAllCookies: true },
    });
    renderForm(<Harness Form={HttpDatasourceForm} datasource={stored} />);
    const config = form.genRequest({ datasourceId: "ds-1", datasourceType: "restApi" }).datasourceConfig as HttpConfig;
    expect(config.forwardCookies).toEqual(["sid"]);
    expect(config.forwardAllCookies).toBe(true);
  });
});
