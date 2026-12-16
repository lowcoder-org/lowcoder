import { act, screen, waitFor } from "@testing-library/react";
import { Datasource } from "constants/datasourceConstants";
import { trans } from "i18n";
import { failure, rejection, stubApi, axiosError } from "test/httpBoundary.test.helpers";
import { setupUser } from "test/user.test.helpers";
import {
  authTest,
  fieldInput,
  makeDatasource,
  renderDatasourcePage,
  silenceConsole,
  signedInUser,
} from "test/authDatasource/authDatasource.test.helpers";
import { PluginDataSourceForm } from "./pluginDataSourceForm";
import { useDatasourceForm } from "./useDatasourceForm";

const DYNAMIC_URL = "datasources/getPluginDynamicConfig";
const PLUGIN_ID = "duck";

let form: ReturnType<typeof useDatasourceForm>;

function definition(params: unknown[], extra?: unknown) {
  return {
    id: PLUGIN_ID,
    icon: "duck.svg",
    dataSourceConfig: { type: "dataSource", params, ...(extra ? { extra } : {}) },
    queryConfig: { type: "query", label: "q", actions: [] },
  } as any;
}

function Harness(props: { def: any; datasource?: Datasource; onReady?: (ready: boolean) => void }) {
  form = useDatasourceForm();
  return (
    <PluginDataSourceForm
      form={form.form}
      datasource={props.datasource as Datasource}
      dataSourceTypeInfo={props.datasource ? undefined : ({ id: PLUGIN_ID, name: "DuckDB", definition: props.def } as any)}
      onFormReadyStatusChange={props.onReady ?? (() => undefined)}
    />
  );
}

const draw = (def: unknown, datasource?: Datasource, onReady?: (ready: boolean) => void) =>
  renderDatasourcePage(<Harness def={def} datasource={datasource} onReady={onReady} />, { user: signedInUser() });

const stored = (config: Record<string, unknown>, def: unknown) =>
  makeDatasource({ id: "ds-1", name: "My duck", type: PLUGIN_ID, datasourceConfig: config, pluginDefinition: def });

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

const PARAMS = [
  { type: "textInput", key: "host", label: "Host", rules: [{ required: true, message: "host needed" }] },
  { type: "numberInput", key: "port", label: "Port", defaultValue: 5432 },
  { type: "checkbox", key: "ssl", label: "Use SSL" },
  { type: "password", key: "token", label: "Token", rules: [{ required: true, message: "token needed" }] },
  { type: "select", key: "mode", label: "Mode", options: [{ label: "Fast", value: "fast" }, { label: "Safe", value: "safe" }], defaultValue: "safe" },
  { type: "keyValueInput", key: "opts", label: "Options" },
  { type: "textInput", key: "locked", label: "Locked", updatable: false },
  { type: "weird", key: "mystery", label: "Mystery" },
];

describe("PluginDataSourceForm: the fields of a plugin", () => {
  authTest("every kind of field is drawn with its label, defaults come from the definition and unknown kinds are skipped", () => {
    draw(definition(PARAMS));
    for (const label of ["Host", "Port", "Use SSL", "Token", "Mode", "Options", "Locked"]) {
      expect(screen.getAllByText(label).length).toBeGreaterThan(0);
    }
    expect(screen.queryByText("Mystery")).not.toBeInTheDocument();
    expect(fieldInput("port").value).toBe("5432");
    expect(form.form.getFieldValue("mode")).toBe("safe");
    expect(screen.getByText(trans("query.generalSetting"))).toBeInTheDocument();
  });

  authTest("the required rules of the definition are enforced for a new data source", async () => {
    draw(definition(PARAMS));
    act(() => form.form.setFieldsValue({ name: "D" }));
    const rejected = await rejectedFields();
    expect(rejected).toEqual(expect.arrayContaining(["host", "token"]));
    expect(rejected).not.toContain("port");
  });

  authTest("a definition that starts with a group title has no general settings heading", () => {
    draw(definition([{ type: "groupTitle", label: "Connection" }, { type: "textInput", key: "host", label: "Host" }]));
    expect(screen.getByText("Connection")).toBeInTheDocument();
    expect(screen.queryByText(trans("query.generalSetting"))).not.toBeInTheDocument();
  });

  authTest("a stored data source shows its values, hides the password, drops its requirement and locks what cannot be updated", async () => {
    const def = definition(PARAMS);
    draw(def, stored({ host: "h.example.com", port: 1, locked: "x" }, def));
    expect(fieldInput("host").value).toBe("h.example.com");
    expect(fieldInput("port").value).toBe("1");
    expect(fieldInput("token").placeholder).toBe(trans("query.encryptedServer"));
    expect(fieldInput("locked")).toBeDisabled();
    expect(fieldInput("host")).toBeEnabled();
    expect((await rejectedFields())).not.toContain("token");
  });

  authTest("without a definition nothing but an empty box is drawn", () => {
    const { container } = renderDatasourcePage(
      <PluginDataSourceForm form={{} as any} datasource={{ name: "x" } as any} onFormReadyStatusChange={() => undefined} />
    );
    expect(container.querySelector("input")).toBeNull();
  });
});

describe("PluginDataSourceForm: settings that depend on the others", () => {
  const EXTRA = { description: "regions" };
  const REGION_FIELD = { type: "textInput", key: "region", label: "Region" };
  const answer = (extraParams: unknown[] = [REGION_FIELD], data: unknown = { region: "eu" }) => ({ success: true, data: [{ data, extraParams }] });

  authTest("a stored data source asks the plugin for its extra settings at once and draws what comes back", async () => {
    const def = definition(PARAMS.slice(0, 2), EXTRA);
    const api = stubApi({ post: { [DYNAMIC_URL]: answer() } });
    const ready: boolean[] = [];
    draw(def, stored({ host: "h", port: 2 }, def), (value) => ready.push(value));

    await screen.findByText("Region");
    expect(api.callsTo("post", DYNAMIC_URL)).toHaveLength(1);
    expect(api.callsTo("post", DYNAMIC_URL)[0].body).toEqual([
      expect.objectContaining({ pluginName: PLUGIN_ID, path: "$.dataSourceConfig.extra", dataSourceId: "ds-1" }),
    ]);
    expect(((api.callsTo("post", DYNAMIC_URL)[0].body as any[])[0]).dataSourceConfig).toMatchObject({ host: "h", port: 2 });
    expect(form.form.getFieldValue("extra")).toEqual({ region: "eu" });
    // not ready while the answer is awaited, ready once it has arrived
    expect(ready).toEqual([false, true]);
  });

  authTest("while the answer is awaited a notice says so, and it goes away once the answer has come", async () => {
    const def = definition(PARAMS.slice(0, 2), EXTRA);
    stubApi({ post: { [DYNAMIC_URL]: answer() } });
    draw(def, stored({ host: "h" }, def));
    // the request was started by the effect of the first render and has not been answered yet
    expect(screen.getByText(trans("query.dynamicDataSourceConfigLoadingText"))).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText(trans("query.dynamicDataSourceConfigLoadingText"))).not.toBeInTheDocument());
    expect(screen.getByText("Region")).toBeInTheDocument();
  });

  authTest("a failed request shows the error with a retry, and the retry that works draws the settings", async () => {
    const user = setupUser();
    silenceConsole("error");
    const def = definition(PARAMS.slice(0, 2), EXTRA);
    let attempts = 0;
    const api = stubApi({ post: { [DYNAMIC_URL]: () => (++attempts === 1 ? rejection(new Error("offline")) : answer()) } });
    const ready: boolean[] = [];
    draw(def, stored({ host: "h" }, def), (value) => ready.push(value));

    await screen.findByText(trans("query.dynamicDataSourceConfigErrText"));
    expect(screen.queryByText("Region")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: trans("query.retry") }));

    await screen.findByText("Region");
    expect(screen.queryByText(trans("query.dynamicDataSourceConfigErrText"))).not.toBeInTheDocument();
    expect(api.callsTo("post", DYNAMIC_URL)).toHaveLength(2);
    expect(ready[ready.length - 1]).toBe(true);
  });

  authTest("an answer that reports a failure shows the same error", async () => {
    const def = definition(PARAMS.slice(0, 2), EXTRA);
    stubApi({ post: { [DYNAMIC_URL]: { success: false, code: 5, message: "no" } } });
    draw(def, stored({ host: "h" }, def));
    expect(await screen.findByText(trans("query.dynamicDataSourceConfigErrText"))).toBeInTheDocument();
  });

  authTest("an answer without any entry draws no extra field and is not an error", async () => {
    const def = definition(PARAMS.slice(0, 2), EXTRA);
    const ready: boolean[] = [];
    const api = stubApi({ post: { [DYNAMIC_URL]: { success: true, data: [] } } });
    draw(def, stored({ host: "h" }, def), (value) => ready.push(value));
    await waitFor(() => expect(ready).toEqual([false, true]));
    expect(api.callsTo("post", DYNAMIC_URL)).toHaveLength(1);
    expect(screen.queryByText(trans("query.dynamicDataSourceConfigErrText"))).not.toBeInTheDocument();
  });

  authTest("a new data source asks again whenever one of the definition's own fields changes, but not for an extra one", async () => {
    const user = setupUser();
    const def = definition(PARAMS.slice(0, 2), EXTRA);
    const api = stubApi({ post: { [DYNAMIC_URL]: answer() } });
    draw(def);
    expect(api.callsTo("post", DYNAMIC_URL)).toHaveLength(0);

    await user.type(fieldInput("host"), "h");
    await screen.findByText("Region");
    const afterHost = api.callsTo("post", DYNAMIC_URL).length;
    expect(afterHost).toBeGreaterThan(0);
    expect((api.callsTo("post", DYNAMIC_URL)[0].body as any[])[0].dataSourceId).toBeUndefined();

    await user.type(fieldInput("dynamicParamsConfig_region"), "x");
    await user.type(fieldInput("name"), "n");
    expect(api.callsTo("post", DYNAMIC_URL)).toHaveLength(afterHost);
  });

  authTest("a plugin without extra settings never asks, and neither does a field change", async () => {
    const user = setupUser();
    const def = definition(PARAMS.slice(0, 2));
    const api = stubApi();
    draw(def, stored({ host: "h" }, def));
    await user.type(fieldInput("host"), "x");
    expect(api.calls()).toEqual([]);
  });

  authTest("a plugin whose answer is rejected by the interceptor shows the error as well", async () => {
    silenceConsole("error");
    const def = definition(PARAMS.slice(0, 2), EXTRA);
    stubApi({ post: { [DYNAMIC_URL]: failure(axiosError(502)) } });
    draw(def, stored({ host: "h" }, def));
    expect(await screen.findByText(trans("query.dynamicDataSourceConfigErrText"))).toBeInTheDocument();
  });
});
