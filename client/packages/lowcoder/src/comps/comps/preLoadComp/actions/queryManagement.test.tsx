import { MountedAppRoot } from "test/compHarness.test.helpers";
import { deleteQueryAction } from "./queryManagement";
import { APP_DSL, executeParams, mountEditor, spyOnMessages, MessageSpies } from "../preLoadFixtures.test.helpers";

const mockInstanceSuccess = jest.fn();
// the toast of a deleted query goes through the global message instance of lowcoder-design, which is only set up by the app shell
jest.mock("lowcoder-design/src/components/GlobalInstances", () => ({
  messageInstance: { success: (...args: unknown[]) => mockInstanceSuccess(...args) },
}));

const FIRST = "loadUsers";
const SECOND = "loadOrders";
const THIRD = "loadItems";

let messages: MessageSpies;
let app: MountedAppRoot;

const jsQuery = (id: string, name: string) => ({
  id,
  name,
  datasourceId: "#JS_CODE",
  compType: "js",
  triggerType: "manual",
  comp: { script: "return 1" },
  onEvent: [],
  variables: [],
});

const queryNames = () => app.editorState().getQueriesComp().getView().map((query: any) => query.children.name.getView());

beforeEach(async () => {
  messages = spyOnMessages();
  app = await mountEditor({ ...APP_DSL, queries: [jsQuery("q1", FIRST), jsQuery("q2", SECOND), jsQuery("q3", THIRD)] });
});

describe("deleteQueryAction", () => {
  const remove = (overrides: Record<string, unknown>) => executeParams(app.editorState(), overrides);

  it("is the 'delete-query' action and needs no input", () => {
    expect(deleteQueryAction).toMatchObject({ key: "delete-query", requiresInput: false });
  });

  it("deletes the query named in the payload and leaves the others", async () => {
    await deleteQueryAction.execute(remove({ actionPayload: { query_name: SECOND } }));
    expect(queryNames()).toEqual([FIRST, THIRD]);
    expect(mockInstanceSuccess).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["payload query_name", { actionPayload: { query_name: FIRST, queryName: SECOND, action_parameters: { query_name: THIRD } }, selectedEditorComponent: SECOND, actionValue: THIRD }, FIRST],
    ["payload queryName", { actionPayload: { queryName: SECOND, action_parameters: { query_name: THIRD } }, selectedEditorComponent: FIRST, actionValue: FIRST }, SECOND],
    ["action_parameters.query_name", { actionPayload: { action_parameters: { query_name: THIRD, queryName: FIRST } }, selectedEditorComponent: FIRST, actionValue: FIRST }, THIRD],
    ["action_parameters.queryName", { actionPayload: { action_parameters: { queryName: SECOND } }, selectedEditorComponent: FIRST, actionValue: FIRST }, SECOND],
    ["the selected editor component", { actionPayload: {}, selectedEditorComponent: THIRD, actionValue: FIRST }, THIRD],
    ["the action value", { actionPayload: undefined, actionValue: SECOND }, SECOND],
  ])("takes the query name from the first of its sources that is set: %s", async (_label, overrides, expectedName) => {
    await deleteQueryAction.execute(remove(overrides));
    expect(queryNames()).not.toContain(expectedName);
    expect(queryNames()).toHaveLength(2);
  });

  it("reports a missing editor state", async () => {
    const params = executeParams(undefined, { actionPayload: { query_name: FIRST } });
    await deleteQueryAction.execute(params);
    expect(params.onError).toHaveBeenCalledWith("Editor state is required");
    expect(messages.error).toHaveBeenCalledWith("Editor state is required");
  });

  it("reports a missing query name", async () => {
    const params = remove({ actionPayload: {} });
    await deleteQueryAction.execute(params);
    expect(params.onError).toHaveBeenCalledWith("Query name is required");
    expect(queryNames()).toHaveLength(3);
  });

  const editorStates: Array<[string, (app: MountedAppRoot) => any]> = [
    ["an unknown query", (app) => app.editorState()],
    ["an editor state without queries", () => ({ getQueriesComp: () => undefined })],
  ];
  it.each(editorStates)("reports %s", async (_label, makeState) => {
    const params = executeParams(makeState(app), { actionPayload: { query_name: "ghost" } });
    await deleteQueryAction.execute(params);
    expect(params.onError).toHaveBeenCalledWith('Query "ghost" not found');
    expect(queryNames()).toHaveLength(3);
  });
});
