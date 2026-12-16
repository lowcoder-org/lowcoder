import "@testing-library/jest-dom";
import { screen, waitFor } from "@testing-library/react";
import { changeValueAction, CompAction } from "lowcoder-core";
import { trans } from "i18n";
import { evalAndReduce } from "comps/utils";
import { findCodeEditors, renderControl } from "test/controls/controls.test.helpers";
import { drawnLabels } from "test/queries/queryPanel.test.helpers";
import { stubApi } from "test/httpBoundary.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { resetQueryApiTokens, timeoutControl, withGlobalSettings } from "test/queries/queries.test.helpers";
import { QUERY_EXECUTION_OK } from "constants/queryConstants";
// loaded first, as the application does: the comp modules import each other in a cycle
import "./queryComp";
import { GoogleSheetsQuery } from "./googleSheetsQuery";

const LOG = "[googleSheetsQuery]";
const COLD_RENDER_TIMEOUT_MS = 20000;
const EXECUTE_URL = "query/execute";
const SPREADSHEET = trans("googleSheets.spreadsheetId");
const SHEET = trans("googleSheets.sheetName");
const ROW = trans("googleSheets.rowIndex");

/** What the editor asks for with each Google Sheets command (the chooser's own label comes first). */
const FIELDS_OF_COMMAND: Record<string, string[]> = {
  readData: [SPREADSHEET, SHEET],
  appendData: [SPREADSHEET, SHEET, trans("googleSheets.appendData")],
  updateData: [SPREADSHEET, SHEET, ROW, trans("googleSheets.updateData")],
  deleteData: [SPREADSHEET, SHEET, ROW],
  clearData: [SPREADSHEET, SHEET, ROW],
};
const WRITE_COMMANDS = ["appendData", "updateData", "deleteData", "clearData"];

const sheets = (commandType: string, command: Record<string, unknown> = {}) =>
  new GoogleSheetsQuery({ dispatch: () => undefined, value: { commandType, command } } as any);

describe("the property view of a Google Sheets query", () => {
  test.each(Object.keys(FIELDS_OF_COMMAND))(
    "the command %s asks for its own fields",
    async (command) => {
      renderControl(GoogleSheetsQuery, { commandType: command, command: {} }, (comp) => comp.getPropertyView(), { compName: "sheets1" });
      await findCodeEditors(1);

      const labels = drawnLabels().filter((label) => label !== trans("query.method"));
      console.log(LOG, command, "->", JSON.stringify(labels));
      // the change set of a command has a label of its own plus the key/value controls under it
      expect(labels.slice(0, FIELDS_OF_COMMAND[command].length)).toEqual(FIELDS_OF_COMMAND[command]);
    },
    COLD_RENDER_TIMEOUT_MS
  );

  test(
    "choosing a command keeps the fields the new command shares with the old one",
    async () => {
      const user = setupUser();
      const { comp } = renderControl(
        GoogleSheetsQuery,
        { commandType: "readData", command: { spreadsheetId: "sheet-1", sheetName: "Tab1" } },
        (c) => c.getPropertyView(),
        { compName: "sheets1" }
      );

      await user.click(screen.getByText(trans("googleSheets.readData"), { selector: ".ant-select-selection-item *, .ant-select-selection-item" }).closest(".ant-select-selector") as HTMLElement);
      await user.click(
        await waitFor(() => {
          const option = Array.from(document.querySelectorAll<HTMLElement>(".ant-select-item-option")).find((o) => o.textContent === trans("googleSheets.clearData"));
          if (!option) {
            throw new Error("no clear option");
          }
          return option;
        })
      );

      await waitFor(() => expect(comp().children.commandType.getView()).toBe("clearData"));
      expect((comp().children.command as any).children.spreadsheetId.toJsonValue()).toBe("sheet-1");
    },
    COLD_RENDER_TIMEOUT_MS
  );
});

describe("a Google Sheets query run", () => {
  beforeEach(() => {
    resetQueryApiTokens();
    withGlobalSettings({ applicationId: "app-1" });
  });

  test("sends the values of the expressions of the command's fields", async () => {
    const api = stubApi({ post: { [EXECUTE_URL]: { success: true, code: 1, message: "", data: [], runTime: 1, queryCode: QUERY_EXECUTION_OK } } });
    const comp = evalAndReduce(sheets("deleteData", { spreadsheetId: "{{ sheetId }}", sheetName: "Tab1", rowIndexString: "{{ row }}" }));

    const result = await (comp.getView() as any)({
      queryId: "id-1",
      applicationId: "app-1",
      applicationPath: [],
      args: { $queryName: "q", sheetId: "abc", row: 4 },
      variables: {},
      timeout: timeoutControl(1000),
    });

    expect(result).toMatchObject({ success: true });
    const params = (api.callsTo("post", EXECUTE_URL)[0].body as any).params as { key: string; value: unknown }[];
    expect(params.map((p) => [p.key.trim(), p.value]).sort()).toEqual([["row", 4], ["sheetId", "abc"]].sort());
  });
});

describe("what makes a Google Sheets query write", () => {
  const changeTo = (commandType: string) => ({ ...changeValueAction({ commandType, command: {} }, true), path: [] }) as CompAction;

  test.each(Object.keys(FIELDS_OF_COMMAND))("switching to %s is a write only for the commands that change the sheet", (command) => {
    expect(sheets("readData").isWrite(changeTo(command))).toBe(WRITE_COMMANDS.includes(command));
  });
});
