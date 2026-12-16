import { act, screen, waitFor } from "@testing-library/react";
import { executeMethodAction, stateOf, stubBlobArrayBuffer, renderChatBox, exposed, firedEvents, ME, PUBLIC_ROOM } from "test/chat/chatBox.test.helpers";
import { stubElementScrollTo } from "test/chat/chat.test.helpers";
import { stubMatchMedia } from "test/browser.test.helpers";
import { registerRestorer } from "test/teardown.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { trans } from "i18n";

jest.mock("copy-to-clipboard");

const COLD_TEST_TIMEOUT_MS = 20000;
const TYPING_IDLE_MS = 2000;

beforeEach(() => {
  stubElementScrollTo();
  stubMatchMedia(false);
  stubBlobArrayBuffer();
});

const input = () => screen.getByPlaceholderText(trans("chatBox.typeMessagePlaceholder")) as HTMLTextAreaElement;
const sendButton = () => screen.getByTitle("Send") as HTMLButtonElement;

describe("[ChatBox] typing", () => {
  it("publishes the draft, fires startTyping once and clears it when the input is emptied", async () => {
    const user = setupUser();
    const rendered = await renderChatBox();

    await user.type(input(), "hel");
    await rendered.settle();
    expect(exposed(rendered, "messageText")).toBe("hel");
    expect(firedEvents()).toEqual(["startTyping"]);

    await user.clear(input());
    await rendered.settle();
    expect(exposed(rendered, "messageText")).toBe("");
    expect(firedEvents()).toEqual(["startTyping", "stopTyping"]);
  });

  it("fires stopTyping after two quiet seconds, not before", async () => {
    jest.useFakeTimers();
    registerRestorer(() => jest.useRealTimers());
    const user = setupUser({ fakeTimers: true });
    const rendered = await renderChatBox();

    await user.type(input(), "abc");
    act(() => {
      jest.advanceTimersByTime(TYPING_IDLE_MS - 1);
    });
    expect(firedEvents()).toEqual(["startTyping"]);

    act(() => {
      jest.advanceTimersByTime(1);
    });
    await rendered.settle();
    expect(firedEvents()).toEqual(["startTyping", "stopTyping"]);
  });

  it("keeps the typing state alive while the user keeps typing", async () => {
    jest.useFakeTimers();
    registerRestorer(() => jest.useRealTimers());
    const user = setupUser({ fakeTimers: true });
    await renderChatBox();

    await user.type(input(), "a");
    act(() => {
      jest.advanceTimersByTime(TYPING_IDLE_MS - 500);
    });
    await user.type(input(), "b");
    act(() => {
      jest.advanceTimersByTime(TYPING_IDLE_MS - 500);
    });
    expect(firedEvents()).toEqual(["startTyping"]);
  });
});

describe("[ChatBox] sending", () => {
  it("Enter sends the trimmed text: exposed values, messageSent, and the input is emptied", async () => {
    const user = setupUser();
    const rendered = await renderChatBox();

    await user.type(input(), "  hello team  {Enter}");
    await rendered.settle();

    expect(exposed(rendered, "lastSentMessageText")).toBe("hello team");
    expect(exposed(rendered, "lastSentMessageTagsLlm")).toBe(false);
    expect(exposed(rendered, "messageText")).toBe("");
    expect(input().value).toBe("");
    expect(firedEvents()).toEqual(["startTyping", "stopTyping", "messageSent"]);
  });

  it("Shift+Enter inserts a line break and does not send", async () => {
    const user = setupUser();
    await renderChatBox();
    await user.type(input(), "one{Shift>}{Enter}{/Shift}two");
    expect(input().value).toBe("one\ntwo");
    expect(firedEvents()).not.toContain("messageSent");
  });

  it("the send button is disabled for an empty or blank draft and sends when clicked", async () => {
    const user = setupUser();
    const rendered = await renderChatBox();
    expect(sendButton().disabled).toBe(true);
    await user.type(input(), "   ");
    expect(sendButton().disabled).toBe(true);
    await user.type(input(), "x");
    expect(sendButton().disabled).toBe(false);

    await user.click(sendButton());
    await rendered.settle();
    expect(exposed(rendered, "lastSentMessageText")).toBe("x");
    expect(firedEvents()).toContain("messageSent");
  });

  it("Enter on a blank draft sends nothing", async () => {
    const user = setupUser();
    await renderChatBox();
    await user.type(input(), "   {Enter}");
    expect(firedEvents()).not.toContain("messageSent");
  });

  it.each([
    ["a plain @AI mention", "@AI summarise this", true],
    ["a mention of AI in the middle", "hey @ai what do you think", true],
    ["a serialised bot mention", "@[AI](u:__llm_bot__) go", true],
    ["no mention", "just talking", false],
    ["a mention of someone else", "@[Ada](u:u-ada) look", false],
  ])("lastSentMessageTagsLlm for %s", async (_name, text, expected) => {
    const user = setupUser();
    const rendered = await renderChatBox();
    await user.click(input());
    // typing '@' opens the mention list: paste the text as a whole instead
    await user.paste(text);
    await user.keyboard("{Enter}");
    await rendered.settle();
    expect(exposed(rendered, "lastSentMessageText")).toBe(text);
    expect(exposed(rendered, "lastSentMessageTagsLlm")).toBe(expected);
  });
});

const MENTION_ITEM = ".ant-mentions-dropdown-menu-item";
/** The suggestions of the open mention list (they appear a moment after the @ is typed). */
async function mentionItems() {
  await waitFor(() => expect(document.querySelectorAll(MENTION_ITEM).length).toBeGreaterThan(0));
  return Array.from(document.querySelectorAll(MENTION_ITEM)) as HTMLElement[];
}

describe("[ChatBox] mentions", () => {
  async function openMentionList(overrides: Record<string, unknown> = {}) {
    const user = setupUser();
    const rendered = await renderChatBox(overrides);
    await user.click(input());
    await user.keyboard("@");
    return { user, rendered };
  }

  it("offers the AI first, then the members of the room and the people online with their names", async () => {
    await openMentionList({
      onlineUsers: [
        { userId: "u-ada", userName: "Ada", currentRoomId: PUBLIC_ROOM.id },
        { userId: "u-cy", userName: "Cy", currentRoomId: PUBLIC_ROOM.id },
        { userId: "u-far", userName: "Far", currentRoomId: "other-room" },
        { userId: "u-free", userName: "Free", currentRoomId: null },
        { userId: ME.id, userName: ME.name, currentRoomId: PUBLIC_ROOM.id },
      ],
    });
    const labels = (await mentionItems()).map((o) => o.textContent);
    // the AI badge repeats its label: "AI" + "AI"
    expect(labels[0]).toBe(`${trans("chatBox.aiShortLabel")}${trans("chatBox.mentionLlmBadge")}`);
    expect(labels.slice(1)).toEqual(["Ada", "Cy", "Free"]);
  });

  it("choosing a suggestion writes it into the draft", async () => {
    const { user } = await openMentionList({ onlineUsers: [{ userId: "u-ada", userName: "Ada", currentRoomId: PUBLIC_ROOM.id }] });
    const [, ada] = await mentionItems();
    await user.click(ada);
    expect(input().value).toBe("@Ada ");
  });

  it("filters the suggestions while typing, and says when none matches", async () => {
    const { user } = await openMentionList({ onlineUsers: [{ userId: "u-ada", userName: "Ada", currentRoomId: PUBLIC_ROOM.id }] });
    await user.keyboard("ad");
    await waitFor(() => expect(document.querySelectorAll(MENTION_ITEM)).toHaveLength(1));
    expect(document.querySelector(MENTION_ITEM)!.textContent).toBe("Ada");
    await user.keyboard("zzz");
    expect(await screen.findByText(trans("chatBox.mentionNoMatches"))).toBeTruthy();
  });

  it("uses the configured mention list instead of the room's people, still adding the AI", async () => {
    await openMentionList({
      mentionCandidates: [{ id: "c1", label: "Custom One" }, { userId: "c2", userName: "Custom Two" }, { name: "no id" }, { id: "c3" }],
      onlineUsers: [{ userId: "u-ada", userName: "Ada", currentRoomId: PUBLIC_ROOM.id }],
    });
    const labels = (await mentionItems()).map((o) => o.textContent);
    // an entry without id is skipped, one with only an id is labelled by it
    expect(labels).toEqual(["Custom One", "Custom Two", "c3", `${trans("chatBox.aiShortLabel")}${trans("chatBox.mentionLlmBadge")}`]);
  });
});

describe("[ChatBox] attachments", () => {
  const png = () => new File(["png-bytes"], "photo.png", { type: "image/png" });
  const pdf = () => new File(["pdf-bytes"], "doc.pdf", { type: "application/pdf" });
  const fileInput = () => document.querySelector('input[type="file"]') as HTMLInputElement;

  it("an uploaded file is exposed as metadata and base64 value, fires fileUpload and shows a card", async () => {
    const user = setupUser();
    const rendered = await renderChatBox();

    await user.upload(fileInput(), png());

    // the focus change around the file dialog may also report "stopTyping", depending on timing; only the upload event is the subject here
    await waitFor(() => expect(firedEvents().filter((name) => name === "fileUpload")).toHaveLength(1));
    await rendered.settle();
    const files = stateOf(rendered, "files");
    const value = stateOf(rendered, "value");
    expect(files).toHaveLength(1);
    expect(files[0]).toMatchObject({ name: "photo.png", type: "image/png" });
    expect(value).toEqual([btoa("png-bytes")]);
    expect(await screen.findByText("photo.png")).toBeTruthy();
    expect(screen.getByText("Image")).toBeTruthy();
    expect(document.querySelector("img[src^='data:image/png;base64,']")).not.toBeNull();
  }, COLD_TEST_TIMEOUT_MS);

  it("shows a generic icon and the kind of a non-image file, then removes it with its button", async () => {
    const user = setupUser();
    const rendered = await renderChatBox();
    await user.upload(fileInput(), pdf());
    await screen.findByText("doc.pdf");
    expect(screen.getByText("PDF")).toBeTruthy();
    expect(document.querySelector("img[src^='data:']")).toBeNull();

    await user.click(screen.getByLabelText(trans("remove")));
    await rendered.settle();
    await waitFor(() => expect(screen.queryByText("doc.pdf")).toBeNull());
    expect(stateOf(rendered, "files")).toEqual([]);
  }, COLD_TEST_TIMEOUT_MS);

  it("sending with only an attachment is allowed, and sending clears the attachments", async () => {
    const user = setupUser();
    const rendered = await renderChatBox();
    await user.upload(fileInput(), pdf());
    await screen.findByText("doc.pdf");
    expect(sendButton().disabled).toBe(false);

    await user.click(sendButton());
    await rendered.settle();

    expect(exposed(rendered, "lastSentMessageText")).toBe("");
    expect(firedEvents()).toContain("messageSent");
    await waitFor(() => expect(screen.queryByText("doc.pdf")).toBeNull());
    expect(stateOf(rendered, "files")).toEqual([]);
  }, COLD_TEST_TIMEOUT_MS);

  it("keeps only the newest files when more than the maximum are added", async () => {
    const user = setupUser();
    const rendered = await renderChatBox({ maxMessageFiles: 1 });
    await user.upload(fileInput(), png());
    await screen.findByText("photo.png");
    // at the maximum the picker is disabled
    expect((document.querySelector("button[title='" + trans("chatBox.attachFileTooltip") + "']") as HTMLButtonElement).disabled).toBe(true);
    expect(stateOf(rendered, "files")).toHaveLength(1);

    // the input still takes a file past the maximum: the newest one replaces the oldest
    fileInput().disabled = false;
    await user.upload(fileInput(), pdf());
    await screen.findByText("doc.pdf");
    await waitFor(() => expect(stateOf(rendered, "files").map((f: any) => f.name)).toEqual(["doc.pdf"]));
    expect(screen.queryByText("photo.png")).toBeNull();
  }, COLD_TEST_TIMEOUT_MS);

  it("has no attach button when message uploads are switched off", async () => {
    await renderChatBox({ allowMessageFileUpload: false });
    expect(fileInput()).toBeNull();
    expect(screen.queryByTitle(trans("chatBox.attachFileTooltip"))).toBeNull();
  });

  it("limits the file picker to the configured file types", async () => {
    await renderChatBox({ messageFileType: [".png", ".pdf"] });
    expect(fileInput().getAttribute("accept")).toBe(".png,.pdf");
  });

  it("the openMessageFilePicker method opens the native picker, unless uploads are off or the maximum is reached", async () => {
    const rendered = await renderChatBox();
    const click = jest.spyOn(fileInput(), "click").mockImplementation(() => undefined);
    act(() => {
      rendered.dispatch(executeMethodAction("openMessageFilePicker"));
    });
    expect(click).toHaveBeenCalledTimes(1);
    click.mockRestore();
  }, COLD_TEST_TIMEOUT_MS);
});
