import { AIAssistantQueryHandler, QueryHandler, createMessageHandler } from "./messageHandlers";
import { createQueryDispatch, registerAiRobotStore, silenceConsole, textMessage } from "test/chat/chat.test.helpers";
import { CompActionTypes } from "lowcoder-core";
import { trans } from "i18n";

const QUERY_NAME = "askModel";
const ASSISTANT_REPLY = { role: "assistant", content: [{ type: "text", text: "pong" }] };
const USER = textMessage("u1", "user", "ping");

beforeEach(() => {
  silenceConsole("log");
});

describe("[QueryHandler] sendMessage", () => {
  it("routes an executeQuery action to the named query with prompt, message and history including the system prompt", async () => {
    const { dispatch, actions } = createQueryDispatch(() => ASSISTANT_REPLY);
    const handler = new QueryHandler({ chatQuery: QUERY_NAME, dispatch, systemPrompt: "be brief" });

    const reply = await handler.sendMessage(USER, [USER]);

    expect(actions).toHaveLength(1);
    expect(actions[0].type).toBe(CompActionTypes.ROUTE_BY_NAME);
    expect(actions[0].name).toBe(QUERY_NAME);
    expect(actions[0].action.type).toBe(CompActionTypes.EXECUTE_QUERY);
    const args = actions[0].action.args;
    expect(args.prompt.value).toBe("ping");
    expect(args.message.value).toBe(USER);
    expect(args.conversationHistory.value.map((m: any) => [m.role, m.content])).toEqual([
      ["system", "be brief"],
      ["user", "ping"],
    ]);
    expect(reply.role).toBe("assistant");
    expect(reply.content).toEqual([{ type: "text", text: "pong" }]);
  });

  it("uses an empty system prompt when none is configured", async () => {
    const { dispatch, actions } = createQueryDispatch(() => ASSISTANT_REPLY);
    await new QueryHandler({ chatQuery: QUERY_NAME, dispatch }).sendMessage(USER, []);
    expect(actions[0].action.args.conversationHistory.value[0]).toMatchObject({ role: "system", content: "" });
  });

  it("refuses to send without a selected query and does not dispatch", async () => {
    const { dispatch, actions } = createQueryDispatch(() => ASSISTANT_REPLY);
    await expect(new QueryHandler({ chatQuery: "", dispatch }).sendMessage(USER, [])).rejects.toThrow(
      "Select a query before sending a message"
    );
    expect(actions).toHaveLength(0);
  });

  it("refuses to send without a dispatch function", async () => {
    await expect(new QueryHandler({ chatQuery: QUERY_NAME, dispatch: undefined }).sendMessage(USER, [])).rejects.toThrow(
      "Query dispatch is unavailable"
    );
  });

  it("rewraps a failing query with its own message, or a default one when it has none", async () => {
    const failing = createQueryDispatch(() => Promise.reject(new Error("quota exceeded")));
    await expect(new QueryHandler({ chatQuery: QUERY_NAME, dispatch: failing.dispatch }).sendMessage(USER, [])).rejects.toThrow(
      "quota exceeded"
    );

    const silent = createQueryDispatch(() => Promise.reject({}));
    await expect(new QueryHandler({ chatQuery: QUERY_NAME, dispatch: silent.dispatch }).sendMessage(USER, [])).rejects.toThrow(
      "Query execution failed"
    );
  });

  it("rejects a query result that is not an assistant message", async () => {
    const { dispatch } = createQueryDispatch(() => ({ role: "user", content: "echo" }));
    await expect(new QueryHandler({ chatQuery: QUERY_NAME, dispatch }).sendMessage(USER, [])).rejects.toThrow(
      "Query must return an assistant message"
    );
  });
});

describe("[createMessageHandler]", () => {
  it("builds a QueryHandler for the query type and rejects unknown types", () => {
    expect(createMessageHandler("query", { chatQuery: QUERY_NAME, dispatch: jest.fn() })).toBeInstanceOf(QueryHandler);
    expect(() => createMessageHandler("stream" as any, { chatQuery: QUERY_NAME, dispatch: jest.fn() })).toThrow(
      "Unknown message handler type: stream"
    );
  });
});

describe("[AIAssistantQueryHandler] sendMessage", () => {
  const history = [textMessage("h1", "user", "build a form"), textMessage("h2", "assistant", "ok")];

  it("sends the automator payload (system message, history, tools) to the selected query and returns the reply", async () => {
    registerAiRobotStore();
    const { dispatch, actions } = createQueryDispatch(() => ASSISTANT_REPLY);
    const getEditorState = jest.fn(() => null);
    const handler = new AIAssistantQueryHandler({ chatQuery: QUERY_NAME, dispatch, getEditorState });

    const reply = await handler.sendMessage(USER, "thread-1", history);

    expect(getEditorState).toHaveBeenCalledTimes(1);
    expect(actions[0].name).toBe(QUERY_NAME);
    const ai = actions[0].action.args.ai.value;
    expect(ai.mode).toBe("automator");
    expect(ai.messages[0].role).toBe("system");
    expect(ai.messages.slice(1)).toEqual([
      { role: "user", content: "build a form" },
      { role: "assistant", content: "ok" },
    ]);
    expect(ai.tools.length).toBeGreaterThan(0);
    expect(reply.content).toEqual([{ type: "text", text: "pong" }]);
  });

  it.each([
    ["no query selected", { chatQuery: "" }, "automator.chat.selectQuery"],
    ["no dispatch", { dispatch: undefined }, "automator.chat.dispatchUnavailable"],
    ["no editor state accessor", { getEditorState: undefined }, "automator.chat.editorUnavailable"],
  ])("fails with a specific message when %s", async (_name, override, key) => {
    registerAiRobotStore();
    const { dispatch, actions } = createQueryDispatch(() => ASSISTANT_REPLY);
    const handler = new AIAssistantQueryHandler({
      chatQuery: QUERY_NAME,
      dispatch,
      getEditorState: () => null,
      ...override,
    });
    await expect(handler.sendMessage(USER, undefined, history)).rejects.toThrow(trans(key as any));
    expect(actions).toHaveLength(0);
  });

  it("does not dispatch when the workspace has no AI robot subscription", async () => {
    const { revokeAccess } = registerAiRobotStore();
    revokeAccess();
    const { dispatch, actions } = createQueryDispatch(() => ASSISTANT_REPLY);
    await expect(
      new AIAssistantQueryHandler({ chatQuery: QUERY_NAME, dispatch, getEditorState: () => null }).sendMessage(USER, undefined, [])
    ).rejects.toThrow(trans("automator.chat.accessRequired"));
    expect(actions).toHaveLength(0);
  });

  it("drops the reply when access is revoked while the query was running", async () => {
    const { revokeAccess } = registerAiRobotStore();
    const { dispatch } = createQueryDispatch(() => {
      revokeAccess();
      return ASSISTANT_REPLY;
    });
    await expect(
      new AIAssistantQueryHandler({ chatQuery: QUERY_NAME, dispatch, getEditorState: () => null }).sendMessage(USER, undefined, [])
    ).rejects.toThrow(trans("automator.chat.accessRequired"));
  });

  it("falls back to the translated failure text when the query rejects without a message", async () => {
    registerAiRobotStore();
    const { dispatch } = createQueryDispatch(() => Promise.reject({}));
    await expect(
      new AIAssistantQueryHandler({ chatQuery: QUERY_NAME, dispatch, getEditorState: () => null }).sendMessage(USER, undefined, [])
    ).rejects.toThrow(trans("automator.chat.queryFailed"));
  });
});
