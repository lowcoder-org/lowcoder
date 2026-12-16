import { DataSourceTypeConfig, FullColumnInfo, generateInsertSql } from "./dataSourceCommon";
import {
  allCompSelection,
  booleanCompSelection,
  CompConfig,
  dateCompSelection,
  dateTimeCompSelection,
  enumCompSelection,
  generateWrapJs,
  numberCompSelection,
  setCompSelection,
  stringCompSelection,
  timeCompSelection,
  timestampCompSelection,
} from "./comp";
import { getDataSourceTypeConfig } from "./index";
import { mysqlConfig } from "./mysql";
import { msSqlConfig } from "./mssql";
import { oracleSqlConfig } from "./oracle";
import { postgreSqlConfig } from "./postgresql";

const FORM_NAME = "form1";
const TABLE_NAME = "public.users";

const compTypes = (config: { comps: CompConfig[] }) => config.comps.map((comp) => comp.type);

describe("comp selections", () => {
  it("allCompSelection offers every kind of input and defaults to the text input", () => {
    const selection = allCompSelection();
    expect(selection.defaultCompType).toBe("input");
    expect(compTypes(selection)).toEqual(
      expect.arrayContaining(["input", "numberInput", "switch", "select", "checkbox", "file", "date", "time"])
    );
  });

  it("stringCompSelection has no number or switch input", () => {
    const types = compTypes(stringCompSelection());
    expect(types).toContain("textArea");
    expect(types).not.toContain("numberInput");
    expect(types).not.toContain("switch");
  });

  it("enumCompSelection is single selection only, defaulting to select", () => {
    const selection = enumCompSelection();
    expect(selection.defaultCompType).toBe("select");
    expect(compTypes(selection)).toEqual(["select", "radio", "segmentedControl"]);
  });

  it("setCompSelection is multi selection first, defaulting to checkbox", () => {
    const selection = setCompSelection();
    expect(selection.defaultCompType).toBe("checkbox");
    expect(compTypes(selection).slice(0, 3)).toEqual(["checkbox", "multiSelect", "file"]);
  });

  it("numberCompSelection(false) is number inputs and number choices; (true) adds boolean and timestamp inputs", () => {
    const plain = compTypes(numberCompSelection());
    const more = compTypes(numberCompSelection(true));
    expect(numberCompSelection().defaultCompType).toBe("numberInput");
    expect(plain).not.toContain("switch");
    expect(plain).not.toContain("date");
    expect(more).toContain("switch");
    expect(more).toContain("date");
    expect(more.length).toBeGreaterThan(plain.length);
  });

  it.each([
    ["boolean", booleanCompSelection(), "switch", ["switch"]],
    ["date", dateCompSelection(), "date", ["date"]],
    ["date and time", dateTimeCompSelection(), "date", ["date"]],
    ["timestamp", timestampCompSelection(), "date", ["date"]],
    ["time", timeCompSelection(), "time", ["time"]],
  ])("the %s selection has one comp and defaults to it", (_name, selection, defaultType, types) => {
    expect(selection.defaultCompType).toBe(defaultType);
    expect(compTypes(selection)).toEqual(types);
  });

  it("the date-time selection shows the time, the date selection does not", () => {
    expect(dateTimeCompSelection().comps[0].compInitData).toEqual({ showTime: true });
    expect(dateCompSelection().comps[0].compInitData).toBeUndefined();
  });
});

describe("generateWrapJs", () => {
  it("reads the value of the comp by default and wraps it in a binding", () => {
    expect(generateWrapJs("input1", { type: "input" })).toBe("{{input1.value}}");
  });

  it("uses the comp's own expression when it has one", () => {
    const multi = allCompSelection().comps.find((comp) => comp.type === "checkbox")!;
    expect(generateWrapJs("check1", multi)).toBe('{{check1.value.join(",")}}');
    const number = numberCompSelection().comps.find((comp) => comp.type === "radio")!;
    expect(generateWrapJs("radio1", number)).toBe("{{+radio1.value}}");
    const timestamp = timestampCompSelection().comps[0];
    expect(generateWrapJs("date1", timestamp)).toBe("{{dayjs(date1.value || 0).valueOf()}}");
  });

  it("gives nothing for an empty comp name", () => {
    expect(generateWrapJs("", { type: "input" })).toBeUndefined();
  });
});

describe("generateInsertSql", () => {
  const infos: FullColumnInfo[] = [
    { column: { name: "name", type: "varchar", comp: { type: "input" }, label: "Name", required: true }, compName: "formInput1" },
    {
      column: { name: "tags", type: "set", comp: { type: "checkbox", exposingValueJs: (n) => `${n}.value.join(",")` }, label: "Tags", required: false },
      compName: "formCheckbox1",
    },
  ];

  it("inserts the columns, with each value bound to its comp", () => {
    expect(generateInsertSql(TABLE_NAME, infos)).toBe(
      'insert into public.users\n  (name, tags)\n  values (\n    {{formInput1.value}},\n    {{formCheckbox1.value.join(",")}}\n  )'
    );
  });

  it("for no columns gives an insert with empty lists", () => {
    expect(generateInsertSql(TABLE_NAME, [])).toBe("insert into public.users\n  ()\n  values (\n    \n  )");
  });
});

describe("getDataSourceTypeConfig", () => {
  it.each([
    ["mysql", mysqlConfig],
    ["mariadb", mysqlConfig],
    ["postgres", postgreSqlConfig],
    ["mssql", msSqlConfig],
    ["oracle", oracleSqlConfig],
  ] as const)("%s has its config", (type, config) => {
    expect(getDataSourceTypeConfig(type)).toBe(config);
  });

  it("gives nothing for a type without form generation, and for no type", () => {
    expect(getDataSourceTypeConfig("mongodb" as any)).toBeUndefined();
    expect(getDataSourceTypeConfig(undefined)).toBeUndefined();
  });
});

describe("column types by data source", () => {
  const defaultOf = (config: DataSourceTypeConfig, columnType: string) => config.getCompSelection(columnType)?.defaultCompType;

  it.each([
    ["varchar", "input"],
    ["TEXT", "input"],
    ["longblob", "input"],
    ["enum", "select"],
    ["set", "checkbox"],
    ["boolean", "switch"],
    ["bool", "switch"],
    ["int", "numberInput"],
    ["BIGINT", "numberInput"],
    ["decimal", "numberInput"],
    ["double precision", "numberInput"],
    ["year", "numberInput"],
    ["date", "date"],
    ["datetime", "date"],
    ["timestamp", "date"],
    ["time", "time"],
  ])("mysql: %s defaults to %s", (columnType, expected) => {
    expect(defaultOf(mysqlConfig, columnType)).toBe(expected);
  });

  it("mysql: only numeric types may be shown as boolean or date-time", () => {
    expect(compTypes(mysqlConfig.getCompSelection("int")!)).toContain("switch");
    expect(compTypes(mysqlConfig.getCompSelection("year")!)).not.toContain("switch");
  });

  it.each([
    ["boolean", "switch"],
    ["int4", "numberInput"],
    ["serial8", "numberInput"],
    ["numeric", "numberInput"],
    ["date", "date"],
    ["timestamptz", "date"],
    ["timetz", "time"],
    ["jsonb", "input"],
  ])("postgres: %s defaults to %s", (columnType, expected) => {
    expect(defaultOf(postgreSqlConfig, columnType)).toBe(expected);
  });

  it.each([
    ["bit", "numberInput"],
    ["money", "numberInput"],
    ["date", "date"],
    ["datetime2", "date"],
    ["time", "time"],
    ["nvarchar", "input"],
  ])("mssql: %s defaults to %s", (columnType, expected) => {
    expect(defaultOf(msSqlConfig, columnType)).toBe(expected);
  });

  it.each([
    ["number", "numberInput"],
    ["binary_double", "numberInput"],
    ["date", "date"],
    ["timestamp", "date"],
    ["varchar2", "input"],
  ])("oracle: %s defaults to %s", (columnType, expected) => {
    expect(defaultOf(oracleSqlConfig, columnType)).toBe(expected);
  });

  it.each([
    ["mysql", mysqlConfig],
    ["postgres", postgreSqlConfig],
    ["mssql", msSqlConfig],
    ["oracle", oracleSqlConfig],
  ] as const)("%s: an empty column type has no selection", (_type, config) => {
    expect(config.getCompSelection("")).toBeUndefined();
  });

  it("mysql has no selection for an unknown type, the other data sources fall back to every input", () => {
    expect(mysqlConfig.getCompSelection("geometry")).toBeUndefined();
    [postgreSqlConfig, msSqlConfig, oracleSqlConfig].forEach((config) => {
      expect(config.getCompSelection("geometry")?.comps.length).toBe(allCompSelection().comps.length);
    });
  });
});

describe("the insert query of each data source", () => {
  const infos: FullColumnInfo[] = [
    { column: { name: "name", type: "varchar", comp: { type: "input" }, label: "Name", required: true }, compName: "formInput1" },
  ];

  it.each([
    ["mysql", mysqlConfig, "mysql", "GUI"],
    ["postgres", postgreSqlConfig, "postgres", "GUI"],
    ["mssql", msSqlConfig, "mssql", "SQL"],
    ["oracle", oracleSqlConfig, "oracle", "SQL"],
  ] as const)("%s: an INSERT query in %s mode, with the generated sql", (_name, config, compType, mode) => {
    const data = config.getQueryInitData(FORM_NAME, TABLE_NAME, infos) as any;
    expect(config.type).toBe(compType);
    expect(data.compType).toBe(compType);
    expect(data.comp.commandType).toBe("INSERT");
    expect(data.comp.mode).toBe(mode);
    expect(data.comp.sql).toBe(generateInsertSql(TABLE_NAME, infos));
  });

  it.each([
    ["mysql", mysqlConfig],
    ["postgres", postgreSqlConfig],
  ] as const)("%s: the GUI query inserts the data of the form into the table", (_name, config) => {
    const data = config.getQueryInitData(FORM_NAME, TABLE_NAME, infos) as any;
    expect(data.comp.command).toEqual({
      table: TABLE_NAME,
      changeSet: { compType: "OBJECT", comp: "{{ form1.data }}" },
    });
  });

  it.each([
    ["mssql", msSqlConfig],
    ["oracle", oracleSqlConfig],
  ] as const)("%s: the SQL query has no GUI command", (_name, config) => {
    expect((config.getQueryInitData(FORM_NAME, TABLE_NAME, infos) as any).comp.command).toBeUndefined();
  });
});
