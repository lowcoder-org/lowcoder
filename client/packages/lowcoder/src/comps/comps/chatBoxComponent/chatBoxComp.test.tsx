import { screen } from "@testing-library/react";
import { ChatBoxComp } from "./chatBoxComp";
import { renderPropertyView, renderCompView } from "test/compHarness.test.helpers";
import { chatBoxDsl, renderChatBox } from "test/chat/chatBox.test.helpers";
import { stubElementScrollTo } from "test/chat/chat.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { trans } from "i18n";

jest.mock("copy-to-clipboard");

/** Raised from 20 s: these cold renders took longer than that on every attempt on the CPU-starved CI runner. */
const COLD_TEST_TIMEOUT_MS = 120000;

beforeEach(() => {
  stubElementScrollTo();
});

describe("[ChatBox] property view", () => {
  it("both mode: shows the content, rooms, real-time, display and attachment settings, interaction and style sections", async () => {
    await renderPropertyView(ChatBoxComp, chatBoxDsl() as any, { editorModeStatus: "both" });
    for (const heading of [
      trans("chatBox.roomsPanelSection"),
      trans("chatBox.realTimeSection"),
      trans("chatBox.displaySection"),
      trans("chatBox.attachmentsSection"),
      trans("chatBox.sidebarStyleSection"),
      trans("chatBox.headerStyleSection"),
      trans("chatBox.messageAreaStyleSection"),
      trans("chatBox.messageStyleSection"),
      trans("chatBox.avatarStyleSection"),
      trans("chatBox.inputAreaStyleSection"),
      trans("chatBox.inputFieldStyleSection"),
      trans("chatBox.inputSendButtonStyleSection"),
      trans("chatBox.inputAttachButtonStyleSection"),
    ]) {
      expect(screen.getAllByText(heading).length).toBeGreaterThan(0);
    }
    expect(screen.getAllByText(trans("chatBox.chatTitleLabel")).length).toBeGreaterThan(0);
  }, COLD_TEST_TIMEOUT_MS);

  it("logic mode shows the interaction section and none of the style sections", async () => {
    await renderPropertyView(ChatBoxComp, chatBoxDsl() as any, { editorModeStatus: "logic" });
    expect(screen.getAllByText(trans("chatBox.attachmentsSection")).length).toBeGreaterThan(0);
    expect(screen.queryByText(trans("chatBox.sidebarStyleSection"))).toBeNull();
    expect(screen.queryByText(trans("chatBox.messageStyleSection"))).toBeNull();
  }, COLD_TEST_TIMEOUT_MS);

  it("layout mode shows the style sections and not the interaction section", async () => {
    await renderPropertyView(ChatBoxComp, chatBoxDsl() as any, { editorModeStatus: "layout" });
    expect(screen.getAllByText(trans("chatBox.sidebarStyleSection")).length).toBeGreaterThan(0);
    expect(screen.queryAllByText(trans("chatBox.messageStyleSection")).length).toBeGreaterThan(0);
  }, COLD_TEST_TIMEOUT_MS);

  it("switches the message and avatar style editors between own, other and AI", async () => {
    const user = setupUser();
    await renderPropertyView(ChatBoxComp, chatBoxDsl() as any, { editorModeStatus: "layout" });

    for (const label of [trans("chatBox.otherMessageStyle"), trans("chatBox.aiMessageStyle"), trans("chatBox.ownMessageStyle")]) {
      await user.click(screen.getByText(label));
      expect(screen.getByText(label).closest("label")!.className).toContain("ant-segmented-item-selected");
    }
    for (const label of [trans("chatBox.otherAvatarStyle"), trans("chatBox.aiAvatarStyle"), trans("chatBox.ownAvatarStyle")]) {
      await user.click(screen.getByText(label));
      expect(screen.getByText(label).closest("label")!.className).toContain("ant-segmented-item-selected");
    }
  }, COLD_TEST_TIMEOUT_MS);
});

describe("[ChatBox] comp definition", () => {
  it("follows the autoHeight control for its height mode", async () => {
    const auto = await renderCompView(ChatBoxComp, chatBoxDsl({ autoHeight: "auto" }) as any);
    expect((auto.comp() as any).autoHeight()).toBe(true);
    auto.unmount();
    const fixed = await renderCompView(ChatBoxComp, chatBoxDsl({ autoHeight: "fixed" }) as any);
    expect((fixed.comp() as any).autoHeight()).toBe(false);
  });

  it("exposes the chat title, current room, message files and the exposed interaction state", async () => {
    const rendered = await renderChatBox({ chatTitle: "Support" });
    const exposing = (rendered.comp() as any).exposingValues ?? {};
    expect(Object.keys(exposing)).toEqual(
      expect.arrayContaining(["chatTitle", "currentRoomId", "value", "files", "messageText", "lastSentMessageText", "lastSentMessageTagsLlm", "pendingRoomId", "newRoomName", "newRoomType", "newRoomDescription", "newRoomLlmQuery", "inviteTargetUserId", "pendingInviteId"])
    );
    expect(exposing.chatTitle).toBe("Support");
    expect(exposing.currentRoomId).toBe("room-pub");
  });

  it.each([
    [99, false],
    [100, true],
  ])("falls back to 100 files when the maximum is not a positive number: with %i files the attach button is disabled=%s", async (count, disabled) => {
    const files = Array.from({ length: count }, (_, i) => ({ uid: `f${i}`, name: `f${i}.txt`, type: "text/plain" }));
    await renderChatBox({ maxMessageFiles: 0, files, value: files.map((_, i) => `v${i}`) } as any);
    const attach = document.querySelector(`button[title='${trans("chatBox.attachFileTooltip")}']`) as HTMLButtonElement;
    expect(attach.disabled).toBe(disabled);
  }, COLD_TEST_TIMEOUT_MS);
});
