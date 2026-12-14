import _ from "lodash";
import { currentOutbound } from "../common/outbound";
import plugins from "../plugins";
import {
  evalCodeToValue,
  evalToValue,
  getDynamicConfigDef,
  getPlugin,
  listPlugins,
  OUTBOUND_HEADERS_UNSUPPORTED,
  runPluginQuery,
  validatePluginDataSourceConfig,
} from "./plugin";

const action1 = {
  actionName: "action1",
  label: "ACT1",
  params: [
    { key: "k11", type: "textInput", label: "NewaV1A2" },
    { key: "k12", type: "numberInput", label: "NewaV1A2" },
  ],
} as const;

const action2 = [
  { key: "k21", type: "textInput", label: "NewaV1A2" },
  { key: "k22", type: "numberInput", label: "V3" },
  { key: "k23", type: "numberInput", label: "V4" },
] as const;

const queryConfig = {
  type: "query",
  actions: [
    action1,
    {
      actionName: "action2",
      label: "ACT2",
      params: action2,
    },
  ],
} as const;

const dsl = {
  actionName: "action1",
  action: {
    k11: "{{ a + 1}}, {{b + 2}}",
    k12: "{{a + 2}}",
  },
};

const context = [
  {
    key: " a + 1",
    value: 2,
  },
  {
    key: "b + 2",
    value: 4,
  },
  {
    key: "a + 2",
    value: 3,
  },
];

test("test action run", async () => {
  const value = await evalToValue(queryConfig, dsl, context, {});
  expect(value.actionName).toBe("action1");
  expect(value.k11).toBe("2, 4");
  expect(value.k12).toBe(3);
});

test("eval code to value", async () => {
  let a = evalCodeToValue("{{a}}", [
    {
      key: "a",
      value: 0,
    },
  ]);
  expect(a).toBe(0);

  let b = evalCodeToValue("{{a}}", [
    {
      key: "a",
      value: { name: "Tom" },
    },
  ]);
  expect(b).toEqual({ name: "Tom" });

  let c = evalCodeToValue("Hello: {{a}}", [
    {
      key: "a",
      value: { name: "Tom" },
    },
  ]);
  expect(c).toBe("Hello: " + String({ name: "Tom" }));
});

test("eval to value", async () => {
  let value;

  // boolean input
  value = await evalToValue({ key: "a", type: "booleanInput" }, "1", [], {});
  expect(value).toBe(true);
  value = await evalToValue(
    { key: "a", type: "booleanInput" },
    "{{a}}",
    [{ key: "a", value: 1 }],
    {}
  );
  expect(value).toBe(true);
  value = await evalToValue(
    { key: "a", type: "booleanInput" },
    "{{a}}",
    [{ key: "a", value: 0 }],
    {}
  );
  expect(value).toBe(false);
  value = await evalToValue({ key: "a", type: "booleanInput" }, "{{a}}", [], {});
  expect(value).toBe(false);

  // test input
  value = await evalToValue(
    { key: "a", type: "textInput" },
    "{{hello}}: {{name}}: {{data}}",
    [
      { key: "hello", value: "world" },
      { key: "name", value: "Tom" },
      { key: "data", value: { n: 1 } },
    ],
    {}
  );
  expect(value).toBe(`world: Tom: ${String({ n: 1 })}`);
  value = await evalToValue({ key: "a", type: "textInput" }, "{{hello}}: {{name}}", [], {});
  expect(value).toBe(": ");
  value = await evalToValue(
    { key: "a", type: "textInput" },
    "{{hello}}",
    [{ key: "hello", value: { n: 1 } }],
    {}
  );
  expect(value).toBe(JSON.stringify({ n: 1 }));

  // checkbox
  value = await evalToValue({ key: "a", type: "checkbox" }, "any-value", [], {});
  expect(value).toBe(true);
  value = await evalToValue({ key: "a", type: "checkbox" }, "", [], {});
  expect(value).toBe(false);
  value = await evalToValue({ key: "a", type: "checkbox" }, "{{a}}", [], {});
  expect(value).toBe(false);
  value = await evalToValue({ key: "a", type: "checkbox" }, "{{a}}", [{ key: "a", value: 1 }], {});
  expect(value).toBe(true);
  value = await evalToValue({ key: "a", type: "checkbox" }, "{{a}}", [{ key: "a", value: 0 }], {});
  expect(value).toBe(false);

  // file
  value = await evalToValue({ key: "a", type: "file" }, "some-base64", [], {});
  expect(value).toBe("some-base64");
  value = await evalToValue({ key: "a", type: "file" }, "{name: 1.png, type: image/png}", [], {});
  expect(value).toEqual({ name: "1.png", type: "image/png" });
  value = await evalToValue(
    { key: "a", type: "file" },
    "{name: 1.png, type: {{type}}, data: {{data}}}",
    [
      { key: "type", value: "image/png" },
      { key: "data", value: "/** some \nvalue\n" },
    ],
    {}
  );
  expect(value).toEqual({ name: "1.png", type: "image/png", data: "/** some \nvalue\n" });

  // json
  value = await evalToValue({ key: "a", type: "jsonInput" }, "some-string", [], {});
  expect(value).toEqual("some-string");
  value = await evalToValue({ key: "a", type: "jsonInput" }, "{}", [], {});
  expect(value).toEqual({});
  value = await evalToValue(
    { key: "a", type: "jsonInput" },
    "{a: {{b}}}",
    [{ key: "b", value: "1" }],
    {}
  );
  expect(value).toEqual({ a: "1" });
  value = await evalToValue(
    { key: "a", type: "jsonInput" },
    "{a: {{b}}}",
    [{ key: "b", value: 1 }],
    {}
  );
  expect(value).toEqual({ a: 1 });
  value = await evalToValue({ key: "a", type: "jsonInput" }, "{a: {{b}}}", [], {});
  expect(value).toEqual({});

  // number
  value = await evalToValue({ key: "a", type: "numberInput" }, "invalid number", [], {});
  expect(value).toBe(0);
  value = await evalToValue({ key: "a", type: "numberInput" }, "1", [], {});
  expect(value).toBe(1);
  value = await evalToValue(
    { key: "a", type: "numberInput" },
    "{{a}}1",
    [{ key: "a", value: 1 }],
    {}
  );
  expect(value).toBe(11);
});

test("a numberInput whose context value overflowed to Infinity converts to 0", async () => {
  const overflowed = JSON.parse("1e400");
  expect(overflowed).toBe(Infinity);
  await expect(
    evalToValue({ key: "a", type: "numberInput" }, "{{a}}", [{ key: "a", value: overflowed }], {})
  ).resolves.toBe(0);
  await expect(
    evalToValue({ key: "a", type: "numberInput" }, "{{a}}", [{ key: "a", value: 5 }], {})
  ).resolves.toBe(5);
});

test("list plugins", () => {
  const plugins = listPlugins({ languages: ["en"] });
  expect(plugins.length).toBeGreaterThan(0);
});

test("get plugins", () => {
  const ctx = { languages: ["en"] };
  expect(() => getPlugin("not-found", ctx)).toThrow("plugin not found: not-found");
  expect(() => getPlugin("s3", ctx)).not.toThrow();
});

test("a deleted fauna plugin is not listed, and a query naming it gives 400 plugin not found: fauna", () => {
  const ctx = { languages: ["en"] };
  expect(listPlugins(ctx).map((p) => p.id)).not.toContain("fauna");
  expect(listPlugins(ctx, ["fauna"])).toEqual([]);
  expect(() => getPlugin("fauna", ctx)).toThrow(expect.objectContaining({ code: 400, message: "plugin not found: fauna" }));
});

test("B16: a saved query naming a removed AppConfig action is a 400 from the query DSL check, and the plugin's run is never called", async () => {
  const appConfigPlugin = (await import("../plugins/appconfig")).default;
  const runSpy = jest.spyOn(appConfigPlugin, "run");
  try {
    await expect(
      runPluginQuery(
        "appconfig",
        { actionName: "DeleteExtensionCommand", action: {} },
        [],
        { accessKey: "ak", secretKey: "sk", region: "us-east-1" },
        { languages: ["en"] }
      )
    ).rejects.toMatchObject({
      code: 400,
      message: "invalid query dsl, the action name DeleteExtensionCommand not defined in plugin",
    });
    expect(runSpy).not.toHaveBeenCalled();
  } finally {
    runSpy.mockRestore();
  }
});

describe("the user's request headers around a plugin call", () => {
  const PLUGIN_ID = "e2eOutboundProbe";
  const CTX = { languages: ["en"] };
  const seen: Record<string, unknown> = {};
  const probe: any = {
    id: PLUGIN_ID,
    queryConfig: async () => {
      seen.queryConfig = currentOutbound();
      return { type: "query", actions: [{ actionName: "read", params: [] }] };
    },
    dataSourceConfig: {
      extra: async () => ({ seen: currentOutbound() }),
    },
    validateDataSourceConfig: async () => ({ success: true, seen: currentOutbound() }),
    run: async () => currentOutbound(),
  };
  const dataSource = { headers: [{ key: "X-Ds", value: "{{ literal }}" }] };

  beforeAll(() => {
    (plugins as any[]).push(probe);
  });
  afterAll(() => {
    (plugins as any[]).splice((plugins as any[]).indexOf(probe), 1);
  });

  test("a query runs with its evaluated headers and the data source's literal ones, its configuration too", async () => {
    const queryDsl = { actionName: "read", headers: [{ key: "X-{{ part }}", value: "q-{{ id }}" }, null] };
    const values = [
      { key: " part ", value: "Query" },
      { key: " id ", value: 7 },
    ];

    const { result } = await runPluginQuery(PLUGIN_ID, queryDsl, values, { ...dataSource }, CTX);

    const expected = { datasourceHeaders: { "X-Ds": "{{ literal }}" }, queryHeaders: { "X-Query": "q-7" } };
    expect(result).toEqual(expected);
    expect(seen.queryConfig).toEqual(expected);
  });

  test("query headers that are not a list are ignored", async () => {
    const { result } = await runPluginQuery(PLUGIN_ID, { actionName: "read", headers: "X: 1" }, [], { headers: {} }, CTX);
    expect(result).toEqual({ datasourceHeaders: {}, queryHeaders: {} });
  });

  test("the connection test and a dynamic configuration see the data source's headers only", async () => {
    const expected = { datasourceHeaders: { "X-Ds": "{{ literal }}" }, queryHeaders: {} };
    const validated: any = await validatePluginDataSourceConfig(PLUGIN_ID, dataSource, CTX);
    const dynamic: any = await getDynamicConfigDef(PLUGIN_ID, "$.dataSourceConfig.extra", dataSource, CTX);
    expect(validated.seen).toEqual(expected);
    expect(dynamic.seen).toEqual(expected);
    expect(currentOutbound()).toBeUndefined();
  });
});

describe("listPlugins and the plugins that can send no headers", () => {
  test("marks exactly duckdb, firebird and firebase", () => {
    const metas = listPlugins({ languages: ["en"] }) as unknown as { id: string; outboundHeaders?: string }[];
    const marked = metas.filter((meta) => meta.outboundHeaders !== undefined);
    expect(marked.map((meta) => meta.id).sort()).toEqual(["duckdb", "firebase", "firebird"]);
    expect(new Set(marked.map((meta) => meta.outboundHeaders))).toEqual(new Set([OUTBOUND_HEADERS_UNSUPPORTED]));
    expect(metas.length).toBeGreaterThan(marked.length);
  });
});
