import { render } from "@testing-library/react";
import { AssistantRuntimeProvider, useExternalStoreRuntime } from "@assistant-ui/react";
import type { AppendMessage, ThreadMessageLike, AttachmentAdapter } from "@assistant-ui/react";
import { TooltipProvider } from "@radix-ui/react-tooltip";
import type { ComponentProps } from "react";
import { Thread } from "components/assistant-ui/thread";
import { setupUser } from "test/user.test.helpers";
import { stubClipboard } from "test/browser.test.helpers";

type ThreadProps = ComponentProps<typeof Thread>;

type HarnessProps = {
  messages: ThreadMessageLike[];
  isRunning?: boolean;
  onNew?: (message: AppendMessage) => Promise<void> | void;
  onEdit?: (message: AppendMessage) => Promise<void> | void;
  onCancel?: () => Promise<void> | void;
  attachments?: AttachmentAdapter;
  threadProps?: ThreadProps;
};

function Harness({ messages, isRunning = false, onNew, onEdit, onCancel, attachments, threadProps }: HarnessProps) {
  const runtime = useExternalStoreRuntime({
    messages,
    convertMessage: (message: ThreadMessageLike) => message,
    isRunning,
    onNew: async (message) => onNew?.(message),
    onEdit: onEdit ? async (message) => onEdit(message) : undefined,
    onCancel: onCancel ? async () => onCancel() : undefined,
    adapters: attachments ? { attachments } : undefined,
  });
  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <Thread {...threadProps} />
    </AssistantRuntimeProvider>
  );
}

/** Renders the real `Thread` on the real assistant-ui external-store runtime, with a fixed list of messages. */
export function renderThread(props: HarnessProps & { observeClipboard?: boolean }) {
  const user = setupUser();
  // after setupUser: user-event installs its own clipboard there, which this one observes
  const clipboard = props.observeClipboard ? stubClipboard() : undefined;
  const view = render(
    <TooltipProvider>
      <Harness {...props} />
    </TooltipProvider>
  );
  const rerenderThread = (next: Partial<HarnessProps>) =>
    view.rerender(
      <TooltipProvider>
        <Harness {...props} {...next} />
      </TooltipProvider>
    );
  return { user, clipboard: clipboard!, rerenderThread, ...view };
}

export const userText = (id: string, text: string): ThreadMessageLike => ({ id, role: "user", content: [{ type: "text", text }] });

export const assistantParts = (id: string, content: ThreadMessageLike["content"], status?: any): ThreadMessageLike =>
  ({ id, role: "assistant", content, ...(status ? { status } : {}) }) as ThreadMessageLike;
