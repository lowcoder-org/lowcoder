import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { renderThread, userText } from "test/chat/threadHarness.test.helpers";
import { silenceConsole, stubElementScrollTo } from "test/chat/chat.test.helpers";
import { universalAttachmentAdapter } from "comps/comps/chatComp/utils/attachmentAdapter";
import { restoreProperty } from "test/teardown.test.helpers";
import { trans } from "i18n";

jest.mock("react-markdown", () => require("test/chat/chat.test.helpers").realReactMarkdown());

const OBJECT_URL = "blob:composer-preview";

beforeEach(() => {
  silenceConsole("log");
  stubElementScrollTo();
  // jsdom lacks randomUUID and object URLs: counters / fixed strings stand in
  let n = 0;
  const uuid = Object.getOwnPropertyDescriptor(globalThis.crypto, "randomUUID");
  Object.defineProperty(globalThis.crypto, "randomUUID", { configurable: true, writable: true, value: () => `att-${++n}` });
  restoreProperty(globalThis.crypto, "randomUUID", uuid);
  for (const [name, value] of [
    ["createObjectURL", () => OBJECT_URL],
    ["revokeObjectURL", jest.fn()],
  ] as const) {
    const original = Object.getOwnPropertyDescriptor(URL, name);
    Object.defineProperty(URL, name, { configurable: true, writable: true, value });
    restoreProperty(URL, name, original);
  }
});

function dropFiles(files: File[]) {
  const shell = document.querySelector(".aui-composer-shell") as HTMLElement;
  fireEvent.drop(shell, { dataTransfer: { files, types: ["Files"] } });
}

const imageFile = () => new File(["png-bytes"], "photo.png", { type: "image/png" });
const textFile = () => new File(["hello"], "notes.txt", { type: "text/plain" });

describe("[Thread] composer attachments", () => {
  it("a dropped document appears as a named File tile that can be removed again", async () => {
    const { user } = renderThread({ messages: [], attachments: universalAttachmentAdapter });

    dropFiles([textFile()]);

    const tile = await screen.findByText("notes.txt", { selector: "p" });
    const tileRoot = tile.closest(".aui-composer-shell") as HTMLElement;
    expect(within(tileRoot).getByText("File")).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Remove file" }));
    await waitFor(() => expect(screen.queryByText("notes.txt", { selector: "p" })).toBeNull());
  });

  it("a dropped image shows a preview that opens in a dialog and the tile has no name text", async () => {
    const { user } = renderThread({ messages: [], attachments: universalAttachmentAdapter });

    dropFiles([imageFile()]);

    // image tiles are square thumbnails without the name/type text
    await waitFor(() => expect(document.querySelector(".aui-composer-shell [data-slot='avatar']")).not.toBeNull());
    expect(screen.queryByText("Image", { selector: "p" })).toBeNull();
    // the tile is re-rendered while the attachment settles: click the live node, not the one found first
    await user.click(document.querySelector(".aui-composer-shell [data-slot='avatar']") as HTMLElement);
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Image Attachment Preview")).toBeTruthy();
    expect(within(dialog).getByAltText("Preview").getAttribute("src")).toBe(OBJECT_URL);
  });

  it("sending a message with an attachment keeps the tile on the user message without a remove button", async () => {
    const onNew = jest.fn();
    const { user, rerenderThread } = renderThread({ messages: [], attachments: universalAttachmentAdapter, onNew });

    dropFiles([textFile()]);
    await screen.findByText("notes.txt", { selector: "p" });
    await user.type(screen.getByRole("textbox", { name: trans("automator.chat.messageInput") }), "see file{Enter}");

    await waitFor(() => expect(onNew).toHaveBeenCalledTimes(1));
    const sent = onNew.mock.calls[0][0];
    expect(sent.attachments).toHaveLength(1);
    expect(sent.attachments[0].name).toBe("notes.txt");
    expect(sent.attachments[0].status).toEqual({ type: "complete" });

    rerenderThread({
      messages: [{ id: "u", role: "user", content: [{ type: "text", text: "see file" }], attachments: sent.attachments }],
    });
    expect(await screen.findByText("see file")).toBeTruthy();
    const userRoot = document.querySelector("[data-role='user']") as HTMLElement;
    expect(within(userRoot).getByText("notes.txt", { selector: "p" })).toBeTruthy();
    expect(within(userRoot).queryByRole("button", { name: "Remove file" })).toBeNull();
  });

  it("showAttachments=false hides the tiles of a user message", () => {
    renderThread({
      messages: [{ ...userText("u", "plain"), attachments: [{ id: "x", type: "file", name: "hidden.txt", contentType: "text/plain", status: { type: "complete" }, content: [] }] } as any],
      threadProps: { showAttachments: false },
    });
    expect(screen.getByText("plain")).toBeTruthy();
    expect(screen.queryByText("hidden.txt")).toBeNull();
  });

  it("a stored image attachment restores its preview from the saved base64 content", async () => {
    const { user } = renderThread({
      messages: [
        {
          id: "u",
          role: "user",
          content: [{ type: "text", text: "look" }],
          attachments: [
            { id: "img", type: "image", name: "saved.png", contentType: "image/png", status: { type: "complete" }, content: [{ type: "image", image: "data:image/png;base64,AAAA" }] },
          ],
        } as any,
      ],
    });
    const thumb = document.querySelector("[data-role='user'] [data-slot='avatar']") as HTMLElement;
    expect(thumb).not.toBeNull();
    await user.click(thumb);
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByAltText("Preview").getAttribute("src")).toBe("data:image/png;base64,AAAA");
  });

  it("a stored image attachment without usable content shows no preview dialog trigger", () => {
    renderThread({
      messages: [
        {
          id: "u",
          role: "user",
          content: [{ type: "text", text: "look" }],
          attachments: [{ id: "img", type: "image", name: "empty.png", contentType: "image/png", status: { type: "complete" }, content: [] }],
        } as any,
      ],
    });
    expect(document.querySelector("[data-role='user'] [data-slot='avatar']")).not.toBeNull();
    fireEvent.click(document.querySelector("[data-role='user'] [data-slot='avatar']")!);
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
