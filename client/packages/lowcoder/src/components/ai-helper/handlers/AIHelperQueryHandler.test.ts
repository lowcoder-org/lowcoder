import { AIHelperQueryHandler } from "./AIHelperQueryHandler";
import { createQueryDispatch, textMessage } from "test/chat/chat.test.helpers";
import { CompActionTypes } from "lowcoder-core";
import { AI_HELPER_APPLY_TOOL } from "../types";

const QUERY = "helperQuery";
const TARGET = { id: "t", kind: "sql" as const, datasourceId: "ds", queryType: "postgres" };
const REPLY = { role: "assistant", content: [{ type: "text", text: "SELECT 1" }] };

describe("[AIHelperQueryHandler] sendMessage", () => {
  it("routes the helper payload (system message, history, tools, target with schema) to the named query", async () => {
    const { dispatch, actions } = createQueryDispatch(() => REPLY);
    const handler = new AIHelperQueryHandler({
      helperQueryName: QUERY,
      dispatch,
      getDatasourceStructures: () => ({ ds: [{ name: "users", columns: [{ name: "id", type: "int" }] }] }),
      target: TARGET,
    });

    const reply = await handler.sendMessage([textMessage("u", "user", "list users"), textMessage("a", "assistant", "which?")]);

    expect(actions[0].type).toBe(CompActionTypes.ROUTE_BY_NAME);
    expect(actions[0].name).toBe(QUERY);
    const ai = actions[0].action.args.ai.value;
    expect(ai.mode).toBe("helper");
    expect(ai.messages.map((m: any) => m.role)).toEqual(["system", "user", "assistant"]);
    expect(ai.messages[0].content).toContain(AI_HELPER_APPLY_TOOL);
    expect(ai.messages[1].content).toBe("list users");
    expect(ai.tools[0].function.name).toBe(AI_HELPER_APPLY_TOOL);
    expect(ai.target.datasourceSchema).toEqual({ users: "table", "users.id": "int" });
    expect(ai.target.datasourceType).toBe("postgres");
    expect(reply.content).toEqual([{ type: "text", text: "SELECT 1" }]);
  });

  it("reads the datasource structures at send time", async () => {
    const { dispatch } = createQueryDispatch(() => REPLY);
    const getDatasourceStructures = jest.fn(() => undefined);
    await new AIHelperQueryHandler({ helperQueryName: QUERY, dispatch, getDatasourceStructures, target: TARGET }).sendMessage([]);
    expect(getDatasourceStructures).toHaveBeenCalledTimes(1);
  });

  it("rejects without a selected query and without a dispatch, before dispatching anything", async () => {
    const { dispatch, actions } = createQueryDispatch(() => REPLY);
    const base = { getDatasourceStructures: () => undefined, target: TARGET };
    await expect(new AIHelperQueryHandler({ ...base, helperQueryName: "", dispatch }).sendMessage([])).rejects.toThrow(
      "Select an AI query before sending a message"
    );
    await expect(new AIHelperQueryHandler({ ...base, helperQueryName: QUERY, dispatch: undefined }).sendMessage([])).rejects.toThrow(
      "AI Helper dispatch is unavailable"
    );
    expect(actions).toHaveLength(0);
  });

  it("propagates a query failure and rejects a non-assistant answer", async () => {
    const base = { helperQueryName: QUERY, getDatasourceStructures: () => undefined, target: TARGET };
    const failing = createQueryDispatch(() => Promise.reject(new Error("model offline")));
    await expect(new AIHelperQueryHandler({ ...base, dispatch: failing.dispatch }).sendMessage([])).rejects.toThrow("model offline");

    const wrongRole = createQueryDispatch(() => ({ role: "user", content: "echo" }));
    await expect(new AIHelperQueryHandler({ ...base, dispatch: wrongRole.dispatch }).sendMessage([])).rejects.toThrow(
      "Query must return an assistant message"
    );
  });
});
