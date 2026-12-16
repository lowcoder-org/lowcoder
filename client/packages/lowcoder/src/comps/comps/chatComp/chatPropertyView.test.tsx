import { screen } from "@testing-library/react";
import { ChatComp } from "./chatComp";
import { renderPropertyView } from "test/compHarness.test.helpers";
import { trans } from "i18n";

const COLD_TEST_TIMEOUT_MS = 20000;

describe("[ChatPropertyView]", () => {
  it("shows the settings sections of the chat comp and the stored database name", async () => {
    await renderPropertyView(ChatComp, { databaseName: "ChatDB_chat1234" });

    for (const heading of [
      trans("chat.messageHandler"),
      trans("chat.uiConfiguration"),
      trans("chat.database"),
      trans("chat.sidebarStyle"),
      trans("chat.messagesStyle"),
      trans("chat.inputStyle"),
      trans("chat.sendButtonStyle"),
      trans("chat.newThreadButtonStyle"),
      trans("chat.threadItemStyle"),
    ]) {
      expect(screen.getAllByText(heading).length).toBeGreaterThan(0);
    }
    expect(screen.getByText("ChatDB_chat1234")).toBeTruthy();
    expect(screen.getByText(trans("chat.databaseNameTooltip"))).toBeTruthy();
    expect(screen.queryByText("Not initialized")).toBeNull();
  }, COLD_TEST_TIMEOUT_MS);

  it("says 'Not initialized' while the comp has no database name yet", async () => {
    await renderPropertyView(ChatComp, {});
    expect(screen.getByText("Not initialized")).toBeTruthy();
  }, COLD_TEST_TIMEOUT_MS);
});
