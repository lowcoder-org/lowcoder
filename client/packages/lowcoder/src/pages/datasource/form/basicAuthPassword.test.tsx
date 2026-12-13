import "@testing-library/jest-dom";
import { act, fireEvent, render, screen } from "@testing-library/react";
import React from "react";
import { Datasource } from "constants/datasourceConstants";
import { DatasourceType } from "constants/queryConstants";
import { DatasourceFormProps } from "./datasourceFormRegistry";
import { EsDatasourceForm } from "./esDatasourceForm";
import { GraphqlDatasourceForm } from "./graphqlDatasourceForm";
import { HttpDatasourceForm } from "./httpDatasourceForm";
import { PluginDataSourceForm } from "./pluginDataSourceForm";
import { trans } from "i18n";
import { useDatasourceForm } from "./useDatasourceForm";

/** The basic-auth password input of the REST, GraphQL and plugin forms is masked; the Elasticsearch form does not invite credentials in the URL. */
jest.mock("react-redux", () => ({
  useSelector: () => ({ currentOrgId: "org", connections: [] }),
  useDispatch: () => () => undefined,
}));

// antd's grid asks the window for media queries, which jsdom lacks
beforeAll(() => {
  // plain functions: the jest configuration resets mock implementations before each test
  const nothing = () => undefined;
  window.matchMedia = (() => ({ matches: false, addListener: nothing, removeListener: nothing, addEventListener: nothing, removeEventListener: nothing })) as unknown as typeof window.matchMedia;
});

const TYPED_PASSWORD = "A-MARK";
const BASIC_AUTH = "BASIC_AUTH";
const PASSWORD_LABEL = "Password";
const CONNECTION_STRING_HELP = "Put the username and password in the fields below, not in the URL.";
const NEW_DATASOURCE_ID = "duckdb";

let form: ReturnType<typeof useDatasourceForm>;

/** A data source that is being created has none: the form's prop type does not allow for it. */
const NO_DATASOURCE_YET = undefined as unknown as Datasource;
const NOTHING_CHANGES = () => undefined;

function useFormProps(datasource: Partial<Datasource>): DatasourceFormProps {
  form = useDatasourceForm();
  return { form: form.form, datasource: datasource as Datasource, onFormReadyStatusChange: NOTHING_CHANGES } as DatasourceFormProps;
}

function RestHarness() {
  return <HttpDatasourceForm {...useFormProps({ name: "d", datasourceConfig: { url: "https://example.com", authConfig: { type: BASIC_AUTH, username: "u" } } as never })} />;
}

function GraphqlHarness() {
  return <GraphqlDatasourceForm {...useFormProps({ name: "d", datasourceConfig: { url: "https://example.com", authConfig: { type: BASIC_AUTH, username: "u" } } as never })} />;
}

function PluginHarness() {
  form = useDatasourceForm();
  const pluginDefinition = {
    id: NEW_DATASOURCE_ID,
    dataSourceConfig: { type: "dataSource", params: [], authConfig: { type: BASIC_AUTH } },
  };
  return (
    <PluginDataSourceForm
      form={form.form}
      datasource={NO_DATASOURCE_YET}
      dataSourceTypeInfo={{ id: NEW_DATASOURCE_ID, definition: pluginDefinition } as never}
      onFormReadyStatusChange={NOTHING_CHANGES}
    />
  );
}

function EsHarness() {
  return <EsDatasourceForm {...useFormProps({ name: "d", datasourceConfig: { connectionString: "https://es.example.com:9200" } as never })} />;
}

const passwordInput = (container: HTMLElement) => {
  const input = container.querySelector<HTMLInputElement>("input#password");
  if (!input) {
    throw new Error("no input with id=password rendered");
  }
  return input;
};

const sentConfig = (type: DatasourceType) => form.genRequest({ datasourceType: type }).datasourceConfig as Record<string, any>;

describe("basic-auth password inputs", () => {
  test("REST: masked, and still sends what was typed", () => {
    const { container } = render(<RestHarness />);
    const input = passwordInput(container);
    console.log("[basicAuthPassword] REST input type", input.type, "label shown", !!screen.queryByText(PASSWORD_LABEL));
    expect(input).toHaveAttribute("type", "password");
    fireEvent.change(input, { target: { value: TYPED_PASSWORD } });
    expect(sentConfig("restApi").authConfig.password).toBe(TYPED_PASSWORD);
  });

  test("GraphQL: masked; the typed username and password are sent in authConfig, as the connector reads them", () => {
    const { container } = render(<GraphqlHarness />);
    const input = passwordInput(container);
    console.log("[basicAuthPassword] GraphQL input type", input.type);
    expect(input).toHaveAttribute("type", "password");
    fireEvent.change(input, { target: { value: TYPED_PASSWORD } });
    const config = sentConfig("graphql");
    console.log("[basicAuthPassword] GraphQL sent", JSON.stringify({ authConfig: config.authConfig, password: config.password }));
    expect(config.authConfig).toEqual({ type: BASIC_AUTH, authId: undefined, username: "u", password: TYPED_PASSWORD });
  });

  test("GraphQL: a password that was not typed is left out, so that an update keeps the stored one", () => {
    render(<GraphqlHarness />);
    const config = sentConfig("graphql");
    expect(config.authConfig).toEqual({ type: BASIC_AUTH, authId: undefined, username: "u", password: undefined });
    expect(JSON.parse(JSON.stringify(config.authConfig))).toEqual({ type: BASIC_AUTH, username: "u" });
  });

  test("plugin: masked, and still sends what was typed", () => {
    const { container } = render(<PluginHarness />);
    const input = passwordInput(container);
    console.log("[basicAuthPassword] plugin input type", input.type);
    expect(input).toHaveAttribute("type", "password");
    fireEvent.change(input, { target: { value: TYPED_PASSWORD } });
    expect(sentConfig(NEW_DATASOURCE_ID as DatasourceType).password).toBe(TYPED_PASSWORD);
  });
});

describe("Elasticsearch connection string", () => {
  test("the placeholder carries no credentials", () => {
    const { container } = render(<EsHarness />);
    const input = container.querySelector<HTMLInputElement>("input#connectionString")!;
    console.log("[basicAuthPassword] ES placeholder", input.placeholder);
    expect(input.placeholder).not.toContain("@");
    expect(input.placeholder).toMatch(/^https?:\/\//);
  });

  test("the credentials hint is visible below the connection string field without hovering", () => {
    const { container } = render(<EsHarness />);
    const hint = screen.getByText(CONNECTION_STRING_HELP);
    console.log("[basicAuthPassword] ES hint text", hint.textContent);
    expect(hint).toBeVisible();
    const field = container.querySelector("input#connectionString")!;
    // the hint follows the input in the document: it is rendered below the field, not in the label
    expect(field.compareDocumentPosition(hint) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

describe("REST and GraphQL forms: stored password, labels and hidden fields", () => {
  const NO_AUTH = "NO_AUTH";
  const DIGEST_AUTH = "DIGEST_AUTH";
  const SAVED_BODY = '{"query":"x"}';
  const SAVED_FORM_DATA = [{ key: "k", value: "v" }];
  const PASSWORD_FIELD = "password";

  type Kind = "restApi" | "graphql";
  const FORMS = { restApi: HttpDatasourceForm, graphql: GraphqlDatasourceForm };

  function SavedHarness({ kind, config }: { kind: Kind; config: Record<string, unknown> }) {
    const Form = FORMS[kind];
    return <Form {...useFormProps({ name: "d", datasourceConfig: { url: "https://example.com", ...config } as never })} />;
  }

  /** The names of the fields the validation rejected; the always-required name, URL and user name are filled in. */
  const rejectedFields = async (): Promise<string[]> => {
    act(() => form.form.setFieldsValue({ name: "d", url: "https://example.com", username: "u" }));
    try {
      await act(async () => {
        await form.form.validateFields();
      });
      return [];
    } catch (error: any) {
      return error.errorFields.map((field: { name: string[] }) => field.name[0]);
    }
  };

  /** Chooses an authentication type in the select, as a user does: the form shows the matching inputs. */
  const chooseAuthType = (container: HTMLElement, label: string) => {
    fireEvent.mouseDown(container.querySelector(".ant-select-selector")!);
    const option = Array.from(document.querySelectorAll(".ant-select-item-option")).find((item) => item.textContent === label);
    fireEvent.click(option!);
  };

  describe.each(["restApi", "graphql"] as Kind[])("%s", (kind) => {
    test.each([
      ["BASIC_AUTH", BASIC_AUTH, false],
      ["DIGEST_AUTH", DIGEST_AUTH, false],
      ["an existing NO_AUTH data source switched to basic auth", NO_AUTH, true],
    ])("a blank password with the saved type %s is rejected: %s", async (_name, savedType, rejects) => {
      const { container } = render(<SavedHarness kind={kind} config={{ authConfig: { type: savedType, username: "u" } }} />);
      if (savedType === NO_AUTH) {
        chooseAuthType(container, trans("query.authTypeBasic"));
        expect(container.querySelector(`input#${PASSWORD_FIELD}`)).not.toBeNull();
      }
      const rejected = await rejectedFields();
      console.log("[basicAuthPassword]", kind, _name, "rejected", rejected);
      expect(rejected.includes(PASSWORD_FIELD)).toBe(rejects);
    });

    test("the password placeholder says encrypted only for a stored basic password", () => {
      const stored = render(<SavedHarness kind={kind} config={{ authConfig: { type: BASIC_AUTH, username: "u" } }} />);
      const storedPlaceholder = passwordInput(stored.container).placeholder;
      stored.unmount();
      const fresh = render(<SavedHarness kind={kind} config={{ authConfig: { type: NO_AUTH } }} />);
      chooseAuthType(fresh.container, trans("query.authTypeBasic"));
      const freshPlaceholder = passwordInput(fresh.container).placeholder;
      console.log("[basicAuthPassword]", kind, "placeholders", JSON.stringify({ storedPlaceholder, freshPlaceholder }));
      expect(storedPlaceholder).not.toBe(freshPlaceholder);
    });

    test("the user name and password labels are translated", () => {
      render(<SavedHarness kind={kind} config={{ authConfig: { type: BASIC_AUTH, username: "u" } }} />);
      expect(screen.getByText(trans("query.userName"))).toBeInTheDocument();
      expect(screen.getByText(trans("query.password"))).toBeInTheDocument();
    });

    test("the saved body is registered and comes back from the form", () => {
      render(<SavedHarness kind={kind} config={{ body: SAVED_BODY, authConfig: { type: BASIC_AUTH, username: "u" } }} />);
      console.log("[basicAuthPassword]", kind, "fields", JSON.stringify(form.form.getFieldsValue()));
      expect(form.form.getFieldsValue().body).toBe(SAVED_BODY);
      expect(sentConfig(kind).body).toBe(SAVED_BODY);
    });
  });

  test("GraphQL: the saved bodyFormData is registered and sent back", () => {
    render(<SavedHarness kind="graphql" config={{ bodyFormData: SAVED_FORM_DATA, authConfig: { type: BASIC_AUTH, username: "u" } }} />);
    expect(form.form.getFieldsValue().bodyFormData).toEqual(SAVED_FORM_DATA);
    expect(sentConfig("graphql").bodyFormData).toEqual(SAVED_FORM_DATA);
  });

  describe("create forms", () => {
    function CreateHarness({ kind }: { kind: Kind }) {
      const Form = FORMS[kind];
      return <Form {...useFormProps(NO_DATASOURCE_YET)} />;
    }

    test.each(["restApi", "graphql"] as Kind[])("%s: the hidden body is not registered", (kind) => {
      render(<CreateHarness kind={kind} />);
      const fields = form.form.getFieldsValue();
      console.log("[basicAuthPassword]", kind, "create fields", Object.keys(fields));
      expect(Object.keys(fields)).not.toContain("body");
      expect(sentConfig(kind).body).toBeUndefined();
    });

    test("GraphQL: the hidden bodyFormData is not registered", () => {
      render(<CreateHarness kind="graphql" />);
      expect(Object.keys(form.form.getFieldsValue())).not.toContain("bodyFormData");
      expect(sentConfig("graphql").bodyFormData).toBeUndefined();
    });
  });

  test("a data source without a saved body sends none", () => {
    render(<SavedHarness kind="restApi" config={{ authConfig: { type: BASIC_AUTH, username: "u" } }} />);
    expect(sentConfig("restApi").body).toBeUndefined();
  });
});
