import { render, screen } from "@testing-library/react";
import { AssistantRuntimeProvider, MessagePrimitive, ThreadPrimitive, useExternalStoreRuntime } from "@assistant-ui/react";
import type { ThreadMessageLike } from "@assistant-ui/react";
import { TooltipProvider } from "@radix-ui/react-tooltip";
import { ThreadMessage } from "./thread-message";
import { Composer } from "./thread-composer";
import { ReasoningGroup } from "./reasoning";
import { stubElementScrollTo } from "test/chat/chat.test.helpers";
import { assistantParts, renderThread, userText } from "test/chat/threadHarness.test.helpers";
import { trans } from "i18n";

beforeEach(() => {
  stubElementScrollTo();
});

type Slot = "message" | "composer" | "reasoningGroup";

function Runtime({ messages, slot, isRunning = false }: { messages: ThreadMessageLike[]; slot: Slot; isRunning?: boolean }) {
  const runtime = useExternalStoreRuntime({
    messages,
    convertMessage: (m: ThreadMessageLike) => m,
    isRunning,
    onNew: async () => undefined,
  });
  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <TooltipProvider>
        {slot === "composer" && <Composer />}
        {slot === "message" && (
          <ThreadPrimitive.Root>
            <ThreadPrimitive.Messages>{() => <ThreadMessage />}</ThreadPrimitive.Messages>
          </ThreadPrimitive.Root>
        )}
        {slot === "reasoningGroup" && (
          <ThreadPrimitive.Root>
            <ThreadPrimitive.Messages>
              {() => (
                <MessagePrimitive.Root>
                  <MessagePrimitive.Parts components={{ ReasoningGroup }} />
                </MessagePrimitive.Root>
              )}
            </ThreadPrimitive.Messages>
          </ThreadPrimitive.Root>
        )}
      </TooltipProvider>
    </AssistantRuntimeProvider>
  );
}

describe("[Composer] defaults", () => {
  it("uses the translated placeholder and shows the attachment control when no props are given", () => {
    render(<Runtime messages={[]} slot="composer" />);
    expect(screen.getByPlaceholderText(trans("chat.composerPlaceholder"))).toBeTruthy();
    expect(screen.getByRole("button", { name: "Add Attachment" })).toBeTruthy();
  });
});

describe("[ThreadMessage] defaults", () => {
  it("renders user and assistant messages in chat presentation without any props", () => {
    render(
      <Runtime
        slot="message"
        messages={[userText("u", "hello there"), assistantParts("a", [{ type: "text", text: "general kenobi" }])]}
      />
    );
    expect(screen.getByText("hello there")).toBeTruthy();
    expect(screen.getByText("general kenobi")).toBeTruthy();
  });

  it("shows the loading indicator for an empty running assistant message by default", () => {
    render(<Runtime slot="message" isRunning messages={[userText("u", "go"), assistantParts("a", [], { type: "running" })]} />);
    expect(screen.getByText(trans("automator.chat.working"))).toBeTruthy();
  });
});

describe("[ReasoningGroup] legacy wrapper", () => {
  it("stays closed for a finished reasoning part and opens by itself while the reasoning streams", () => {
    const finished = render(
      <Runtime slot="reasoningGroup" messages={[assistantParts("a", [{ type: "reasoning", text: "thinking" }], { type: "complete", reason: "stop" })]} />
    );
    const trigger = finished.getAllByText(trans("automator.chat.reasoning"))[0].closest("button")!;
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    finished.unmount();

    const running = render(
      <Runtime
        slot="reasoningGroup"
        isRunning
        messages={[assistantParts("a", [{ type: "reasoning", text: "thinking" }], { type: "running" })]}
      />
    );
    const open = running.getAllByText(trans("automator.chat.reasoning"))[0].closest("button")!;
    expect(open.getAttribute("aria-expanded")).toBe("true");
  });
});

describe("[ThreadMessage] text and unknown parts", () => {
  const emptyRunningText = assistantParts("a", [{ type: "text", text: "" }], { type: "running" });

  it("shows the loader for an empty text part that is still streaming, and nothing when the indicator is off", () => {
    const first = renderThread({ messages: [userText("u", "go"), emptyRunningText], isRunning: true });
    expect(screen.getByText(trans("automator.chat.working"))).toBeTruthy();
    first.unmount();

    renderThread({ messages: [userText("u", "go"), emptyRunningText], isRunning: true, threadProps: { showLoadingIndicator: false } });
    expect(screen.queryByText(trans("automator.chat.working"))).toBeNull();
  });

  it("renders nothing for a part type the thread has no view for, and still shows the text beside it", () => {
    renderThread({
      messages: [
        userText("u", "show"),
        assistantParts("a", [
          { type: "image", image: "data:image/png;base64,AAAA" },
          { type: "text", text: "caption text" },
        ]),
      ],
    });
    expect(screen.getByText("caption text")).toBeTruthy();
    expect(document.querySelector(".aui-assistant-message-content img")).toBeNull();
  });
});
