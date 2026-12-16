import { render } from "@testing-library/react";
import App from "antd/es/app";
import GlobalInstances, { messageInstance } from "lowcoder-design/src/components/GlobalInstances";
import type { PendingAttachment } from "@assistant-ui/react";
import { universalAttachmentAdapter } from "./attachmentAdapter";
import { registerRestorer, restoreProperty } from "test/teardown.test.helpers";

const TEN_MB = 10 * 1024 * 1024;

let errorToast: jest.SpyInstance;
let uuidCounter = 0;

beforeEach(() => {
  // The real antd message API, installed the way the app does: through GlobalInstances inside antd's App.
  render(
    <App>
      <GlobalInstances />
    </App>
  );
  errorToast = jest.spyOn(messageInstance, "error").mockImplementation((() => undefined) as any);
  registerRestorer(() => errorToast.mockRestore());
  // jsdom has no crypto.randomUUID; a counter keeps ids predictable.
  const originalUuid = Object.getOwnPropertyDescriptor(globalThis.crypto, "randomUUID");
  Object.defineProperty(globalThis.crypto, "randomUUID", { configurable: true, writable: true, value: () => `uuid-${++uuidCounter}` });
  restoreProperty(globalThis.crypto, "randomUUID", originalUuid);
});

/** `add` may be an async generator in the adapter type; this adapter returns the pending attachment directly. */
const addPending = async (file: File) => (await universalAttachmentAdapter.add({ file })) as PendingAttachment;

function fileOfSize(name: string, type: string, size: number) {
  const file = new File(["x"], name, { type });
  Object.defineProperty(file, "size", { value: size });
  return file;
}

describe("[universalAttachmentAdapter] add", () => {
  it("accepts any file type", () => {
    expect(universalAttachmentAdapter.accept).toBe("*");
  });

  it("builds a pending attachment that waits for send, typed image or file by mime type", async () => {
    const image = await addPending(fileOfSize("a.png", "image/png", 10));
    expect(image).toMatchObject({ type: "image", name: "a.png", contentType: "image/png", status: { type: "requires-action", reason: "composer-send" } });
    const doc0 = await addPending(fileOfSize("b.png", "image/png", 10));
    expect(image.id).toMatch(/^uuid-\d+$/);
    expect(doc0.id).not.toBe(image.id);

    const doc = await addPending(fileOfSize("a.pdf", "application/pdf", 10));
    expect(doc.type).toBe("file");
  });

  it("accepts exactly 10 MB but rejects one byte more, with a toast and an error", async () => {
    await expect(universalAttachmentAdapter.add({ file: fileOfSize("edge.bin", "", TEN_MB) })).resolves.toBeDefined();
    expect(errorToast).not.toHaveBeenCalled();

    await expect(universalAttachmentAdapter.add({ file: fileOfSize("big.bin", "", TEN_MB + 1) })).rejects.toThrow(
      'File "big.bin" exceeds the 10 MB size limit (10.0 MB).'
    );
    expect(errorToast).toHaveBeenCalledWith('File "big.bin" exceeds the 10 MB size limit (10.0 MB).');
  });
});

describe("[universalAttachmentAdapter] send", () => {
  it("inlines an image as a base64 data URL and completes the attachment", async () => {
    const file = new File(["image-bytes"], "a.png", { type: "image/png" });
    const pending = await addPending(file);

    const done = await universalAttachmentAdapter.send(pending);

    expect(done.status).toEqual({ type: "complete" });
    expect(done.content).toEqual([{ type: "image", image: `data:image/png;base64,${btoa("image-bytes")}` }]);
  });

  it("references other files through an object URL", async () => {
    const createObjectURL = jest.fn(() => "blob:chat-file");
    const original = Object.getOwnPropertyDescriptor(URL, "createObjectURL");
    Object.defineProperty(URL, "createObjectURL", { configurable: true, writable: true, value: createObjectURL });
    restoreProperty(URL, "createObjectURL", original);
    const file = new File(["pdf"], "a.pdf", { type: "application/pdf" });
    const pending = await addPending(file);

    const done = await universalAttachmentAdapter.send(pending);

    expect(createObjectURL).toHaveBeenCalledWith(file);
    expect(done.content).toEqual([{ type: "file", data: "blob:chat-file", mimeType: "application/pdf" }]);
  });

  it.each([
    ["an Error", new Error("disk"), "disk"],
    ["a non-Error rejection", { type: "error" }, "unknown error"],
  ])("toasts and throws a descriptive error when the reader fails with %s", async (_name, failure, detail) => {
    const file = new File(["x"], "bad.png", { type: "image/png" });
    const pending = await addPending(file);
    class FailingReader {
      onerror: ((e: unknown) => void) | null = null;
      onload: (() => void) | null = null;
      readAsDataURL() {
        this.onerror?.(failure);
      }
    }
    const original = Object.getOwnPropertyDescriptor(window, "FileReader");
    Object.defineProperty(window, "FileReader", { configurable: true, writable: true, value: FailingReader });
    restoreProperty(window, "FileReader", original);

    const expected = `Failed to process attachment "bad.png": ${detail}`;
    await expect(universalAttachmentAdapter.send(pending)).rejects.toThrow(expected);
    expect(errorToast).toHaveBeenCalledWith(expected);
  });
});

describe("[universalAttachmentAdapter] remove", () => {
  const revokeObjectURL = jest.fn();

  beforeEach(() => {
    const original = Object.getOwnPropertyDescriptor(URL, "revokeObjectURL");
    Object.defineProperty(URL, "revokeObjectURL", { configurable: true, writable: true, value: revokeObjectURL });
    restoreProperty(URL, "revokeObjectURL", original);
  });

  it("revokes only blob: file parts", async () => {
    await universalAttachmentAdapter.remove({
      content: [
        { type: "file", data: "blob:one", mimeType: "x" },
        { type: "file", data: "data:two", mimeType: "x" },
        { type: "image", image: "blob:not-a-file-part" },
      ],
    } as any);
    expect(revokeObjectURL).toHaveBeenCalledTimes(1);
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:one");
  });

  it("does nothing for an attachment without content and swallows revoke errors", async () => {
    await universalAttachmentAdapter.remove({} as any);
    expect(revokeObjectURL).not.toHaveBeenCalled();

    revokeObjectURL.mockImplementation(() => {
      throw new Error("revoked");
    });
    await expect(
      universalAttachmentAdapter.remove({ content: [{ type: "file", data: "blob:x", mimeType: "x" }] } as any)
    ).resolves.toBeUndefined();
  });
});
