import "@testing-library/jest-dom";
import { render, screen } from "@testing-library/react";
import React from "react";
import { OUTBOUND_HEADERS_UNSUPPORTED } from "constants/datasourceConstants";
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
