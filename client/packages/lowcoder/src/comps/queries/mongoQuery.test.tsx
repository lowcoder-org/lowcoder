import "@testing-library/jest-dom";
import { screen, waitFor } from "@testing-library/react";
import { changeValueAction, CompAction } from "lowcoder-core";
import { evalAndReduce } from "comps/utils";
import { findCodeEditors, renderControl } from "test/controls/controls.test.helpers";
import { drawnLabels } from "test/queries/queryPanel.test.helpers";
import { stubApi } from "test/httpBoundary.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { resetQueryApiTokens, timeoutControl, withGlobalSettings } from "test/queries/queries.test.helpers";
import { QUERY_EXECUTION_OK } from "constants/queryConstants";
// loaded first, as the application does: the comp modules import each other in a cycle
import "./queryComp";
import { MongoQuery } from "./mongoQuery";

const LOG = "[mongoQuery]";
const COLD_RENDER_TIMEOUT_MS = 20000;
const EXECUTE_URL = "query/execute";
const COMMANDS_LABEL = "Commands";
const COLLECTION_LABEL = "Collection";

/** What the editor asks for with each MongoDB command, after the command chooser (and the collection, except for the raw command). */
const FIELDS_OF_COMMAND: Record<string, string[]> = {
  FIND: ["Query", "Projection", "Limit", "Skip", "Sort"],
  INSERT: ["Documents"],
  UPDATE: ["Query", "Update", "Limit"],
  DELETE: ["Query", "Limit"],
  COUNT: ["Query"],
  DISTINCT: ["Query", "Key"],
  AGGREGATE: ["Array Pipelines", "Limit"],
  RAW: ["Command"],
};
const WRITE_COMMANDS = ["INSERT", "UPDATE", "DELETE", "RAW"];

const mongo = (compType: string, comp: Record<string, unknown> = {}, collection = "users") =>
  new MongoQuery({ dispatch: () => undefined, value: { compType, comp, collection } } as any);

describe("the property view of a MongoDB query", () => {
  test.each(Object.keys(FIELDS_OF_COMMAND))(
    "the command %s asks for its own fields",
    async (command) => {
      renderControl(MongoQuery, { compType: command, comp: {}, collection: "users" }, (comp) => comp.getPropertyView(), { compName: "mongo1" });
      await findCodeEditors(1);

      const labels = drawnLabels();
      console.log(LOG, command, "->", JSON.stringify(labels));
      const collection = command === "RAW" ? [] : [COLLECTION_LABEL];
      expect(labels).toEqual([COMMANDS_LABEL, ...collection, ...FIELDS_OF_COMMAND[command]]);
    },
    COLD_RENDER_TIMEOUT_MS
  );

  describe("choosing another command", () => {
    let comp: () => InstanceType<typeof MongoQuery>;

    beforeEach(async () => {
      const user = setupUser();
      ({ comp } = renderControl(MongoQuery, { compType: "FIND", comp: { query: "{ a: 1 }" }, collection: "users" }, (c) => c.getPropertyView(), {
        compName: "mongo1",
      }));
      // the query starts with the collection: the defect test below is about what the command switch does to it
      expect(comp().children.collection.toJsonValue()).toBe("users");
      await user.click(screen.getByText("Find Document(s)", { selector: ".ant-select-selection-item *, .ant-select-selection-item" }).closest(".ant-select-selector") as HTMLElement);
      await user.click(
        await waitFor(() => {
          const option = Array.from(document.querySelectorAll<HTMLElement>(".ant-select-item-option")).find((o) => o.textContent === "Count");
          if (!option) {
            throw new Error("no Count option");
          }
          return option;
        })
      );
      await waitFor(() => expect(comp().children.compType.getView()).toBe("COUNT"));
    }, COLD_RENDER_TIMEOUT_MS);

    test("empties the fields of the old command", () => {
      expect((comp().children.comp as any).children.query.toJsonValue()).toBe("");
    });

    // COV-DEF-454: choosing another MongoDB command also clears the collection (plans/coverage-defects.md)
    it.failing("COV-DEF-454 keeps the collection, which belongs to the query and not to the command", () => {
      // the chooser dispatches `changeValueAction({ compType, comp: {} })` (mongoQuery.tsx:246), which rebuilds every child of the
      // query from its default, the `collection` included, while the editor draws the Collection field for every command but RAW
      expect(comp().children.collection.toJsonValue()).toBe("users");
    });
  });
});

describe("a MongoDB query run", () => {
  beforeEach(() => {
    resetQueryApiTokens();
    withGlobalSettings({ applicationId: "app-1" });
  });

  test("sends the values of the expressions of the collection and of the command's fields", async () => {
    const api = stubApi({ post: { [EXECUTE_URL]: { success: true, code: 1, message: "", data: [], runTime: 1, queryCode: QUERY_EXECUTION_OK } } });
    const comp = evalAndReduce(mongo("FIND", { query: "{ owner: {{ ownerId }} }", limit: "{{ pageSize }}" }, "docs_{{ suffix }}"));

    const result = await (comp.getView() as any)({
      queryId: "id-1",
      applicationId: "app-1",
      applicationPath: [],
      args: { $queryName: "q", ownerId: 5, pageSize: 20, suffix: "2024" },
      variables: {},
      timeout: timeoutControl(1000),
    });

    expect(result).toMatchObject({ success: true });
    const params = (api.callsTo("post", EXECUTE_URL)[0].body as any).params as { key: string; value: unknown }[];
    expect(params.map((p) => [p.key.trim(), p.value]).sort()).toEqual([["ownerId", 5], ["pageSize", 20], ["suffix", "2024"]].sort());
  });
});

describe("what makes a MongoDB query write", () => {
  const changeTo = (compType: string) => ({ ...changeValueAction({ compType, comp: {} }, true), path: [] }) as CompAction;

  test.each(Object.keys(FIELDS_OF_COMMAND))("switching to %s is a write only for the commands that change data", (command) => {
    expect(mongo("FIND").isWrite(changeTo(command))).toBe(WRITE_COMMANDS.includes(command));
  });

  test("an action without a value is not a write", () => {
    expect(mongo("FIND").isWrite({ type: "multi", path: [] } as unknown as CompAction)).toBe(false);
  });
});
