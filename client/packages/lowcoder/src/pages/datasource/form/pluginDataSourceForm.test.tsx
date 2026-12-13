import "@testing-library/jest-dom";
import { act, render, screen } from "@testing-library/react";
import React from "react";
import { OUTBOUND_HEADERS_UNSUPPORTED } from "constants/datasourceConstants";
import { trans } from "i18n";
import { PluginDataSourceForm } from "./pluginDataSourceForm";
import { useDatasourceForm } from "./useDatasourceForm";

/** The plugin data source form with and without a "Headers" field, and what saving it sends for the headers. */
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

const STORED = [{ key: "X-Stored", value: "kept" }];

function definition(unsupported: boolean) {
  return {
    id: "duckdb",
    dataSourceConfig: { type: "dataSource", params: [] },
    ...(unsupported ? { outboundHeaders: OUTBOUND_HEADERS_UNSUPPORTED } : {}),
  };
}

let form: ReturnType<typeof useDatasourceForm>;

function Harness({ unsupported, edited }: { unsupported: boolean; edited: boolean }) {
  form = useDatasourceForm();
  const pluginDefinition = definition(unsupported);
  const datasource = edited ? { name: "d", pluginDefinition, datasourceConfig: { headers: STORED } } : undefined;
  return (
    <PluginDataSourceForm
      form={form.form}
      datasource={datasource as any}
      dataSourceTypeInfo={edited ? undefined : ({ id: "duckdb", definition: pluginDefinition } as any)}
      onFormReadyStatusChange={() => undefined}
    />
  );
}

const savedConfig = () => form.genRequest({ datasourceType: "duckdb" as any }).datasourceConfig as { headers?: unknown };

describe("PluginDataSourceForm and the Headers field", () => {
  test("a plugin that can send headers offers the field", () => {
    render(<Harness unsupported={false} edited={false} />);
    expect(screen.getByText("Headers")).toBeInTheDocument();
  });

  test("a plugin that can send none offers no field, and a new data source sends no headers", () => {
    render(<Harness unsupported edited={false} />);
    expect(screen.queryByText("Headers")).not.toBeInTheDocument();
    expect(savedConfig().headers).toBeUndefined();
  });

  test("editing such a data source sends its stored headers back unchanged", () => {
    render(<Harness unsupported edited />);
    expect(screen.queryByText("Headers")).not.toBeInTheDocument();
    expect(savedConfig().headers).toEqual(STORED);
  });
});

/** Which authentication controls the form shows, and whether a blank password is accepted, for a saved data source and a plugin default. */
describe("PluginDataSourceForm and the saved authentication", () => {
  const BASIC_AUTH = "BASIC_AUTH";
  const DIGEST_AUTH = "DIGEST_AUTH";
  const NO_AUTH = "NO_AUTH";
  const PASSWORD_FIELD = "password";
  const USERNAME_FIELD = "username";
  const USER = "svc";

  type SavedAuth = { type?: string } | undefined;
  const OAUTH2_INHERIT = "OAUTH2_INHERIT_FROM_LOGIN";
  const OAUTH_ID = "oauth-source-id";

  function AuthHarness({ saved, pluginDefault, topLevel }: { saved: SavedAuth | "new"; pluginDefault?: string; topLevel?: Record<string, string> }) {
    form = useDatasourceForm();
    const pluginDefinition = {
      id: "duckdb",
      dataSourceConfig: { type: "dataSource", params: [], ...(pluginDefault ? { authConfig: { type: pluginDefault } } : {}) },
    };
    const isNew = saved === "new";
    const datasource = isNew ? undefined : { name: "d", pluginDefinition, datasourceConfig: topLevel ?? (saved ? { authConfig: saved } : {}) };
    return (
      <PluginDataSourceForm
        form={form.form}
        datasource={datasource as any}
        dataSourceTypeInfo={isNew ? ({ id: "duckdb", definition: pluginDefinition } as any) : undefined}
        onFormReadyStatusChange={() => undefined}
      />
    );
  }

  const hasPasswordInput = (container: HTMLElement) => !!container.querySelector(`input#${PASSWORD_FIELD}`);

  /** The names of the fields the validation rejected; the always-required name and user name are filled in. */
  const rejectedFields = async (): Promise<string[]> => {
    act(() => form.form.setFieldsValue({ name: "d", [USERNAME_FIELD]: USER }));
    try {
      await act(async () => {
        await form.form.validateFields();
      });
      return [];
    } catch (error: any) {
      return error.errorFields.map((field: { name: string[] }) => field.name[0]);
    }
  };

  test.each([
    ["saved BASIC_AUTH over a NO_AUTH plugin default", { type: BASIC_AUTH }, NO_AUTH, true],
    ["saved DIGEST_AUTH over a NO_AUTH plugin default", { type: DIGEST_AUTH }, NO_AUTH, true],
    ["saved NO_AUTH over a BASIC_AUTH plugin default", { type: NO_AUTH }, BASIC_AUTH, false],
    ["a saved source without an authConfig falls back to the BASIC_AUTH plugin default", undefined, BASIC_AUTH, true],
  ])("the controls of %s", (_name, saved, pluginDefault, showsPassword) => {
    const { container } = render(<AuthHarness saved={saved} pluginDefault={pluginDefault} />);
    console.log("[pluginDataSourceForm] auth controls", _name, "password input", hasPasswordInput(container));
    expect(hasPasswordInput(container)).toBe(showsPassword);
  });

  test("a new data source takes the authentication type of the plugin definition", () => {
    const { container } = render(<AuthHarness saved="new" pluginDefault={BASIC_AUTH} />);
    expect(hasPasswordInput(container)).toBe(true);
  });

  test.each([
    ["saved BASIC_AUTH", { type: BASIC_AUTH }, BASIC_AUTH, false],
    ["saved DIGEST_AUTH", { type: DIGEST_AUTH }, BASIC_AUTH, false],
    ["a new data source", "new" as const, BASIC_AUTH, true],
    ["a saved source without an authConfig", undefined, BASIC_AUTH, true],
  ])("blank password validation of %s", async (_name, saved, pluginDefault, rejects) => {
    render(<AuthHarness saved={saved} pluginDefault={pluginDefault} />);
    const rejected = await rejectedFields();
    console.log("[pluginDataSourceForm] rejected fields", _name, rejected);
    expect(rejected.includes(PASSWORD_FIELD)).toBe(rejects);
  });

  test("a saved top-level authConfigType BASIC_AUTH shows the inputs, the Basic choice, and does not require the password", async () => {
    const { container } = render(<AuthHarness saved={undefined} pluginDefault={NO_AUTH} topLevel={{ authConfigType: BASIC_AUTH }} />);
    const selected = container.querySelector(".ant-select-selection-item")?.textContent;
    console.log("[pluginDataSourceForm] top-level basic", { selected, password: hasPasswordInput(container), user: !!container.querySelector(`input#${USERNAME_FIELD}`) });
    expect(hasPasswordInput(container)).toBe(true);
    expect(container.querySelector(`input#${USERNAME_FIELD}`)).not.toBeNull();
    expect(selected).toBe(trans("query.authTypeBasic"));
    expect(form.form.getFieldValue("authConfigType")).toBe(BASIC_AUTH);
    const rejected = await rejectedFields();
    console.log("[pluginDataSourceForm] top-level basic rejected", rejected);
    expect(rejected.includes(PASSWORD_FIELD)).toBe(false);
  });

  test("a saved top-level authId with OAUTH2_INHERIT_FROM_LOGIN shows the inherit choice without password inputs", () => {
    const { container } = render(<AuthHarness saved={undefined} pluginDefault={NO_AUTH} topLevel={{ authConfigType: OAUTH2_INHERIT, authId: OAUTH_ID }} />);
    console.log("[pluginDataSourceForm] top-level oauth", { type: form.form.getFieldValue("authConfigType"), authId: form.form.getFieldValue("authId") });
    expect(hasPasswordInput(container)).toBe(false);
    expect(form.form.getFieldValue("authConfigType")).toBe(OAUTH2_INHERIT);
    expect(form.form.getFieldValue("authId")).toBe(OAUTH_ID);
  });

  test("the password placeholder marks a stored password only for a saved basic or digest source", () => {
    const { container, unmount } = render(<AuthHarness saved={{ type: BASIC_AUTH }} />);
    const stored = container.querySelector<HTMLInputElement>(`input#${PASSWORD_FIELD}`)!.placeholder;
    unmount();
    const fresh = render(<AuthHarness saved="new" pluginDefault={BASIC_AUTH} />);
    const empty = fresh.container.querySelector<HTMLInputElement>(`input#${PASSWORD_FIELD}`)!.placeholder;
    console.log("[pluginDataSourceForm] placeholders", JSON.stringify({ stored, empty }));
    expect(stored).not.toBe(empty);
  });

  test("the user name and password labels are the translated ones", () => {
    render(<AuthHarness saved={{ type: BASIC_AUTH }} />);
    expect(screen.getByText(trans("query.userName"))).toBeInTheDocument();
    expect(screen.getByText(trans("query.password"))).toBeInTheDocument();
  });
});
