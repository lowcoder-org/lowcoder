import { screen } from "@testing-library/react";
import { trans } from "i18n";
import { renderChatBox } from "test/chat/chatBox.test.helpers";
import { stubElementScrollTo } from "test/chat/chat.test.helpers";
import { stubMatchMedia } from "test/browser.test.helpers";

jest.mock("copy-to-clipboard");

beforeEach(() => {
  stubElementScrollTo();
  stubMatchMedia(false);
});

const COLD_TEST_TIMEOUT_MS = 20000;

describe("[ChatBox] list inputs that do not hold an array", () => {
  it("treats an object, string, number or null as an empty list and still renders the box", async () => {
    await renderChatBox({
      messages: "{{ ({ id: 'x' }) }}" as any,
      rooms: "{{ 'nope' }}" as any,
      typingUsers: "{{ 3 }}" as any,
      onlineUsers: "{{ ({}) }}" as any,
      mentionCandidates: "{{ 'a' }}" as any,
      pendingInvites: "{{ null }}" as any,
    });
    // nothing from the bad inputs is listed, and the box itself still renders its input
    expect(screen.queryByText("x")).toBeNull();
    expect(screen.getByPlaceholderText(trans("chatBox.typeMessagePlaceholder"))).toBeTruthy();
  }, COLD_TEST_TIMEOUT_MS);
});
