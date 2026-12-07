import "@testing-library/jest-dom";
import { render, screen } from "@testing-library/react";
import { evalAndReduce } from "comps/utils";
import { trans } from "i18n";
import { KeyValueList } from "lowcoder-design";
import React from "react";
// loaded first, as the application does: the comp modules import each other in a cycle
import "../queryComp";
import { SQLQuery } from "./SQLQuery";

/** The Bulk Update operation of the GUI mode and its optional filter rule (#1641). */

// the code editors of the fields read the editor's store, which exists only inside the editor
jest.mock("comps/editorStore/context", () => ({
  useEditorStore: () => undefined,
  EditorStoreSelector: () => null,
}));
// the column dropdowns read the data source structures from the redux store; no structures are loaded here
jest.mock("react-redux", () => ({
  ...jest.requireActual("react-redux"),
  useSelector: () => ({}),
}));
// the query's view is the function that runs it; here it hands back the parameters that function would send
jest.mock("../queryCompUtils", () => ({
  ...jest.requireActual("../queryCompUtils"),
  toQueryView: (params: unknown) => params,
}));

const LOG_PREFIX = "[SQLQuery bulk update]";
const GUI_MODE = "GUI";
const BULK_UPDATE = "BULK_UPDATE";
const BULK_INSERT = "BULK_INSERT";
const UPDATE = "UPDATE";
const TABLE = "notes";
const KEY_COLUMN = "id";
const RECORDS = '[{"id":1}]';
const RECORDS_EXPRESSION = "table1.changeSet";
const FILTER_EXPRESSION = "tmp.value";
const FILTER_ROW = { column: "survey_type", condition: "=", value: `{{${FILTER_EXPRESSION}}}` };

function queryComp(commandType: string, command: Record<string, unknown>) {
  return new SQLQuery({
    dispatch: () => undefined,
    value: { mode: GUI_MODE, commandType, command } as any,
  });
}

/** The saved command of a query, as the editor writes it into the app. */
function savedCommand(comp: InstanceType<typeof SQLQuery>): Record<string, any> {
  const command = (comp.toJsonValue() as { command: Record<string, any> }).command;
  console.log(LOG_PREFIX, "saved command:", JSON.stringify(command));
  return command;
}

/** The `KeyValueList` element inside what a filter list's property view returns. */
function keyValueListOf(element: any): any {
  if (!element || typeof element !== "object") {
    return undefined;
  }
  if (element.type === KeyValueList) {
    return element;
  }
  return React.Children.toArray(element.props?.children).map(keyValueListOf).find(Boolean);
}

function allowDeletingAllOf(filterBy: any): unknown {
  const list = keyValueListOf(filterBy.propertyView({ table: TABLE }));
  console.log(LOG_PREFIX, "KeyValueList props:", {
    rows: list?.props.list.length,
    allowDeletingAll: list?.props.allowDeletingAll,
  });
  expect(list).toBeDefined();
  return list.props.allowDeletingAll;
}

describe("SQLQuery GUI bulk update filter", () => {
  test("a bulk update saved before the filter rule existed saves an empty filter and keeps the rest", () => {
    const command = savedCommand(
      queryComp(BULK_UPDATE, { table: TABLE, primaryKey: KEY_COLUMN, records: RECORDS })
    );

    expect(command.filterBy).toEqual([]);
    expect(command.filterBy.filter((row: { column?: string }) => !row.column)).toEqual([]);
    expect(command.primaryKey).toBe(KEY_COLUMN);
    expect(command.records).toBe(RECORDS);
  });

  test("a saved filter rule round-trips", () => {
    const command = savedCommand(
      queryComp(BULK_UPDATE, {
        table: TABLE,
        primaryKey: KEY_COLUMN,
        records: RECORDS,
        filterBy: [FILTER_ROW],
      })
    );

    expect(command.filterBy).toEqual([FILTER_ROW]);
  });

  test("an editor run sends the values of the records' and of the filter's expressions", () => {
    const comp = evalAndReduce(
      queryComp(BULK_UPDATE, {
        table: TABLE,
        primaryKey: KEY_COLUMN,
        records: `{{${RECORDS_EXPRESSION}}}`,
        filterBy: [FILTER_ROW],
      })
    );

    const keys = (comp.getView() as unknown as { key: string; value: unknown }[]).map((param) => {
      expect(typeof param.value).toBe("function");
      return param.key;
    });

    console.log(LOG_PREFIX, "parameter keys:", keys);
    expect(keys.sort()).toEqual([RECORDS_EXPRESSION, FILTER_EXPRESSION].sort());
  });

  test("the update still starts with one blank filter row", () => {
    const command = savedCommand(queryComp(UPDATE, { table: TABLE }));

    expect(command.filterBy).toHaveLength(1);
    expect(command.filterBy[0].column).toBe("");
  });

  test.each([
    [BULK_UPDATE, true],
    [BULK_INSERT, false],
  ])("the configuration of %s shows the filter rule: %s", (commandType, shown) => {
    const comp = queryComp(commandType, { table: TABLE });

    render(<>{(comp.children.command as any).getPropertyView()}</>);

    const found = screen.queryByText(trans("sqlQuery.filterRule")) !== null;
    console.log(LOG_PREFIX, commandType, "filter rule label shown:", found);
    expect(found).toBe(shown);
  });

  test("the last filter row of a bulk update can be deleted, that of an update cannot", () => {
    const bulk = (queryComp(BULK_UPDATE, { table: TABLE, filterBy: [FILTER_ROW] }).children.command as any)
      .children.filterBy;
    const update = (queryComp(UPDATE, { table: TABLE }).children.command as any).children.filterBy;

    expect(allowDeletingAllOf(bulk)).toBe(true);
    // the switch survives the comp's immutable updates
    expect(allowDeletingAllOf(bulk.reduce(bulk.pushAction({})))).toBe(true);
    expect(allowDeletingAllOf(update)).toBe(false);
  });
});
