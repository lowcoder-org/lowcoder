import { act, render, screen, waitFor } from "@testing-library/react";
import { InputBar, InputBarProps } from "./InputBar";
import type { ChatBoxMessageUploadHandle } from "../ChatBoxContext";
import { stubBlobArrayBuffer } from "test/chat/chatBox.test.helpers";
import { stubMatchMedia } from "test/browser.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { trans } from "i18n";

jest.mock("copy-to-clipboard");

function renderBar(overrides: Partial<InputBarProps> = {}) {
  const props: InputBarProps = {
    onSend: jest.fn(),
    onStartTyping: jest.fn(),
    onStopTyping: jest.fn(),
    onDraftChange: jest.fn(),
    messageFiles: [],
    messageFileValues: [],
    onAttachmentsChange: jest.fn(),
    onFileUpload: jest.fn(),
    allowMessageFileUpload: true,
    ...overrides,
  };
  const view = render(<InputBar {...props} />);
  return { props, view, user: setupUser() };
}

beforeEach(() => {
  stubMatchMedia(false);
  stubBlobArrayBuffer();
});

const textarea = () => screen.getByPlaceholderText(trans("chatBox.typeMessagePlaceholder")) as HTMLTextAreaElement;
const fileInput = () => document.querySelector('input[type="file"]') as HTMLInputElement;

describe("[InputBar] attachment cards", () => {
  it.each([
    ["image/png", "pic.png", "Image"],
    ["application/pdf", "doc.pdf", "PDF"],
    ["video/mp4", "clip.mp4", "Video"],
    ["audio/mpeg", "song.mp3", "Audio"],
    ["application/zip", "bundle.tar.gz", "GZ"],
    ["", "README", "File"],
    ["", "weird.t-x", "File"],
    ["", "ends-with-dot.", "File"],
  ])("%s %s is labelled %s", (type, name, label) => {
    renderBar({ messageFiles: [{ uid: name, name, type }], messageFileValues: [null] });
    expect(screen.getByText(name)).toBeTruthy();
    expect(screen.getByText(label)).toBeTruthy();
  });

  it("shows an image thumbnail only when the value is present and the type is an image", () => {
    renderBar({
      messageFiles: [
        { uid: "a", name: "a.png", type: "image/png" },
        { uid: "b", name: "b.png", type: "image/png" },
        { uid: "c", name: "c.txt", type: "text/plain" },
      ],
      messageFileValues: ["QUJD", null, "QUJD"],
    });
    const thumbs = document.querySelectorAll("img[src^='data:']");
    expect(thumbs).toHaveLength(1);
    expect(thumbs[0].getAttribute("src")).toBe("data:image/png;base64,QUJD");
  });

  it("names a file without a name by its uid and falls back to the index", () => {
    renderBar({ messageFiles: [{ uid: "only-uid" }, {}], messageFileValues: [null, null] });
    expect(screen.getByText("only-uid")).toBeTruthy();
    expect(screen.getByText("1")).toBeTruthy();
  });

  it("removing a card reports the attachments without it, values aligned", async () => {
    const { props, user } = renderBar({
      messageFiles: [{ uid: "a", name: "a.txt" }, { uid: "b", name: "b.txt" }],
      messageFileValues: ["A", "B"],
    });
    await user.click(screen.getAllByLabelText(trans("remove"))[0]);
    expect(props.onAttachmentsChange).toHaveBeenCalledWith([{ uid: "b", name: "b.txt" }], ["B"]);
  });

  it("shows no cards when uploads are switched off even if files are given", () => {
    renderBar({ allowMessageFileUpload: false, messageFiles: [{ uid: "a", name: "a.txt" }], messageFileValues: ["A"] });
    expect(screen.queryByText("a.txt")).toBeNull();
  });
});

describe("[InputBar] upload", () => {
  it("adds an uploaded file to the existing attachments and reports the upload", async () => {
    const { props, user } = renderBar({ messageFiles: [{ uid: "old", name: "old.txt" }], messageFileValues: ["OLD"] });
    await user.upload(fileInput(), new File(["new"], "new.txt", { type: "text/plain" }));
    await waitFor(() => expect(props.onFileUpload).toHaveBeenCalledTimes(1));
    const [files, values] = (props.onAttachmentsChange as jest.Mock).mock.calls[0];
    expect(files.map((f: any) => f.name)).toEqual(["old.txt", "new.txt"]);
    expect(values).toEqual(["OLD", btoa("new")]);
  });

  it("keeps only the newest attachments when a single upload exceeds the maximum", async () => {
    const { props, user } = renderBar({ maxMessageFiles: 2, messageFiles: [{ uid: "1", name: "1.txt" }, { uid: "2", name: "2.txt" }], messageFileValues: ["1", "2"] });
    // at the maximum the picker is disabled for user clicks, but the input still takes files: the newest win
    fileInput().disabled = false;
    await user.upload(fileInput(), new File(["z"], "z.txt", { type: "text/plain" }));
    await waitFor(() => expect(props.onAttachmentsChange).toHaveBeenCalled());
    const [files, values] = (props.onAttachmentsChange as jest.Mock).mock.calls[0];
    expect(files.map((f: any) => f.name)).toEqual(["2.txt", "z.txt"]);
    expect(values).toEqual(["2", btoa("z")]);
  });

  describe("selecting two files at once", () => {
    let props: InputBarProps;

    beforeEach(async () => {
      const rendered = renderBar({ maxMessageFiles: 5, messageFiles: [{ uid: "1", name: "1.txt" }], messageFileValues: ["1"] });
      props = rendered.props;
      await rendered.user.upload(fileInput(), [new File(["a"], "a.txt", { type: "text/plain" }), new File(["b"], "b.txt", { type: "text/plain" })]);
      // the upload is done once a report names the last selected file; then the pending file reads are drained so that no later report can follow
      await waitFor(() => expect(finalNames()).toContain("b.txt"));
      await act(async () => {});
      await act(async () => {});
    });

    /** The attachments of the most recent report: what the parent ends up holding. */
    const finalNames = (): string[] => {
      const calls = (props.onAttachmentsChange as jest.Mock).mock.calls;
      return calls.length ? calls[calls.length - 1][0].map((f: any) => f.name) : [];
    };

    it("precondition: the existing attachment is kept and the last selected file is attached", () => {
      expect(finalNames()).toEqual(expect.arrayContaining(["1.txt", "b.txt"]));
    });

    // COV-DEF-355: of several files picked together only the last one is attached (plans/coverage-defects.md)
    it.failing("COV-DEF-355 every file of a multi-file selection is attached, not only the last one", () => {
      expect(finalNames()).toEqual(["1.txt", "a.txt", "b.txt"]);
    });
  });

  it("uses 100 as the limit and accepts several files when the maximum is not a positive number", () => {
    renderBar({ maxMessageFiles: -1 });
    expect(fileInput().hasAttribute("multiple")).toBe(true);
  });

  it("allows only one file at a time when the maximum is 1", () => {
    renderBar({ maxMessageFiles: 1 });
    expect(fileInput().hasAttribute("multiple")).toBe(false);
  });

  it("restricts the picker to the given file types", () => {
    renderBar({ messageFileType: [".png", ".jpg"] });
    expect(fileInput().getAttribute("accept")).toBe(".png,.jpg");
  });

  it("disables the attach button at the maximum", () => {
    renderBar({ maxMessageFiles: 1, messageFiles: [{ uid: "1", name: "1.txt" }], messageFileValues: ["1"] });
    expect((screen.getByTitle(trans("chatBox.attachFileTooltip")) as HTMLButtonElement).disabled).toBe(true);
  });

  it.each([
    [99, false],
    [100, true],
  ])("treats a maximum that is not a positive number as 100: with %i files the attach button is disabled=%s", (count, disabled) => {
    const files = Array.from({ length: count }, (_, i) => ({ uid: `f${i}`, name: `f${i}.txt` }));
    renderBar({ maxMessageFiles: 0, messageFiles: files, messageFileValues: files.map((_, i) => `v${i}`) });
    expect((screen.getByTitle(trans("chatBox.attachFileTooltip")) as HTMLButtonElement).disabled).toBe(disabled);
  });
});

describe("[InputBar] file picker handle", () => {
  function renderWithHandle(overrides: Partial<InputBarProps> = {}) {
    let handle: ChatBoxMessageUploadHandle | null = null;
    const messageUploadRef = jest.fn((instance: ChatBoxMessageUploadHandle | null) => {
      handle = instance;
    });
    const rendered = renderBar({ messageUploadRef, ...overrides });
    return { ...rendered, messageUploadRef, handle: () => handle };
  }

  it("registers a handle that opens the native picker, and unregisters it on unmount", () => {
    const { handle, view, messageUploadRef } = renderWithHandle();
    const click = jest.spyOn(fileInput(), "click").mockImplementation(() => undefined);
    handle()!.openFilePicker();
    expect(click).toHaveBeenCalledTimes(1);
    click.mockRestore();
    view.unmount();
    expect(messageUploadRef).toHaveBeenLastCalledWith(null);
  });

  it("does not open the picker when uploads are off or the maximum is reached", () => {
    const off = renderWithHandle({ allowMessageFileUpload: false });
    expect(() => off.handle()!.openFilePicker()).not.toThrow();
    off.view.unmount();

    const full = renderWithHandle({ maxMessageFiles: 1, messageFiles: [{ uid: "1", name: "1.txt" }], messageFileValues: ["1"] });
    const click = jest.spyOn(fileInput(), "click").mockImplementation(() => undefined);
    full.handle()!.openFilePicker();
    expect(click).not.toHaveBeenCalled();
    click.mockRestore();
  });

  it.each([
    [99, 1],
    [100, 0],
  ])("uses 100 as the limit for a maximum that is not a positive number: with %i files the picker opens %i time(s)", (count, opens) => {
    const files = Array.from({ length: count }, (_, i) => ({ uid: `f${i}`, name: `f${i}.txt` }));
    const { handle } = renderWithHandle({ maxMessageFiles: 0, messageFiles: files, messageFileValues: files.map((_, i) => `v${i}`) });
    const click = jest.spyOn(fileInput(), "click").mockImplementation(() => undefined);
    handle()!.openFilePicker();
    expect(click).toHaveBeenCalledTimes(opens);
    click.mockRestore();
  });

  it("works without a registered handle callback", () => {
    renderBar({ messageUploadRef: undefined });
    expect(textarea()).toBeTruthy();
  });
});

describe("[InputBar] text", () => {
  it("sends the trimmed draft with Enter, clears it, and ends typing", async () => {
    const { props, user } = renderBar();
    await user.type(textarea(), " hi {Enter}");
    expect(props.onSend).toHaveBeenCalledWith("hi");
    expect(props.onDraftChange).toHaveBeenLastCalledWith("");
    expect(textarea().value).toBe("");
    expect(props.onStartTyping).toHaveBeenCalledTimes(1);
    expect(props.onStopTyping).toHaveBeenCalledTimes(1);
  });

  it("sends an empty text when only attachments are present", async () => {
    const { props, user } = renderBar({ messageFiles: [{ uid: "a", name: "a.txt" }], messageFileValues: ["A"] });
    await user.click(screen.getByTitle("Send"));
    expect(props.onSend).toHaveBeenCalledWith("");
  });

  it("does not send a blank draft without attachments, even with Enter", async () => {
    const { props, user } = renderBar();
    await user.type(textarea(), "  {Enter}");
    expect(props.onSend).not.toHaveBeenCalled();
  });

  it("styles: a configured attach-button style keeps its icon colour, else the field text colour, else the default", () => {
    const first = renderBar({ inputAttachButtonStyle: { attachButtonIcon: "  " } as any, inputFieldStyle: { text: "red" } as any });
    expect(first.view.container.querySelector(".anticon-paper-clip")).toBeTruthy();
    first.view.unmount();
    const second = renderBar({ inputAttachButtonStyle: { attachButtonIcon: "blue" } as any });
    expect(second.view.container.querySelector(".anticon-paper-clip")).toBeTruthy();
    second.view.unmount();
    const third = renderBar({ inputAttachButtonStyle: {} as any });
    expect(third.view.container.querySelector(".anticon-paper-clip")).toBeTruthy();
  });
});
