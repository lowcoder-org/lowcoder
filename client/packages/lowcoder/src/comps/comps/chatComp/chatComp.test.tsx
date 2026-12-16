import copy from "copy-to-clipboard";
import { screen, waitFor } from "@testing-library/react";
import { ChatComp, chatChildrenMap } from "./chatComp";
import { EMPTY_APP_DSL, mountAppRoot, renderCompView } from "test/compHarness.test.helpers";
import { JS_CODE_ID } from "constants/datasourceConstants";
import { registerProductionComps, registerRestorerForStorage, silenceConsole, stubElementScrollTo } from "test/chat/chat.test.helpers";
import { stubElementSizes } from "test/browser.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { trans } from "i18n";

jest.mock("copy-to-clipboard");
jest.mock("react-markdown", () => require("test/chat/chat.test.helpers").realReactMarkdown());

// a whole app root with the real query engine renders slowly on a cold cache
const COLD_TEST_TIMEOUT_MS = 20000;
const PLACEHOLDER = "Type here";
const FIXED_DB = "covchat1";

/** An `onEvent` DSL entry: when the event fires its name is copied, so the fired events show in the mocked copy-to-clipboard. */
const recordedEvent = (name: string) => ({ name, handler: { compType: "copyToClipboard", comp: { value: name } } });
const firedEvents = () => (copy as unknown as jest.Mock).mock.calls.map((call) => call[0]);

beforeEach(() => {
  silenceConsole("log");
  stubElementScrollTo();
  registerRestorerForStorage(FIXED_DB);
});

describe("[ChatComp] storage name", () => {
  it("generates a chat#### table name once, stores it in the comp and shows the database name", async () => {
    const rendered = await renderCompView(ChatComp, { placeholder: PLACEHOLDER });
    await screen.findByPlaceholderText(PLACEHOLDER);
    await rendered.settle();

    const internal = (rendered.comp() as any).children._internalDbName.getView();
    expect(internal).toMatch(/^chat\d{4}$/);
    expect((rendered.comp() as any).children.databaseName.getView()).toBe(`ChatDB_${internal}`);
    registerRestorerForStorage(internal);
  });

  it("keeps a persisted table name instead of generating one", async () => {
    const rendered = await renderCompView(ChatComp, { placeholder: PLACEHOLDER, _internalDbName: FIXED_DB });
    await screen.findByPlaceholderText(PLACEHOLDER);
    await rendered.settle();

    expect((rendered.comp() as any).children._internalDbName.getView()).toBe(FIXED_DB);
    expect((rendered.comp() as any).children.databaseName.getView()).toBe(`ChatDB_${FIXED_DB}`);
  });
});

describe("[ChatComp] exposed values and events", () => {
  it("exposes the last message and the history with its system prompt, and fires the chat events", async () => {
    const user = setupUser();
    const rendered = await renderCompView(ChatComp, {
      placeholder: PLACEHOLDER,
      _internalDbName: FIXED_DB,
      systemPrompt: "You are terse.",
      onEvent: [recordedEvent("componentLoad"), recordedEvent("messageSent"), recordedEvent("messageReceived"), recordedEvent("threadCreated")],
    });
    // no query is selected: the handler fails and the thread gets the generic assistant error
    await user.type(await screen.findByPlaceholderText(PLACEHOLDER), "hello there{Enter}");
    await screen.findByText(trans("chat.errorUnknown"));
    await rendered.settle();

    expect(firedEvents()).toEqual(expect.arrayContaining(["componentLoad", "threadCreated", "messageReceived"]));
    const history = (rendered.comp() as any).children.conversationHistory.getView().value;
    expect(history[0]).toMatchObject({ role: "system", content: "You are terse." });
    expect(history.map((m: any) => m.role)).toEqual(["system", "user", "assistant"]);
    expect(history[1].content).toBe("hello there");
    expect(history[2].content).toBe(trans("chat.errorUnknown"));
  });

  it("answers through the selected query of the app and exposes the question as currentMessage", async () => {
    const user = setupUser();
    registerProductionComps("chat");
    stubElementSizes();
    const app = await mountAppRoot({
      ...(EMPTY_APP_DSL as object),
      ui: {
        items: {
          chat1: {
            compType: "chat",
            name: "chat1",
            comp: {
              placeholder: PLACEHOLDER,
              _internalDbName: FIXED_DB,
              systemPrompt: "Be brief.",
              chatQuery: { value: "askModel" },
              onEvent: [recordedEvent("messageSent"), recordedEvent("messageReceived")],
            },
          },
        },
        layout: { chat1: { i: "chat1", x: 0, y: 0, w: 12, h: 30 } },
      },
      queries: [
        {
          id: "q-ask",
          name: "askModel",
          compType: "js",
          datasourceId: JS_CODE_ID,
          comp: { script: "return { role: 'assistant', content: [{ type: 'text', text: 'reply to: ' + prompt.value }] };" },
          triggerType: "manual",
        },
      ],
    } as any);
    app.render();

    await user.type(await screen.findByPlaceholderText(PLACEHOLDER), "hi model{Enter}");

    expect(await screen.findByText("reply to: hi model", undefined, { timeout: 5000 })).toBeTruthy();
    await waitFor(() => expect(firedEvents()).toEqual(expect.arrayContaining(["messageSent", "messageReceived"])));
    const chat = (app.editorState().getUICompByName("chat1") as any).children.comp;
    expect(chat.children.currentMessage.getView().value).toBe("hi model");
    const history = chat.children.conversationHistory.getView().value;
    expect(history.map((m: any) => [m.role, m.content])).toEqual([
      ["system", "Be brief."],
      ["user", "hi model"],
      ["assistant", "reply to: hi model"],
    ]);
  }, COLD_TEST_TIMEOUT_MS);
});

describe("[ChatComp] definition", () => {
  it("is auto-height aware: autoHeight() follows the autoHeight control", async () => {
    const auto = await renderCompView(ChatComp, { placeholder: PLACEHOLDER, _internalDbName: FIXED_DB, autoHeight: "auto" });
    expect((auto.comp() as any).autoHeight()).toBe(true);
    auto.unmount();
    const fixed = await renderCompView(ChatComp, { placeholder: PLACEHOLDER, _internalDbName: FIXED_DB, autoHeight: "fixed" });
    expect((fixed.comp() as any).autoHeight()).toBe(false);
  });

  it("registers the six chat events with these ids on the onEvent control", async () => {
    const rendered = await renderCompView(ChatComp, { placeholder: PLACEHOLDER, _internalDbName: FIXED_DB });
    const registered = (rendered.comp() as any).children.onEvent.getEventNames().map((event: { value: string }) => event.value);
    expect(registered).toEqual([
      "componentLoad",
      "messageSent",
      "messageReceived",
      "threadCreated",
      "threadUpdated",
      "threadDeleted",
    ]);
    expect(Object.keys(chatChildrenMap)).toEqual(expect.arrayContaining(["chatQuery", "systemPrompt", "leftPanelWidth", "onEvent", "currentMessage", "conversationHistory"]));
  });

  it("starts with a left panel width of 250px", async () => {
    const rendered = await renderCompView(ChatComp, { placeholder: PLACEHOLDER, _internalDbName: FIXED_DB });
    expect((rendered.comp() as any).children.leftPanelWidth.getView()).toBe("250px");
  });
});
