import { screen, within } from "@testing-library/react";
import { renderChatBox, ME, PUBLIC_ROOM, PRIVATE_ROOM, LLM_ROOM } from "test/chat/chatBox.test.helpers";
import { stubElementScrollTo } from "test/chat/chat.test.helpers";
import { stubClipboard } from "test/browser.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { trans } from "i18n";

jest.mock("copy-to-clipboard");
jest.mock("react-markdown", () => require("test/chat/chat.test.helpers").realReactMarkdown());

const NOW = () => Date.now();
const OLD_TIMESTAMP = Date.UTC(2001, 0, 1, 12, 0, 0);

beforeEach(() => {
  stubElementScrollTo();
});

describe("[ChatBox] header", () => {
  it("shows the current room's name and description and the number of people in it", async () => {
    await renderChatBox({
      onlineUsers: [
        { userId: "u-ada", userName: "Ada", currentRoomId: PUBLIC_ROOM.id },
        { userId: "u-bob", userName: "Bob", currentRoomId: PRIVATE_ROOM.id },
        { userId: ME.id, userName: ME.name, currentRoomId: PUBLIC_ROOM.id },
      ],
    });
    const headerTitle = screen.getAllByText(PUBLIC_ROOM.name).find((el) => (el as HTMLElement).style.fontWeight === "600")!;
    expect(headerTitle).toBeTruthy();
    expect(screen.getByText(PUBLIC_ROOM.description)).toBeTruthy();
    // self plus Ada: Bob is in another room and the own presence entry is not counted twice
    expect(screen.getByText(trans("chatBox.onlineCount", { count: 2 }))).toBeTruthy();
  });

  it("falls back to the chat title without a current room and shows no online badge", async () => {
    await renderChatBox({ currentRoomId: "", chatTitle: "Team chat" });
    expect(screen.getByText("Team chat")).toBeTruthy();
    expect(screen.queryByText(/online/i)).toBeNull();
  });

  it("hides the header with showHeader off", async () => {
    await renderChatBox({ showHeader: false, currentRoomId: "" });
    expect(screen.queryByText(trans("chatBox.chatTitleDefault"))).toBeNull();
  });

  it("shows no description line for a room without one", async () => {
    await renderChatBox({ currentRoomId: PRIVATE_ROOM.id });
    expect(screen.queryByText(PUBLIC_ROOM.description)).toBeNull();
  });
});

describe("[ChatBox] rooms panel", () => {
  it("groups rooms under AI, public and private labels and marks AI rooms with a badge", async () => {
    await renderChatBox();
    for (const label of [trans("chatBox.aiRoomsLabel"), trans("chatBox.publicRoomsLabel"), trans("chatBox.privateRoomsLabel")]) {
      expect(screen.getByText(label)).toBeTruthy();
    }
    expect(screen.getByTitle(LLM_ROOM.name)).toBeTruthy();
    expect(within(screen.getByTitle(LLM_ROOM.name)).getByText(trans("chatBox.aiShortLabel"))).toBeTruthy();
    expect(within(screen.getByTitle(PUBLIC_ROOM.name)).queryByText(trans("chatBox.aiShortLabel"))).toBeNull();
  });

  it("hides a group without rooms", async () => {
    await renderChatBox({ rooms: [PUBLIC_ROOM] });
    expect(screen.queryByText(trans("chatBox.aiRoomsLabel"))).toBeNull();
    expect(screen.queryByText(trans("chatBox.privateRoomsLabel"))).toBeNull();
  });

  it("says there are no rooms, mentioning room creation only when it is allowed", async () => {
    const withCreate = await renderChatBox({ rooms: [], currentRoomId: "" });
    expect(screen.getByText(trans("chatBox.noRoomsYetCreateOne"))).toBeTruthy();
    withCreate.unmount();
    await renderChatBox({ rooms: [], currentRoomId: "", allowRoomCreation: false });
    expect(screen.getByText(trans("chatBox.noRoomsYet"))).toBeTruthy();
  });

  it("hides the whole panel with showRoomsPanel off and the search box with allowRoomSearch off", async () => {
    const hidden = await renderChatBox({ showRoomsPanel: false });
    expect(screen.queryByText(trans("chatBox.roomsHeader"))).toBeNull();
    hidden.unmount();
    await renderChatBox({ allowRoomSearch: false });
    expect(screen.getByText(trans("chatBox.roomsHeader"))).toBeTruthy();
    expect(screen.queryByPlaceholderText(trans("chatBox.searchPlaceholder"))).toBeNull();
  });

  it("offers the invite button only for a private current room and the create button only when allowed", async () => {
    const privateRoom = await renderChatBox({ currentRoomId: PRIVATE_ROOM.id });
    expect(document.querySelector(".anticon-user-add")).not.toBeNull();
    expect(document.querySelector(".anticon-plus")).not.toBeNull();
    privateRoom.unmount();

    await renderChatBox({ currentRoomId: PUBLIC_ROOM.id, allowRoomCreation: false });
    expect(document.querySelector(".anticon-user-add")).toBeNull();
    expect(document.querySelector(".anticon-plus")).toBeNull();
  });

  it("applies the configured panel width", async () => {
    await renderChatBox({ roomsPanelWidth: "333px" });
    const panel = screen.getByText(trans("chatBox.roomsHeader")).closest("div[class]") as HTMLElement;
    expect(getComputedStyle(panel.parentElement!).width).toBe("333px");
  });

  it("lists the people online in the current room, yourself first and marked", async () => {
    await renderChatBox({
      onlineUsers: [
        { userId: "u-ada", userName: "Ada", currentRoomId: PUBLIC_ROOM.id },
        { userId: "u-bob", userName: "Bob", currentRoomId: PRIVATE_ROOM.id },
      ],
    });
    expect(screen.getByText(trans("chatBox.onlinePresence", { count: 2 }))).toBeTruthy();
    expect(screen.getByText(trans("chatBox.userWithYou", { userName: ME.name }))).toBeTruthy();
    expect(screen.getAllByText("Ada").length).toBeGreaterThan(0);
    expect(screen.queryByText("Bob")).toBeNull();
  });

  it("shows no presence section without a current room", async () => {
    await renderChatBox({ currentRoomId: "", onlineUsers: [{ userId: "u-ada", userName: "Ada", currentRoomId: null }] });
    expect(screen.queryByText(/online now|Online/)).toBeNull();
    expect(screen.queryByText(trans("chatBox.onlinePresence", { count: 1 }))).toBeNull();
  });

  it("lists pending invitations with who sent them", async () => {
    await renderChatBox({
      pendingInvites: [
        { id: "inv-1", roomId: "r9", roomName: "Secret club", fromUserId: "u-ada", fromUserName: "Ada", toUserId: ME.id, timestamp: 1 },
      ],
    });
    expect(screen.getByText(trans("chatBox.pendingInvitesHeader", { count: 1 }))).toBeTruthy();
    expect(screen.getByText("Secret club")).toBeTruthy();
    expect(screen.getByText(trans("chatBox.invitedBy", { userName: "Ada" }))).toBeTruthy();
  });
});

describe("[ChatBox] messages", () => {
  it("shows an empty-state text without messages", async () => {
    await renderChatBox({ messages: [] });
    expect(screen.getByText(trans("chatBox.noMessagesYet"))).toBeTruthy();
    expect(screen.getByText(trans("chatBox.startConversation"))).toBeTruthy();
  });

  it("renders own, other and AI messages with their author names and initials", async () => {
    await renderChatBox({
      messages: [
        { id: "1", text: "my words", authorId: ME.id, authorName: ME.name, timestamp: NOW() },
        { id: "2", text: "their words", authorId: "u-ada", authorName: "Ada Lovelace", timestamp: NOW() },
        { id: "3", text: "model **answer**", authorId: "x", authorName: "Assistant", authorType: "assistant", timestamp: NOW() },
      ],
    });
    expect(screen.getByText("my words")).toBeTruthy();
    expect(screen.getByText("their words")).toBeTruthy();
    expect(screen.getByText("answer").tagName).toBe("STRONG");
    expect(screen.getByText("MM")).toBeTruthy(); // Me Myself
    expect(screen.getByText("AL")).toBeTruthy(); // Ada Lovelace
    expect(screen.getAllByText("Just now")).toHaveLength(3);
  });

  it("an author id of the bot counts as an AI message, a message with role 'assistant' too", async () => {
    await renderChatBox({
      messages: [
        { id: "1", text: "from bot id", authorId: "__llm_bot__", authorName: "Bot" },
        { id: "2", text: "from role", userId: "x", userName: "Role", role: "assistant" },
      ],
    });
    expect(document.querySelectorAll(".ai-copy-btn")).toHaveLength(2);
  });

  it("reads the alternative field names of a message and generates ids for messages without one", async () => {
    await renderChatBox({
      messages: [
        { _id: "a", message: "via message", userId: "u-ada", userName: "Ada", createdAt: NOW() },
        { content: "via content", sender: "u-bob", senderName: "Bob", created_at: NOW() },
        { text: "via time", author_id: "u-cy", author_name: "Cy", time: NOW() },
      ],
    });
    for (const text of ["via message", "via content", "via time"]) {
      expect(screen.getByText(text)).toBeTruthy();
    }
    expect(screen.getAllByText("Just now")).toHaveLength(3);
  });

  it("formats an old timestamp with its date and shows none for a missing or invalid one", async () => {
    await renderChatBox({
      messages: [
        { id: "1", text: "old", authorId: "u-ada", authorName: "Ada", timestamp: OLD_TIMESTAMP },
        { id: "2", text: "undated", authorId: "u-ada", authorName: "Ada" },
        { id: "3", text: "broken", authorId: "u-ada", authorName: "Ada", timestamp: "not a date" },
      ],
    });
    expect(screen.getByText(/Jan 1, 2001/)).toBeTruthy();
    expect(screen.queryAllByText("Just now")).toHaveLength(0);
  });

  describe("an own message without an author name", () => {
    /** The avatar badge (aria-hidden, short initials) in the row of the message with this text. */
    const avatarBadgeOf = (messageText: string): HTMLElement => {
      let node: HTMLElement | null = screen.getByText(messageText).parentElement;
      while (node) {
        const badge = Array.from(node.querySelectorAll<HTMLElement>("[aria-hidden='true']")).find((el) => el.textContent && el.textContent.length <= 3);
        if (badge) return badge;
        node = node.parentElement;
      }
      throw new Error(`no avatar badge found in the row of "${messageText}"`);
    };

    let badge: HTMLElement;

    beforeEach(async () => {
      await renderChatBox({ messages: [{ id: "1", text: "mine", authorId: ME.id }] });
      // resolved during setup: a lookup failure fails the test instead of satisfying an expected failure
      badge = avatarBadgeOf("mine");
    });

    it("precondition: the message renders its text with a non-empty avatar badge in its own row", () => {
      expect(screen.getByText("mine")).toBeTruthy();
      expect(badge.textContent).not.toBe("");
      expect(badge.contains(screen.getByText("mine"))).toBe(false);
    });

    // COV-DEF-353: the avatar of an own message without an author name is built from the user id, not the current user's name (plans/coverage-defects.md)
    it.failing("COV-DEF-353 an own message without an author name takes its avatar initials from the current user's name", () => {
      expect(badge.textContent).toBe("MM");
    });
  });

  it("shows '?' as the avatar of a message without any author", async () => {
    await renderChatBox({ messages: [{ id: "1", text: "nobody", authorId: "" }] });
    expect(screen.getByText("?")).toBeTruthy();
  });

  it("shows a placeholder for a message with neither text nor files", async () => {
    await renderChatBox({ messages: [{ id: "1", authorId: "u-ada", authorName: "Ada" }] });
    expect(screen.getByText(trans("chatBox.emptyMessagePlaceholder"))).toBeTruthy();
  });

  it("shows attachments: images as thumbnails, other files as named links, entries without a link are skipped", async () => {
    await renderChatBox({
      messages: [
        {
          id: "1",
          text: "see files",
          authorId: "u-ada",
          authorName: "Ada",
          files: [
            { url: "https://x.test/pic.png?size=1", name: "pic.png" },
            { href: "https://x.test/doc.pdf", fileName: "doc.pdf" },
            { link: "https://x.test/by-type", name: "typed", type: "image/jpeg" },
            { src: "https://x.test/bare" },
            { name: "no link" },
            null,
          ],
        },
        { id: "2", authorId: "u-ada", authorName: "Ada", attachments: [{ url: "https://x.test/a.zip", title: "a.zip" }] },
        { id: "3", text: "bad attachments", authorId: "u-ada", authorName: "Ada", files: "nope" },
      ],
    });
    expect(screen.getByAltText("pic.png").getAttribute("src")).toBe("https://x.test/pic.png?size=1");
    expect(screen.getByAltText("typed")).toBeTruthy();
    expect(screen.getByRole("link", { name: trans("chatBox.openAttachment", { name: "doc.pdf" }) }).getAttribute("href")).toBe("https://x.test/doc.pdf");
    expect(screen.getByRole("link", { name: trans("chatBox.openAttachment", { name: "file" }) }).getAttribute("href")).toBe("https://x.test/bare");
    expect(screen.getByRole("link", { name: trans("chatBox.openAttachment", { name: "a.zip" }) })).toBeTruthy();
    expect(screen.queryByText("no link")).toBeNull();
    expect(screen.getByText("bad attachments")).toBeTruthy();
  });

  it("renders markdown and mention tokens of an AI answer, and its attachments", async () => {
    await renderChatBox({
      messages: [
        {
          id: "1",
          authorId: "__llm_bot__",
          authorName: "AI",
          text: "Hello @[Ada](u:u-ada)\n\n- one\n- two",
          files: [{ url: "https://x.test/ai.png", name: "ai.png" }],
        },
      ],
    });
    expect(screen.getByText("@Ada")).toBeTruthy();
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
    expect(screen.getByAltText("ai.png")).toBeTruthy();
  });

  it("copies an AI answer from its copy button and shows the confirmation", async () => {
    const { user, clipboard } = await copyFixture();
    await user.click(screen.getByRole("button", { name: trans("chatBox.copyAiResponse") }));
    expect(clipboard.writes()).toEqual(["copy me"]);
    expect(await screen.findByLabelText(trans("chatBox.copyAiResponse"))).toBeTruthy();
    expect(document.querySelector(".anticon-check")).not.toBeNull();
  });
});

async function copyFixture() {
  const user = setupUser();
  const clipboard = stubClipboard();
  await renderChatBox({ messages: [{ id: "1", authorId: "__llm_bot__", authorName: "AI", text: "copy me" }] });
  return { user, clipboard };
}

describe("[ChatBox] live indicators", () => {
  it("shows the AI as thinking", async () => {
    await renderChatBox({ isAiThinking: true });
    expect(screen.getAllByText(trans("chatBox.aiThinking")).length).toBeGreaterThan(0);
  });

  it("names a single typing user, falling back to the user id and to 'someone'", async () => {
    const named = await renderChatBox({ typingUsers: [{ userId: "u-ada", userName: "Ada" }] });
    expect(screen.getByText(trans("chatBox.singleUserTyping", { userName: "Ada" }))).toBeTruthy();
    named.unmount();

    const byId = await renderChatBox({ typingUsers: [{ userId: "u-bob" }] });
    expect(screen.getByText(trans("chatBox.singleUserTyping", { userName: "u-bob" }))).toBeTruthy();
    byId.unmount();

    await renderChatBox({ typingUsers: [{}] });
    expect(screen.getByText(trans("chatBox.singleUserTyping", { userName: trans("chatBox.someoneLabel") }))).toBeTruthy();
  });

  it("counts several typing users", async () => {
    await renderChatBox({ typingUsers: [{ userId: "a" }, { userId: "b" }, { userId: "c" }] });
    expect(screen.getByText(trans("chatBox.multipleUsersTyping", { count: 3 }))).toBeTruthy();
  });

  it("ignores values that are not lists", async () => {
    await renderChatBox({ messages: "{}", rooms: "{}", typingUsers: "{}", onlineUsers: "{}", pendingInvites: "{}", mentionCandidates: "{}" });
    expect(screen.getByText(trans("chatBox.noMessagesYet"))).toBeTruthy();
    expect(screen.getByText(trans("chatBox.noRoomsYetCreateOne"))).toBeTruthy();
  });
});
