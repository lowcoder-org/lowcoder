import { screen, waitFor, within } from "@testing-library/react";
import { renderThread, userText, assistantParts } from "test/chat/threadHarness.test.helpers";
import { silenceConsole, stubElementScrollTo } from "test/chat/chat.test.helpers";
import { trans } from "i18n";
import { registerRestorer } from "test/teardown.test.helpers";

// The shared jest config maps "react-markdown" to a pass-through mock; these tests need the real renderer.
jest.mock("react-markdown", () => require("test/chat/chat.test.helpers").realReactMarkdown());

beforeEach(() => {
  silenceConsole("log");
  stubElementScrollTo();
});

describe("[Thread] composer", () => {
  it("shows the default placeholder, the welcome text and the scroll-to-bottom button", () => {
    renderThread({ messages: [] });
    expect(screen.getByPlaceholderText(trans("chat.composerPlaceholder"))).toBeTruthy();
    expect(screen.getByText(trans("chat.welcomeMessage"))).toBeTruthy();
    expect(screen.getByRole("button", { name: trans("automator.chat.scrollToBottom") })).toBeTruthy();
  });

  it("sends the typed text with Enter and keeps a new line for Shift+Enter", async () => {
    const onNew = jest.fn();
    const { user } = renderThread({ messages: [], onNew, threadProps: { placeholder: "Ask" } });
    const input = screen.getByPlaceholderText("Ask");

    await user.type(input, "line one{Shift>}{Enter}{/Shift}line two");
    expect((input as HTMLTextAreaElement).value).toBe("line one\nline two");
    expect(onNew).not.toHaveBeenCalled();

    await user.type(input, "{Enter}");
    await waitFor(() => expect(onNew).toHaveBeenCalledTimes(1));
    expect(onNew.mock.calls[0][0].content).toEqual([{ type: "text", text: "line one\nline two" }]);
    await waitFor(() => expect((input as HTMLTextAreaElement).value).toBe(""));
  });

  it("disables the send button for an empty composer and enables it once text is typed", async () => {
    const { user } = renderThread({ messages: [] });
    const send = screen.getByRole("button", { name: trans("automator.chat.sendMessage") }) as HTMLButtonElement;
    expect(send.disabled).toBe(true);
    await user.type(screen.getByRole("textbox", { name: trans("automator.chat.messageInput") }), "x");
    expect(send.disabled).toBe(false);
  });

  it("swaps the send button for a stop button while running, and stop cancels the run", async () => {
    const onCancel = jest.fn();
    const { user } = renderThread({ messages: [userText("u", "hi")], isRunning: true, onCancel });
    expect(screen.queryByRole("button", { name: trans("automator.chat.sendMessage") })).toBeNull();
    await user.click(screen.getByRole("button", { name: trans("automator.chat.stopGenerating") }));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it("hides the attachment controls when showAttachments is false and shows them by default", () => {
    const first = renderThread({ messages: [] });
    expect(screen.getByRole("button", { name: "Add Attachment" })).toBeTruthy();
    first.unmount();
    renderThread({ messages: [], threadProps: { showAttachments: false } });
    expect(screen.queryByRole("button", { name: "Add Attachment" })).toBeNull();
  });

  it("renders a composer footer and an activity block when given", () => {
    renderThread({
      messages: [],
      threadProps: { composerFooter: <p>footer note</p>, activity: <p>live activity</p> },
    });
    expect(screen.getByText("footer note")).toBeTruthy();
    expect(screen.getByText("live activity")).toBeTruthy();
  });
});

describe("[Thread] welcome", () => {
  it("replaces the built-in welcome with a custom node and drops it once there are messages", () => {
    const first = renderThread({ messages: [], threadProps: { welcome: <div>custom welcome</div> } });
    expect(screen.getByText("custom welcome")).toBeTruthy();
    expect(screen.queryByText(trans("chat.welcomeMessage"))).toBeNull();
    first.unmount();

    renderThread({ messages: [userText("u", "hi")] });
    expect(screen.queryByText(trans("chat.welcomeMessage"))).toBeNull();
  });

  it("chat mode offers the two fixed chat suggestions, which send themselves", async () => {
    const onNew = jest.fn();
    const { user } = renderThread({ messages: [], onNew });
    expect(screen.getByText(trans("chat.suggestionChatIdeas"))).toBeTruthy();
    await user.click(screen.getByText(trans("chat.suggestionChatIdeas")));
    await waitFor(() => expect(onNew).toHaveBeenCalledTimes(1));
    expect(onNew.mock.calls[0][0].content).toEqual([{ type: "text", text: trans("chat.suggestionChatIdeas") }]);
  });

  describe("automator mode demo suggestions", () => {
    const keys = [
      "chat.suggestionTimeTracking",
      "chat.suggestionCrm",
      "chat.suggestionTodo",
      "chat.suggestionInventory",
      "chat.suggestionExpenseTracker",
      "chat.suggestionProjectManagement",
      "chat.suggestionCustomerSupport",
      "chat.suggestionEmployeeDirectory",
    ] as const;

    // [first draw, second draw] -> the two suggestions shown. The first draw picks one of 8, the second one of the other 7:
    // a second index at or past the first is shifted up by one so that the two never coincide.
    it.each([
      [[0, 0], [keys[0], keys[1]]],
      [[0.99, 0], [keys[7], keys[0]]],
      [[0.5, 0.99], [keys[4], keys[7]]],
      [[0.5, 0.5], [keys[4], keys[3]]],
    ] as const)("draws %j and shows %j", (draws, expected) => {
      const random = jest.spyOn(Math, "random").mockReturnValue(0);
      registerRestorer(() => random.mockRestore());
      random.mockReturnValueOnce(draws[0]).mockReturnValueOnce(draws[1]);

      const { container } = renderThread({ messages: [], threadProps: { suggestionMode: "automator" } });

      const shown = keys.filter((key) => within(container).queryByText(trans(key)));
      expect(shown.sort()).toEqual([...expected].sort());
      expect(within(container).queryByText(trans("chat.suggestionChatIdeas"))).toBeNull();
    });
  });
});

describe("[Thread] messages", () => {
  it("renders user text and assistant markdown (heading, emphasis, list, link, quote, table, rule)", () => {
    const markdown = [
      "# Title",
      "",
      "Some **bold** and `inline` text with a [link](https://example.com).",
      "",
      "- first",
      "- second",
      "",
      "1. one",
      "2. two",
      "",
      "> quoted",
      "",
      "| a | b |",
      "|---|---|",
      "| 1 | 2 |",
      "",
      "---",
    ].join("\n");
    const { container } = renderThread({
      messages: [userText("u1", "question"), assistantParts("a1", [{ type: "text", text: markdown }])],
    });

    expect(screen.getByText("question")).toBeTruthy();
    expect(container.querySelector("h1.aui-md-h1")!.textContent).toBe("Title");
    expect(container.querySelector("code.aui-md-inline-code")!.textContent).toBe("inline");
    expect(container.querySelector("a.aui-md-a")!.getAttribute("href")).toBe("https://example.com");
    expect(container.querySelectorAll("ul.aui-md-ul li")).toHaveLength(2);
    expect(container.querySelectorAll("ol.aui-md-ol li")).toHaveLength(2);
    expect(container.querySelector("blockquote.aui-md-blockquote")!.textContent).toContain("quoted");
    expect(container.querySelectorAll("table.aui-md-table th")).toHaveLength(2);
    expect(container.querySelectorAll("td.aui-md-td")).toHaveLength(2);
    expect(container.querySelector("hr.aui-md-hr")).not.toBeNull();
    expect(container.querySelector("strong")!.textContent).toBe("bold");
  });

  it.each([2, 3, 4, 5, 6])("renders heading level %i with its class", (level) => {
    const { container } = renderThread({
      messages: [assistantParts("a", [{ type: "text", text: `${"#".repeat(level)} Heading` }])],
    });
    expect(container.querySelector(`h${level}.aui-md-h${level}`)!.textContent).toBe("Heading");
  });

  it("renders a fenced code block with its language and copies the code through the header button", async () => {
    const { user, container, clipboard } = renderThread({
      messages: [assistantParts("a", [{ type: "text", text: "```js\nconst x = 1;\n```" }])],
      observeClipboard: true,
    });
    expect(container.querySelector(".aui-code-header-language")!.textContent).toBe("js");
    expect(container.querySelector("pre.aui-md-pre")!.textContent).toContain("const x = 1;");
    expect(container.querySelector("code.aui-md-inline-code")).toBeNull();

    const copy = within(container.querySelector(".aui-code-header-root") as HTMLElement).getByRole("button", { name: trans("copy") });
    await user.click(copy);

    expect(clipboard.writes()).toEqual(["const x = 1;\n"]);
    await waitFor(() => expect(container.querySelector(".aui-code-header-root .lucide-check")).not.toBeNull());
  });

  it("copies the whole assistant message from the action bar and shows the check icon", async () => {
    const { user, clipboard } = renderThread({
      messages: [assistantParts("a", [{ type: "text", text: "answer text" }])],
      observeClipboard: true,
    });
    await user.click(screen.getByRole("button", { name: trans("copy") }));
    expect(clipboard.writes()).toEqual(["answer text"]);
    await waitFor(() => expect(document.querySelector(".aui-assistant-action-bar-root .lucide-check")).not.toBeNull());
  });

  it("shows the loader for an empty running assistant message and hides it when showLoadingIndicator is false", () => {
    const running = assistantParts("a", [], { type: "running" });
    const first = renderThread({ messages: [userText("u", "go"), running], isRunning: true });
    expect(screen.getByText(trans("automator.chat.working"))).toBeTruthy();
    first.unmount();

    renderThread({ messages: [userText("u", "go"), running], isRunning: true, threadProps: { showLoadingIndicator: false } });
    expect(screen.queryByText(trans("automator.chat.working"))).toBeNull();
  });

  it("shows the error text of an incomplete assistant message", () => {
    renderThread({
      messages: [
        userText("u", "go"),
        assistantParts("a", [{ type: "text", text: "partial" }], { type: "incomplete", reason: "error", error: "provider exploded" }),
      ],
    });
    expect(screen.getByText("provider exploded")).toBeTruthy();
  });
});

describe("[Thread] reasoning and tool calls", () => {
  const toolCall = (id: string, name: string, extra: object = {}) => ({
    type: "tool-call" as const,
    toolCallId: id,
    toolName: name,
    args: { a: 1 },
    ...extra,
  });

  it("collapses reasoning behind a trigger that opens to the reasoning text", async () => {
    const { user } = renderThread({
      messages: [
        assistantParts("a", [
          { type: "reasoning", text: "weighing the options" },
          { type: "text", text: "final answer" },
        ]),
      ],
    });
    expect(screen.queryByText("weighing the options")).toBeNull();
    expect(screen.getByText("final answer")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: new RegExp(trans("automator.chat.reasoning")) }));
    expect(await screen.findByText("weighing the options")).toBeTruthy();
  });

  it("opens the reasoning of a running message by itself and marks the group busy", async () => {
    renderThread({
      messages: [userText("u", "go"), assistantParts("a", [{ type: "reasoning", text: "thinking now" }], { type: "running" })],
      isRunning: true,
    });
    // streamed text is revealed progressively, so it is awaited
    expect(await screen.findByText("thinking now")).toBeTruthy();
    expect(document.querySelector("[aria-busy='true']")).not.toBeNull();
    expect(document.querySelector(".aui-reasoning-trigger-shimmer")).not.toBeNull();
  });

  it("groups tool calls under a counted trigger and lists each tool by name once opened", async () => {
    const { user } = renderThread({
      messages: [assistantParts("a", [toolCall("c1", "place_component", { result: "ok" }), toolCall("c2", "set_properties", { result: "ok" })])],
    });
    const trigger = screen.getByRole("button", { name: trans("automator.chat.toolCalls", { count: 2 }) });
    expect(screen.queryByText("place_component")).toBeNull();
    await user.click(trigger);
    expect(await screen.findByText("place_component")).toBeTruthy();
    expect(screen.getByText("set_properties")).toBeTruthy();
  });

  it("marks the tool group active while a call is still running", () => {
    renderThread({
      messages: [userText("u", "go"), assistantParts("a", [toolCall("c1", "place_component")], { type: "running" })],
      isRunning: true,
    });
    expect(document.querySelector(".aui-tool-group-trigger-loader")).not.toBeNull();
  });

  it("automator presentation: the actions tool call is not grouped and the footer needs text", () => {
    renderThread({
      messages: [
        assistantParts("a", [
          toolCall("c1", "execute_automator_actions", { args: { actions: [{ action: "place_component", component: "button" }] }, result: "done" }),
        ]),
      ],
      threadProps: { presentation: "automator" },
    });
    expect(screen.queryByRole("button", { name: /Tool calls|tool calls/i })).toBeNull();
    expect(document.querySelector(".automator-speaker")).not.toBeNull();
    // no text part: the copy / more footer is not rendered in automator presentation
    expect(screen.queryByRole("button", { name: trans("copy") })).toBeNull();
  });

  it("automator presentation shows the footer once the answer has text", () => {
    renderThread({
      messages: [assistantParts("a", [{ type: "text", text: "Built it." }])],
      threadProps: { presentation: "automator" },
    });
    expect(screen.getByRole("button", { name: trans("copy") })).toBeTruthy();
  });
});
