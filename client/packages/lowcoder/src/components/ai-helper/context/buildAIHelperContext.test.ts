import {
  buildAIHelperSystemMessage,
  buildAIHelperTargetContext,
  buildAIHelperTools,
  flattenDatasourceSchema,
} from "./buildAIHelperContext";
import { AI_HELPER_APPLY_TOOL, AIHelperTarget } from "../types";

const STRUCTURE: any[] = [
  { name: "users", columns: [{ name: "id", type: "int" }, { name: "email" }, { type: "orphan-no-name" }, null] },
  { name: "", columns: [{ name: "ignored", type: "text" }] },
  null,
  { name: "empty" },
];

describe("[flattenDatasourceSchema]", () => {
  it("lists tables as 'table' and columns as table.column with their type, 'unknown' for a missing type", () => {
    expect(flattenDatasourceSchema(STRUCTURE)).toEqual({
      users: "table",
      "users.id": "int",
      "users.email": "unknown",
      empty: "table",
    });
  });

  it("returns an empty schema without a structure", () => {
    expect(flattenDatasourceSchema(undefined)).toEqual({});
    expect(flattenDatasourceSchema([])).toEqual({});
  });
});

describe("[buildAIHelperTargetContext]", () => {
  const sqlTarget: AIHelperTarget = { id: "q", kind: "sql", datasourceId: "ds1", queryType: "postgres" };

  it("attaches the flattened schema of the target's datasource and takes the datasource type from the query type", () => {
    const context = buildAIHelperTargetContext({ target: sqlTarget, datasourceStructures: { ds1: STRUCTURE, ds2: [] } });
    expect(context.datasourceSchema).toEqual({
      users: "table",
      "users.id": "int",
      "users.email": "unknown",
      empty: "table",
    });
    expect(context.datasourceType).toBe("postgres");
    expect(context.id).toBe("q");
  });

  it("keeps an explicit datasource type over the query type", () => {
    const context = buildAIHelperTargetContext({ target: { ...sqlTarget, datasourceType: "mysql" }, datasourceStructures: {} });
    expect(context.datasourceType).toBe("mysql");
  });

  it("omits the schema when the datasource has no tables, is unknown, or no structures are loaded", () => {
    expect(buildAIHelperTargetContext({ target: sqlTarget, datasourceStructures: { ds1: [] } }).datasourceSchema).toBeUndefined();
    expect(buildAIHelperTargetContext({ target: sqlTarget, datasourceStructures: { other: STRUCTURE } }).datasourceSchema).toBeUndefined();
    expect(buildAIHelperTargetContext({ target: sqlTarget }).datasourceSchema).toBeUndefined();
    expect(buildAIHelperTargetContext({ target: { id: "j", kind: "json" }, datasourceStructures: { ds1: STRUCTURE } }).datasourceSchema).toBeUndefined();
  });
});

describe("[buildAIHelperSystemMessage]", () => {
  it.each([
    [{ id: "a", kind: "sql", queryType: "mysql" }, "mysql query editor"],
    [{ id: "a", kind: "sql" }, "SQL query editor"],
    [{ id: "a", kind: "javascript" }, "JavaScript query/editor"],
    [{ id: "a", kind: "echarts-option" }, "Apache ECharts option JSON"],
    [{ id: "a", kind: "json" }, "target is a JSON field"],
    [{ id: "a", kind: "component-field", fieldDescription: "Table column config" }, "Table column config"],
    [{ id: "a", kind: "component-field" }, "complex Lowcoder component input"],
  ] as Array<[AIHelperTarget, string]>)("describes %j as '%s'", (target, phrase) => {
    expect(buildAIHelperSystemMessage(target)).toContain(phrase);
  });

  it("embeds the target as JSON and names the apply tool and the not-the-Automator rule", () => {
    const target: AIHelperTarget = { id: "t-1", kind: "json", currentValue: "{}" };
    const message = buildAIHelperSystemMessage(target);
    expect(message).toContain(JSON.stringify(target, null, 2));
    expect(message).toContain(AI_HELPER_APPLY_TOOL);
    expect(message).toContain("NOT the Automator");
  });
});

describe("[buildAIHelperTools]", () => {
  it("offers exactly the apply tool with value and mode required and the three modes", () => {
    const tools = buildAIHelperTools();
    expect(tools).toHaveLength(1);
    expect(tools[0].function.name).toBe(AI_HELPER_APPLY_TOOL);
    expect(tools[0].function.parameters.required).toEqual(["value", "mode"]);
    expect(tools[0].function.parameters.properties.mode.enum).toEqual(["replace", "insertAtCursor", "append"]);
  });
});
