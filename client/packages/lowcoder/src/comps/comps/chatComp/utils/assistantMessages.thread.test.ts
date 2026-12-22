import {
  createUserMessage,
  generateMessageId,
  generateThreadTitle,
  getAutomatorActionsFromMessage,
  getTextFromAppendMessage,
  getTextFromThreadContent,
  maybeUpdateInitialThreadTitle,
  shouldGenerateThreadTitle,
  toAssistantMessage,
  toChatMessage,
  toExternalThreadData,
} from "./assistantMessages";
import { textMessage } from "test/chat/chat.test.helpers";
import { trans } from "i18n";

const DEFAULT_TITLE = trans("chat.newChatTitle");

describe("[assistantMessages] text extraction", () => {
  it("returns a string content unchanged and joins only text parts with newlines", () => {
    expect(getTextFromThreadContent("plain")).toBe("plain");
    expect(
      getTextFromThreadContent([
        { type: "text", text: "one" },
        { type: "image", image: "data:x" },
        { type: "text", text: "two" },
      ] as any)
    ).toBe("one\ntwo");
    expect(getTextFromThreadContent([])).toBe("");
  });

  it("takes the first text part of an appended message, trimmed, or an empty string", () => {
    expect(getTextFromAppendMessage({ content: [{ type: "text", text: "  hi  " }] } as any)).toBe("hi");
    expect(getTextFromAppendMessage({ content: [{ type: "image", image: "x" }] } as any)).toBe("");
  });
});

describe("[assistantMessages] thread titles", () => {
  it("keeps short text, collapses whitespace and returns an empty title for blank text", () => {
    expect(generateThreadTitle(textMessage("m", "user", "  hello \n  world  "))).toBe("hello world");
    expect(generateThreadTitle(textMessage("m", "user", "   "))).toBe("");
  });

  it("clips text longer than 50 characters, drops the word cut by the limit and appends an ellipsis", () => {
    const text = "alpha beta gamma delta epsilon zeta eta theta iota kappa lambda";
    const title = generateThreadTitle(textMessage("m", "user", text));
    expect(title).toBe("alpha beta gamma delta epsilon zeta eta theta...");
    expect(title.length).toBeLessThanOrEqual(53) /* 50 characters plus the three dots */;
  });

  it("hard-cuts at 50 characters when the first 50 contain no space", () => {
    const text = "x".repeat(80);
    expect(generateThreadTitle(textMessage("m", "user", text))).toBe(`${"x".repeat(50)}...`);
  });

  it("accepts exactly 50 characters without an ellipsis", () => {
    const text = "y".repeat(50);
    expect(generateThreadTitle(textMessage("m", "user", text))).toBe(text);
  });

  it.each([
    [undefined, 0, true],
    ["", 0, true],
    [`  ${DEFAULT_TITLE} `, 0, true],
    ["Custom", 0, false],
    [DEFAULT_TITLE, 1, false],
  ])("shouldGenerateThreadTitle(%j, count %i) is %s", (existing, count, expected) => {
    expect(shouldGenerateThreadTitle(existing as any, DEFAULT_TITLE, count)).toBe(expected);
  });

  it("maybeUpdateInitialThreadTitle renames a default-titled empty thread once and reports it", async () => {
    const updateThread = jest.fn(async () => undefined);
    const message = textMessage("m", "user", "Build a CRM");
    const changed = await maybeUpdateInitialThreadTitle(message, [{ threadId: "t", title: DEFAULT_TITLE }], "t", 0, updateThread);
    expect(changed).toBe(true);
    expect(updateThread).toHaveBeenCalledWith("t", { title: "Build a CRM" });
  });

  it("maybeUpdateInitialThreadTitle leaves custom titles, non-empty threads and blank messages alone", async () => {
    const updateThread = jest.fn(async () => undefined);
    const list = [{ threadId: "t", title: DEFAULT_TITLE }];
    expect(await maybeUpdateInitialThreadTitle(textMessage("m", "user", "x"), [{ threadId: "t", title: "Mine" }], "t", 0, updateThread)).toBe(false);
    expect(await maybeUpdateInitialThreadTitle(textMessage("m", "user", "x"), list, "t", 2, updateThread)).toBe(false);
    expect(await maybeUpdateInitialThreadTitle(textMessage("m", "user", "  "), list, "t", 0, updateThread)).toBe(false);
    expect(await maybeUpdateInitialThreadTitle(textMessage("m", "user", DEFAULT_TITLE), [], "t", 0, updateThread)).toBe(true);
    updateThread.mockClear();
    // a title equal to the existing one is no change (thread unknown to the list: existing title undefined)
    expect(await maybeUpdateInitialThreadTitle(textMessage("m", "user", "x"), [{ threadId: "t", title: "" }], "t", 0, updateThread)).toBe(true);
    expect(updateThread).toHaveBeenCalledTimes(1);
  });

  it("toExternalThreadData exposes id, regular status and title", () => {
    expect(toExternalThreadData({ threadId: "t1", title: "Hello" })).toEqual({ id: "t1", status: "regular", title: "Hello" });
  });
});

describe("[assistantMessages] message construction", () => {
  it("generateMessageId returns distinct non-empty ids", () => {
    const ids = new Set(Array.from({ length: 20 }, generateMessageId));
    expect(ids.size).toBeGreaterThan(1);
    ids.forEach((id) => expect(id.length).toBeGreaterThan(0));
  });

  it("createUserMessage builds a text part, no attachments key without attachments, and keeps given ones", () => {
    const plain = createUserMessage("hello");
    expect(plain.role).toBe("user");
    expect(plain.content).toEqual([{ type: "text", text: "hello" }]);
    expect("attachments" in plain).toBe(false);

    const attachment = { id: "a", type: "file", name: "n", contentType: "text/plain", content: [], status: { type: "complete" } } as any;
    const withFile = createUserMessage("", [attachment]);
    expect(withFile.content).toEqual([]);
    expect(withFile.attachments).toEqual([attachment]);
  });

  it("toChatMessage wraps string content, generates a missing id and date, and refuses system messages", () => {
    const converted = toChatMessage({ role: "user", content: "raw" } as any);
    expect(converted.content).toEqual([{ type: "text", text: "raw" }]);
    expect(converted.id.length).toBeGreaterThan(0);
    expect(converted.createdAt).toBeInstanceOf(Date);

    const date = new Date(42);
    const kept = toChatMessage({ id: "keep", role: "assistant", content: [{ type: "text", text: "a" }], createdAt: date } as any);
    expect(kept.id).toBe("keep");
    expect(kept.createdAt).toBe(date);

    expect(() => toChatMessage({ role: "system", content: "s" } as any)).toThrow("System messages are not stored in chat threads");
  });

  it("toAssistantMessage accepts assistant messages only", () => {
    expect(toAssistantMessage({ role: "assistant", content: "ok" } as any).role).toBe("assistant");
    expect(() => toAssistantMessage({ role: "user", content: "no" } as any)).toThrow("Query must return an assistant message");
  });
});

describe("[assistantMessages] getAutomatorActionsFromMessage", () => {
  const toolMessage = (toolName: string, args: unknown) =>
    ({ ...textMessage("a", "assistant", ""), content: [{ type: "tool-call", toolCallId: "c", toolName, args }] }) as any;

  it("returns the actions array of the execute_automator_actions tool call", () => {
    const actions = [{ action: "place_component" }];
    expect(getAutomatorActionsFromMessage(toolMessage("execute_automator_actions", { actions }))).toEqual(actions);
  });

  it("returns an empty list for other tools, missing args and non-array actions", () => {
    expect(getAutomatorActionsFromMessage(toolMessage("other_tool", { actions: [1] }))).toEqual([]);
    expect(getAutomatorActionsFromMessage(toolMessage("execute_automator_actions", undefined))).toEqual([]);
    expect(getAutomatorActionsFromMessage(toolMessage("execute_automator_actions", { actions: "nope" }))).toEqual([]);
    expect(getAutomatorActionsFromMessage(textMessage("a", "assistant", "text"))).toEqual([]);
  });
});
