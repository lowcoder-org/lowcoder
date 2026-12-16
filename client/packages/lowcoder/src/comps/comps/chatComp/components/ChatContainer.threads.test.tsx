import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { REPLY, eventNames, renderChat } from "test/chat/chatContainer.test.helpers";
import { createFakeStorage, silenceConsole, stubElementScrollTo, textMessage, thread } from "test/chat/chat.test.helpers";
import { registerRestorer } from "test/teardown.test.helpers";
import type { setupUser } from "test/user.test.helpers";
import { trans } from "i18n";

beforeEach(() => {
  silenceConsole("log");
  stubElementScrollTo();
});

/** The "more options" button of the thread list row that shows `title`. */
function moreButtonOf(title: string) {
  const row = screen.getByText(title).closest(".aui-thread-list-item") as HTMLElement;
  return within(row).getByRole("button", { name: trans("automator.chat.moreThreadOptions") });
}

/**
 * While the rename input of a thread row is being opened, Radix's menu (still mounted, focus-trapping) pulls focus away
 * from it, and the row's onBlur ends editing at once (COV-DEF-351 below). This listener stops React from seeing those
 * programmatic focus moves, which isolates the editing code (Enter, Escape, blur) from that defect. A real blur
 * (`fireEvent.blur`, no related target) is still delivered. Removed by the shared teardown.
 */
function ignoreMenuFocusSteal() {
  const swallow = (event: FocusEvent) => {
    const target = event.target as HTMLElement;
    if (target instanceof HTMLInputElement && target.getAttribute("aria-label") === trans("rename") && event.relatedTarget) {
      event.stopPropagation();
    }
  };
  document.addEventListener("focusout", swallow, true);
  registerRestorer(() => document.removeEventListener("focusout", swallow, true));
}

async function startRename(user: ReturnType<typeof setupUser>, title: string) {
  ignoreMenuFocusSteal();
  await user.click(moreButtonOf(title));
  await user.click(await screen.findByText(trans("rename")));
  return screen.findByRole("textbox", { name: trans("rename") });
}

async function twoThreadStorage() {
  const storage = createFakeStorage();
  await storage.saveThread(thread("t-old", "Older chat", 100));
  await storage.saveThread(thread("t-new", "Newer chat", 200));
  await storage.saveMessages([textMessage("o1", "user", "older question")], "t-old");
  await storage.saveMessages([textMessage("n1", "user", "newer question")], "t-new");
  return storage;
}

describe("[ChatContainer] thread list", () => {
  it("switches to another thread when its title is clicked and back to an empty one with New thread", async () => {
    const { user, onConversationUpdate } = renderChat({ storage: await twoThreadStorage() });
    expect(await screen.findByText("newer question")).toBeTruthy();

    await user.click(screen.getByText("Older chat"));
    expect(await screen.findByText("older question")).toBeTruthy();
    expect(screen.queryByText("newer question")).toBeNull();

    await user.click(screen.getByRole("button", { name: new RegExp(trans("chat.newThread")) }));
    expect(await screen.findByText(trans("chat.welcomeMessage"))).toBeTruthy();
    expect(screen.queryByText("older question")).toBeNull();
    expect(onConversationUpdate).toHaveBeenLastCalledWith([]);
  });

  it("renames a thread from the menu: Enter saves, the store and the threadUpdated event follow", async () => {
    const storage = await twoThreadStorage();
    const { user, onEvent } = renderChat({ storage });
    await screen.findByText("newer question");

    const input = await startRename(user, "Newer chat");
    await user.clear(input);
    await user.type(input, "Renamed chat{Enter}");

    await waitFor(() => expect(storage.threads.get("t-new")!.title).toBe("Renamed chat"));
    expect(eventNames(onEvent)).toContain("threadUpdated");
    expect(await screen.findByText("Renamed chat")).toBeTruthy();
  });

  it("Escape cancels a rename without saving", async () => {
    const storage = await twoThreadStorage();
    const { user, onEvent } = renderChat({ storage });
    await screen.findByText("newer question");
    const input = await startRename(user, "Newer chat");
    await user.clear(input);
    await user.type(input, "Discarded{Escape}");

    await waitFor(() => expect(screen.queryByRole("textbox", { name: trans("rename") })).toBeNull());
    expect(storage.threads.get("t-new")!.title).toBe("Newer chat");
    expect(eventNames(onEvent)).not.toContain("threadUpdated");
  });

  it("an empty or unchanged title is not saved and ends editing on blur", async () => {
    const storage = await twoThreadStorage();
    const { user } = renderChat({ storage });
    await screen.findByText("newer question");
    const input = await startRename(user, "Newer chat");
    await user.clear(input);
    await user.type(input, "   ");
    fireEvent.blur(input);

    await waitFor(() => expect(screen.queryByRole("textbox", { name: trans("rename") })).toBeNull());
    expect(storage.threads.get("t-new")!.title).toBe("Newer chat");
  });

  it("deletes a thread with its messages and fires threadDeleted", async () => {
    const storage = await twoThreadStorage();
    const { user, onEvent } = renderChat({ storage });
    await screen.findByText("newer question");

    await user.click(moreButtonOf("Newer chat"));
    await user.click(await screen.findByText(trans("delete")));

    await waitFor(() => expect(storage.threads.has("t-new")).toBe(false));
    expect(storage.messages.has("t-new")).toBe(false);
    expect(eventNames(onEvent)).toContain("threadDeleted");
    expect(await screen.findByText(trans("chat.welcomeMessage"))).toBeTruthy();
  });
});

describe("[ChatContainer] editing a message", () => {
  it("replaces the conversation from the edited message on with a new answer", async () => {
    const storage = await twoThreadStorage();
    await storage.saveMessages(
      [textMessage("n1", "user", "first question"), textMessage("n2", "assistant", "first answer", 1_700_000_000_001)],
      "t-new"
    );
    const { user, sendMessage } = renderChat({ storage });
    await screen.findByText("first answer");

    await user.hover(screen.getByText("first question"));
    await user.click(await screen.findByRole("button", { name: trans("edit") }));
    const editor = (await screen.findAllByRole("textbox")).find((el) => (el as HTMLTextAreaElement).value === "first question")!;
    await user.clear(editor);
    await user.type(editor, "edited question");
    await user.click(screen.getByRole("button", { name: trans("automator.chat.update") }));

    expect(await screen.findByText(REPLY)).toBeTruthy();
    expect(sendMessage.mock.calls[0][0].content).toEqual([{ type: "text", text: "edited question" }]);
    await waitFor(() => expect(storage.messages.get("t-new")!.map((m) => m.role)).toEqual(["user", "assistant"]));
    expect(storage.messages.get("t-new")![0].content).toEqual([{ type: "text", text: "edited question" }]);
    expect(screen.queryByText("first answer")).toBeNull();
  });

  it("cancelling the edit keeps the message", async () => {
    const storage = await twoThreadStorage();
    const { user, sendMessage } = renderChat({ storage });
    await screen.findByText("newer question");
    await user.click(screen.getByRole("button", { name: trans("edit") }));
    await user.click(await screen.findByRole("button", { name: trans("cancel") }));
    expect(await screen.findByText("newer question")).toBeTruthy();
    expect(sendMessage).not.toHaveBeenCalled();
  });

  it("an edit whose answer fails stores a generic error answer after the edited message", async () => {
    const storage = await twoThreadStorage();
    const { user } = renderChat({ storage, reply: async () => Promise.reject(new Error("nope")) });
    await screen.findByText("newer question");
    await user.click(screen.getByRole("button", { name: trans("edit") }));
    const editor = (await screen.findAllByRole("textbox")).find((el) => (el as HTMLTextAreaElement).value === "newer question")!;
    await user.type(editor, " again");
    await user.click(screen.getByRole("button", { name: trans("automator.chat.update") }));

    expect(await screen.findByText(trans("chat.errorUnknown"))).toBeTruthy();
    await waitFor(() => expect(storage.messages.get("t-new")!.map((m) => m.role)).toEqual(["user", "assistant"]));
  });
});

describe("[ChatContainer] choosing Rename in the thread menu (no focus workaround)", () => {
  let storage: Awaited<ReturnType<typeof twoThreadStorage>>;
  let editorOpened = false;
  let observer: MutationObserver;
  const RENAME_INPUT_SELECTOR = `input[aria-label="${trans("rename")}"]`;
  const renameInput = () => document.querySelector(RENAME_INPUT_SELECTOR);

  beforeEach(async () => {
    storage = await twoThreadStorage();
    editorOpened = false;
    const { user } = renderChat({ storage });
    await screen.findByText("newer question");
    await user.click(moreButtonOf("Newer chat"));
    // record whether the inline editor shows up at any moment after Rename is chosen
    observer = new MutationObserver((records) => {
      const isEditor = (node: Node) => node instanceof Element && (node.matches(RENAME_INPUT_SELECTOR) || node.querySelector(RENAME_INPUT_SELECTOR) !== null);
      if (records.some((record) => Array.from(record.addedNodes).some(isEditor))) editorOpened = true;
    });
    observer.observe(document.body, { childList: true, subtree: true });
    await user.click(await screen.findByText(trans("rename")));
    // let focus restoration and the blur handler run
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
    observer.disconnect();
  });

  afterEach(() => observer.disconnect());

  it("precondition: the editor opened at some moment, the menu is closed and the thread keeps its title in the store", () => {
    expect(editorOpened).toBe(true);
    expect(storage.threads.get("t-new")!.title).toBe("Newer chat");
    expect(screen.getByText("Newer chat")).toBeTruthy();
  });

  // COV-DEF-351: choosing Rename opens the inline editor and the menu's focus handling closes it again at once (plans/coverage-defects.md)
  it.failing("COV-DEF-351 the rename input is still open after Rename was chosen from the menu", () => {
    expect(renameInput()).not.toBeNull();
  });
});
