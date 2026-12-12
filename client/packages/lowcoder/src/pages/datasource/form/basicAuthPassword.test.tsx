import "@testing-library/jest-dom";
import { fireEvent, render, screen } from "@testing-library/react";
import React from "react";
import { Datasource } from "constants/datasourceConstants";
import { DatasourceType } from "constants/queryConstants";
import { DatasourceFormProps } from "./datasourceFormRegistry";
import { EsDatasourceForm } from "./esDatasourceForm";
import { GraphqlDatasourceForm } from "./graphqlDatasourceForm";
import { HttpDatasourceForm } from "./httpDatasourceForm";
import { PluginDataSourceForm } from "./pluginDataSourceForm";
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
