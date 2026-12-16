import "@testing-library/jest-dom";
import { screen } from "@testing-library/react";
import alasql from "alasql";
import { trans } from "i18n";
import { evalAndReduce } from "comps/utils";
import { findCodeEditors, renderControl } from "test/controls/controls.test.helpers";
import { registerRestorer } from "test/teardown.test.helpers";
import { QUERY_EXECUTION_ERROR, QUERY_EXECUTION_OK } from "constants/queryConstants";
import { restoreAllLocalStorage } from "test/queries/queries.test.helpers";
// loaded first, as the application does: the comp modules import each other in a cycle
import "../queryComp";
import { AlaSqlQuery } from "./alasqlQuery";

const LOG = "[alasqlQuery]";
const COLD_RENDER_TIMEOUT_MS = 20000;
const DB_NAME = "lowcoderPhase18Db";

const alasqlComp = (value: Record<string, unknown>) =>
  evalAndReduce(new AlaSqlQuery({ dispatch: () => undefined, value } as any));

async function run(value: Record<string, unknown>) {
  const result = await alasqlComp(value).getView()({ args: {} });
  console.log(LOG, "input", JSON.stringify(value), "result", JSON.stringify(result));
  return result;
}

/** A database the test creates is dropped afterwards, whatever the outcome of the test. */
function dropDatabaseAfterTest(name: string) {
  registerRestorer(() => {
    for (const statement of [`DROP LOCALSTORAGE DATABASE IF EXISTS ${name}`, `DROP DATABASE IF EXISTS ${name}`]) {
      try {
        alasql(statement);
      } catch {
        // not there
      }
    }
    delete (alasql as any).databases[name];
    alasql("USE alasql");
  });
}

describe("a local SQL (AlaSQL) query", () => {
  test("runs a statement and reports its rows", async () => {
    const result = await run({ sql: "SELECT 1 AS one, 'two' AS two" });

    expect(result).toMatchObject({ success: true, data: [{ one: 1, two: "two" }], code: QUERY_EXECUTION_OK });
    expect(typeof result.runTime).toBe("number");
  });

  test("hands the values of the {{ }} expressions to the statement as parameters", async () => {
    const result = await run({ sql: "SELECT {{ 40 + 2 }} AS answer, {{ 'x' + 'y' }} AS text" });

    expect(result).toMatchObject({ success: true, data: [{ answer: 42, text: "xy" }] });
  });

  test("collapses runs of spaces before it looks at the statement", async () => {
    const result = await run({ sql: "SELECT    7    AS    seven" });

    expect(result).toMatchObject({ success: true, data: [{ seven: 7 }] });
  });

  test("a statement that does not parse fails the query with the parser's message", async () => {
    const result = await run({ sql: "SELEC nonsense FROM" });

    expect(result).toMatchObject({ success: false, data: "", code: QUERY_EXECUTION_ERROR });
    expect(result.message).toBeTruthy();
  });

  test("creates a database in the chosen storage, attaches it, and drops it again", async () => {
    restoreAllLocalStorage();
    dropDatabaseAfterTest(DB_NAME);

    const created = await run({ databaseType: "localDB", database: "LOCALSTORAGE", sql: `CREATE DATABASE ${DB_NAME}` });
    expect(created).toMatchObject({ success: true, code: QUERY_EXECUTION_OK });
    // the database lives in the storage under its name
    expect(JSON.parse(localStorage.getItem(DB_NAME) as string)).toMatchObject({ databaseid: DB_NAME });
    expect(Object.keys((alasql as any).databases)).toContain(DB_NAME);

    const dropped = await run({ databaseType: "localDB", database: "LOCALSTORAGE", sql: `DROP DATABASE ${DB_NAME}` });
    expect(dropped).toMatchObject({ success: true });
    expect(localStorage.getItem(DB_NAME)).toBeNull();
  });

  test("a CREATE DATABASE statement of a data query is not rewritten for a storage", async () => {
    dropDatabaseAfterTest(`${DB_NAME}Memory`);

    const result = await run({ databaseType: "dataQuery", database: "LOCALSTORAGE", sql: `CREATE DATABASE ${DB_NAME}Memory` });

    expect(result).toMatchObject({ success: true });
    // a plain in-memory database: it is not attached to a storage
    expect((alasql as any).databases[`${DB_NAME}Memory`].engineid).toBeUndefined();
  });
});

describe("the property view of a local SQL query", () => {
  const render = (value: Record<string, unknown>) =>
    renderControl(AlaSqlQuery, value, (comp) => comp.propertyView({ datasourceId: "" }), { compName: "alasql1" });

  test(
    "asks for the kind of database and the statement, and for the storage only for a local database",
    async () => {
      render({ databaseType: "dataQuery" });

      expect(screen.getByText(trans("query.databaseType"))).toBeInTheDocument();
      expect(screen.getByText("Data Query")).toBeInTheDocument();
      expect(screen.queryByText(trans("query.chooseDatabase"))).not.toBeInTheDocument();
      await findCodeEditors(1);
    },
    COLD_RENDER_TIMEOUT_MS
  );

  test(
    "a local database asks for its storage too",
    async () => {
      render({ databaseType: "localDB", database: "INDEXEDDB" });

      expect(screen.getByText(trans("query.chooseDatabase"))).toBeInTheDocument();
      expect(screen.getByText("IndexedDB")).toBeInTheDocument();
      await findCodeEditors(1);
    },
    COLD_RENDER_TIMEOUT_MS
  );
});
