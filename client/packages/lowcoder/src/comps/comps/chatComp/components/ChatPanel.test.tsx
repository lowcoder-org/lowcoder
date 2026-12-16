import { render, screen, waitFor } from "@testing-library/react";
import { EditorContext } from "comps/editorState";
import { ChatPanel } from "./ChatPanel";
import { createChatStorage } from "../utils/storageFactory";
import {
  createQueryDispatch,
  registerAiRobotStore,
  silenceConsole,
  stubElementScrollTo,
  registerRestorerForStorage,
} from "test/chat/chat.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { trans } from "i18n";

jest.mock("react-markdown", () => require("test/chat/chat.test.helpers").realReactMarkdown());

const PLACEHOLDER = trans("automator.studio.placeholder");
const CHAT_QUERY = "automatorModel";

let tableCounter = 0;
const nextTable = () => `cov_panel_${tableCounter++}`;

const fakeEditorState = (dispatch: (action: any) => void) =>
  ({ rootComp: { dispatch, preloadId: "app-panel-1" }, getQueriesComp: () => ({ getView: () => [] }) }) as any;

beforeEach(() => {
  silenceConsole("log");
  stubElementScrollTo();
  registerAiRobotStore();
});

describe("[ChatPanel]", () => {
  it("sends the question through the editor's dispatch to the selected query as an automator request", async () => {
    const tableName = nextTable();
    registerRestorerForStorage(tableName);
    const { dispatch, actions } = createQueryDispatch(() => ({ role: "assistant", content: [{ type: "text", text: "panel answer" }] }));
    const user = setupUser();
    render(
      <EditorContext.Provider value={fakeEditorState(dispatch)}>
        <ChatPanel tableName={tableName} chatQuery={CHAT_QUERY} />
      </EditorContext.Provider>
    );

    await user.type(await screen.findByPlaceholderText(PLACEHOLDER), "add a button{Enter}");

    expect(await screen.findByText("panel answer")).toBeTruthy();
    expect(actions[0].name).toBe(CHAT_QUERY);
    const ai = actions[0].action.args.ai.value;
    expect(ai.mode).toBe("automator");
    expect(ai.messages[ai.messages.length - 1]).toEqual({ role: "user", content: "add a button" });
    expect(ai.tools.length).toBeGreaterThan(0);
  });

  it("keeps the conversation in the table-named browser database, so a new mount shows it again", async () => {
    const tableName = nextTable();
    registerRestorerForStorage(tableName);
    const { dispatch } = createQueryDispatch(() => ({ role: "assistant", content: [{ type: "text", text: "remembered answer" }] }));
    const user = setupUser();
    const first = render(
      <EditorContext.Provider value={fakeEditorState(dispatch)}>
        <ChatPanel tableName={tableName} chatQuery={CHAT_QUERY} />
      </EditorContext.Provider>
    );
    await user.type(await screen.findByPlaceholderText(PLACEHOLDER), "remember me{Enter}");
    await screen.findByText("remembered answer");
    await waitFor(async () => {
      const [stored] = await createChatStorage(tableName).getAllThreads();
      expect(stored).toBeTruthy();
      expect((await createChatStorage(tableName).getMessages(stored.threadId)).length).toBe(2);
    });
    first.unmount();

    render(
      <EditorContext.Provider value={fakeEditorState(dispatch)}>
        <ChatPanel tableName={tableName} chatQuery={CHAT_QUERY} />
      </EditorContext.Provider>
    );
    expect(await screen.findByText("remembered answer")).toBeTruthy();
    expect(screen.getByText("remember me")).toBeTruthy();
  });

  it("without a selected query the send fails with the 'select a query' text in the answer", async () => {
    const tableName = nextTable();
    registerRestorerForStorage(tableName);
    const { dispatch, actions } = createQueryDispatch(() => ({ role: "assistant", content: [] }));
    const user = setupUser();
    render(
      <EditorContext.Provider value={fakeEditorState(dispatch)}>
        <ChatPanel tableName={tableName} chatQuery="" />
      </EditorContext.Provider>
    );
    await user.type(await screen.findByPlaceholderText(PLACEHOLDER), "hello{Enter}");
    expect(await screen.findByText(trans("automator.chat.selectQuery"))).toBeTruthy();
    expect(actions).toHaveLength(0);
  });

  it("without an editor state the dispatch is unavailable and the answer says so", async () => {
    const tableName = nextTable();
    registerRestorerForStorage(tableName);
    const user = setupUser();
    render(
      <EditorContext.Provider value={undefined as any}>
        <ChatPanel tableName={tableName} chatQuery={CHAT_QUERY} />
      </EditorContext.Provider>
    );
    await waitFor(() => expect(screen.queryByText(trans("automator.chat.loading"))).toBeNull());
    await user.type(await screen.findByPlaceholderText(PLACEHOLDER), "hello{Enter}");
    expect(await screen.findByText(trans("automator.chat.dispatchUnavailable"))).toBeTruthy();
  });
});
