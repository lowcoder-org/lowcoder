import { fireEvent, screen, waitFor } from "@testing-library/react";
import { PLACEHOLDER, REPLY, renderChat } from "test/chat/chatContainer.test.helpers";
import { createFakeStorage, silenceConsole, stubElementScrollTo, textMessage, thread } from "test/chat/chat.test.helpers";
import { restoreProperty } from "test/teardown.test.helpers";
import { trans } from "i18n";

jest.mock("react-markdown", () => require("test/chat/chat.test.helpers").realReactMarkdown());

beforeEach(() => {
  silenceConsole("log");
  stubElementScrollTo();
  let n = 0;
  const uuid = Object.getOwnPropertyDescriptor(globalThis.crypto, "randomUUID");
  Object.defineProperty(globalThis.crypto, "randomUUID", { configurable: true, writable: true, value: () => `att-${++n}` });
  restoreProperty(globalThis.crypto, "randomUUID", uuid);
  for (const [name, value] of [
    ["createObjectURL", () => "blob:preview"],
    ["revokeObjectURL", jest.fn()],
  ] as const) {
    const original = Object.getOwnPropertyDescriptor(URL, name);
    Object.defineProperty(URL, name, { configurable: true, writable: true, value });
    restoreProperty(URL, name, original);
  }
});

const dropFile = (file: File) => fireEvent.drop(document.querySelector(".aui-composer-shell") as HTMLElement, { dataTransfer: { files: [file], types: ["Files"] } });
const notes = () => new File(["hello"], "notes.txt", { type: "text/plain" });

describe("[ChatContainer] attachments", () => {
  it("a message with only an attachment can be sent: the handler and the store get the attachment", async () => {
    const { user, sendMessage, storage } = renderChat();
    await screen.findByPlaceholderText(PLACEHOLDER);
    dropFile(notes());
    await screen.findByText("notes.txt", { selector: "p" });

    await user.click(screen.getByRole("button", { name: trans("automator.chat.sendMessage") }));

    expect(await screen.findByText(REPLY)).toBeTruthy();
    const [sent] = sendMessage.mock.calls[0];
    expect(sent.content).toEqual([]);
    expect(sent.attachments.map((a: any) => [a.name, a.status])).toEqual([["notes.txt", { type: "complete" }]]);
    const [threadId] = [...storage.messages.keys()];
    expect(storage.messages.get(threadId)![0].attachments).toHaveLength(1);
  });

  it("editing a message that carries an attachment keeps the attachment on the edited message", async () => {
    const storage = createFakeStorage();
    await storage.saveThread(thread("t", "Chat", 100));
    const attachment = { id: "a1", type: "file", name: "kept.txt", contentType: "text/plain", status: { type: "complete" }, content: [] };
    await storage.saveMessages([{ ...textMessage("u1", "user", "see attached"), attachments: [attachment] } as any], "t");
    const { user, sendMessage } = renderChat({ storage });
    await screen.findByText("see attached");

    await user.click(await screen.findByRole("button", { name: trans("edit") }));
    const editor = (await screen.findAllByRole("textbox")).find((el) => (el as HTMLTextAreaElement).value === "see attached")!;
    await user.type(editor, " please");
    await user.click(screen.getByRole("button", { name: trans("automator.chat.update") }));

    await waitFor(() => expect(sendMessage).toHaveBeenCalledTimes(1));
    const [edited] = sendMessage.mock.calls[0];
    expect(edited.content).toEqual([{ type: "text", text: "see attached please" }]);
    expect(edited.attachments.map((a: any) => a.name)).toEqual(["kept.txt"]);
  });
});
