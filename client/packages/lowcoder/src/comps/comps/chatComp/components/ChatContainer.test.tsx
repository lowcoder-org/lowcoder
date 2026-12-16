import { screen, waitFor } from "@testing-library/react";
import { PLACEHOLDER, REPLY, eventNames, renderChat, send } from "test/chat/chatContainer.test.helpers";
import { createFakeStorage, deferred, silenceConsole, stubElementScrollTo, textMessage, thread } from "test/chat/chat.test.helpers";
import { trans } from "i18n";

beforeEach(() => {
  silenceConsole("log");
  stubElementScrollTo();
});

describe("[ChatContainer] startup", () => {
  it("shows a loading text until the storage is initialised, then the composer and the welcome message", async () => {
    const storage = createFakeStorage();
    const gate = deferred();
    storage.initialize = () => gate.promise;
    renderChat({ storage });

    expect(screen.getByText("Loading...")).toBeTruthy();
    expect(screen.queryByPlaceholderText(PLACEHOLDER)).toBeNull();

    gate.resolve();
    expect(await screen.findByPlaceholderText(PLACEHOLDER)).toBeTruthy();
    expect(screen.getByText(trans("chat.welcomeMessage"))).toBeTruthy();
    expect(screen.getByText(trans("chat.suggestionChatCapabilities"))).toBeTruthy();
  });

  it("fires componentLoad once and reports an empty conversation", async () => {
    const { onEvent, onConversationUpdate } = renderChat();
    await screen.findByPlaceholderText(PLACEHOLDER);
    expect(eventNames(onEvent).filter((name) => name === "componentLoad")).toHaveLength(1);
    expect(onConversationUpdate).toHaveBeenLastCalledWith([]);
  });

  it("opens the most recently updated stored thread with its messages", async () => {
    const storage = createFakeStorage();
    await storage.saveThread(thread("old", "Old chat", 100));
    await storage.saveThread(thread("recent", "Recent chat", 200));
    await storage.saveMessages([textMessage("o1", "user", "old question")], "old");
    await storage.saveMessages([textMessage("r1", "user", "recent question"), textMessage("r2", "assistant", "recent answer")], "recent");

    renderChat({ storage });

    expect(await screen.findByText("recent answer")).toBeTruthy();
    expect(screen.getByText("recent question")).toBeTruthy();
    expect(screen.queryByText("old question")).toBeNull();
    expect(screen.getAllByText("Old chat").length).toBeGreaterThan(0);
  });
});

describe("[ChatContainer] sending", () => {
  it("creates a thread, names it after the first message, calls the handler with the history and stores both messages", async () => {
    const { storage, sendMessage, onEvent, onMessageUpdate, onConversationUpdate, user } = renderChat();

    await send(user, "ping");

    expect(await screen.findByText(REPLY)).toBeTruthy();
    expect(sendMessage).toHaveBeenCalledTimes(1);
    const [sent, history] = sendMessage.mock.calls[0];
    expect(sent.role).toBe("user");
    expect(sent.content).toEqual([{ type: "text", text: "ping" }]);
    expect(history).toHaveLength(1);
    expect(onMessageUpdate).toHaveBeenCalledWith("ping");
    expect(eventNames(onEvent)).toEqual(expect.arrayContaining(["componentLoad", "threadCreated", "threadUpdated"]));

    const [threadId] = [...storage.messages.keys()];
    expect(storage.messages.get(threadId)!.map((m) => m.role)).toEqual(["user", "assistant"]);
    await waitFor(() => expect([...storage.threads.values()].map((t) => t.title)).toEqual(["ping"]));
    const lastConversation = onConversationUpdate.mock.calls[onConversationUpdate.mock.calls.length - 1][0];
    expect(lastConversation.map((m: any) => m.role)).toEqual(["user", "assistant"]);
  });

  it("shows a generic error message in the thread when the handler fails and keeps the user message", async () => {
    const { storage, user } = renderChat({ reply: async () => Promise.reject(new Error("model down")) });

    await send(user, "ping");

    expect(await screen.findByText(trans("chat.errorUnknown"))).toBeTruthy();
    expect(screen.queryByText(/model down/)).toBeNull();
    const [threadId] = [...storage.messages.keys()];
    expect(storage.messages.get(threadId)!.map((m) => m.role)).toEqual(["user", "assistant"]);
  });

  it("does not send an empty message: the send button stays disabled", async () => {
    const { sendMessage } = renderChat();
    const button = await screen.findByRole("button", { name: trans("automator.chat.sendMessage") });
    expect((button as HTMLButtonElement).disabled).toBe(true);
    expect(sendMessage).not.toHaveBeenCalled();
  });

  it("sends a welcome suggestion straight away", async () => {
    const { sendMessage, user } = renderChat();
    await user.click(await screen.findByText(trans("chat.suggestionChatCapabilities")));
    await waitFor(() => expect(sendMessage).toHaveBeenCalledTimes(1));
    expect(sendMessage.mock.calls[0][0].content).toEqual([{ type: "text", text: trans("chat.suggestionChatCapabilities") }]);
  });
});
