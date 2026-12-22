import { render, screen } from "@testing-library/react";
import { TooltipProvider } from "@radix-ui/react-tooltip";
import { ChatProvider } from "comps/comps/chatComp/components/context/ChatContext";
import { ChatContainer } from "comps/comps/chatComp/components/ChatContainer";
import type { ChatCoreProps, ChatMessage } from "comps/comps/chatComp/types/chatTypes";
import { createFakeStorage, FakeStorage, textMessage } from "test/chat/chat.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { trans } from "i18n";

export const PLACEHOLDER = "Say something";
export const REPLY = "pong reply";

export function renderChat(options: { storage?: FakeStorage; props?: Partial<ChatCoreProps>; reply?: () => Promise<any> } = {}) {
  const storage = options.storage ?? createFakeStorage();
  const sendMessage = jest.fn<Promise<ChatMessage>, any[]>(options.reply ?? (async () => textMessage("a-reply", "assistant", REPLY)));
  const onEvent = jest.fn();
  const onMessageUpdate = jest.fn();
  const onConversationUpdate = jest.fn();
  const user = setupUser();
  const view = render(
    <TooltipProvider>
      <ChatProvider storage={storage}>
        <ChatContainer
          messageHandler={{ sendMessage }}
          placeholder={PLACEHOLDER}
          onEvent={onEvent}
          onMessageUpdate={onMessageUpdate}
          onConversationUpdate={onConversationUpdate}
          {...options.props}
        />
      </ChatProvider>
    </TooltipProvider>
  );
  return { storage, sendMessage, onEvent, onMessageUpdate, onConversationUpdate, user, ...view };
}

export async function send(user: ReturnType<typeof setupUser>, text: string) {
  await user.type(await screen.findByPlaceholderText(PLACEHOLDER), text);
  await user.click(screen.getByRole("button", { name: trans("automator.chat.sendMessage") }));
}

export const eventNames = (onEvent: jest.Mock) => onEvent.mock.calls.map((call) => call[0]);

