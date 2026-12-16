// The file comp end to end (button and drag area): what a selected file does to the comp's value, files and parsedValue,
// how a file is refused, the methods that clear it, the camera capture and the property panel. The helpers of the upload
// state itself (pendingUploads, the batches) are in multiUpload.test.tsx; the parser in fileComp.test.tsx.
import "comps";
import copy from "copy-to-clipboard";
import { TextDecoder, TextEncoder } from "util";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { customAction } from "lowcoder-core";
import { sectionNames } from "lowcoder-design";
import { messageInstance } from "lowcoder-design/src/components/GlobalInstances";
import { trans } from "i18n";
import { FileComp, commonProps, maxFilesOf, resolveParsedValue, resolveValue, validateFile } from "comps/comps/fileComp/fileComp";
import { renderCompView, renderPropertyView } from "test/compHarness.test.helpers";
import { registerRestorer, restoreProperty } from "test/teardown.test.helpers";
import { stubMatchMedia } from "test/browser.test.helpers";
import { setupUser } from "test/user.test.helpers";

// resolveParsedValue decodes the file with it, and jsdom has none: it is put there for each test and taken away after
beforeEach(() => {
  restoreProperty(global, "TextDecoder", Object.getOwnPropertyDescriptor(global, "TextDecoder"));
  global.TextDecoder = TextDecoder as typeof global.TextDecoder;
});

jest.mock("copy-to-clipboard");
jest.mock("lowcoder-design/src/components/GlobalInstances", () => ({
  messageInstance: { error: jest.fn() },
}));
// the camera boundary, as in ImageCaptureModal.test.tsx
jest.mock("react-webcam", () => {
  const React = require("react");
  const Webcam = React.forwardRef((_props: any, ref: any) => {
    React.useImperativeHandle(ref, () => ({ getScreenshot: () => "data:image/jpeg;base64,SCREENSHOT" }));
    return React.createElement("div", { "data-testid": "camera" });
  });
  return { __esModule: true, default: Webcam };
});

/** What loading `xlsx` may take: the first encoded file imports it (`fileComp.tsx:308`), about 1 MB of source. */
const LAZY_MODULE_LOAD_TIMEOUT_MS = 60_000;
beforeAll(async () => {
  await import("xlsx");
}, LAZY_MODULE_LOAD_TIMEOUT_MS);

// jsdom's File has no arrayBuffer(); the browser's reads the bytes, so this one reads them through FileReader
const originalArrayBuffer = Object.getOwnPropertyDescriptor(File.prototype, "arrayBuffer");
beforeAll(() => {
  if (!originalArrayBuffer) {
    File.prototype.arrayBuffer = function (this: File) {
      return new Promise<ArrayBuffer>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result as ArrayBuffer);
        reader.onerror = () => reject(reader.error);
        reader.readAsArrayBuffer(this);
      });
    };
  }
});
afterAll(() => {
  if (!originalArrayBuffer) delete (File.prototype as any).arrayBuffer;
});

const KB = 1024;
const ERR_EMPTY = "Upload Failed. The File Size Is Empty.";
const ERR_SIZE = "Upload Failed. The File Size Exceeds the Limit.";
const ERR_PATTERN = "Upload Failed. The File Name Does Not Match the Required Pattern.";
const errorMessages = () => (messageInstance.error as jest.Mock).mock.calls.map((call) => call[0]);
const firedEvents = () => (copy as unknown as jest.Mock).mock.calls.map((args) => args[0] as string);
const events = (...names: string[]) => names.map((name) => ({ name, handler: { compType: "copyToClipboard", comp: { value: name } } }));
const base64 = (text: string) => Buffer.from(text).toString("base64");

describe("validateFile", () => {
  it("accepts a file that meets every limit", () => {
    expect(validateFile({ name: "a.png", size: 5 * KB }, { minSize: KB, maxSize: 10 * KB, fileNamePattern: "\\.png$" })).toBe(true);
    expect(errorMessages()).toEqual([]);
  });

  it("accepts any size when no limit is set", () => {
    expect(validateFile({ name: "a.txt", size: 1 }, {})).toBe(true);
  });

  it.each([
    { label: "no size", file: { name: "e.txt" } },
    { label: "size 0", file: { name: "e.txt", size: 0 } },
  ])("refuses a file with $label", ({ file }) => {
    expect(validateFile(file, {})).not.toBe(true);
    expect(errorMessages()).toEqual([`e.txt ${ERR_EMPTY}`]);
  });

  it.each([
    { label: "below the minimum", size: KB - 1 },
    { label: "above the maximum", size: 10 * KB + 1 },
  ])("refuses a file $label and names it", ({ size }) => {
    expect(validateFile({ name: "s.bin", size }, { minSize: KB, maxSize: 10 * KB })).not.toBe(true);
    expect(errorMessages()).toEqual([`s.bin ${ERR_SIZE}`]);
  });

  it("accepts the sizes at the limits", () => {
    expect(validateFile({ name: "s.bin", size: KB }, { minSize: KB, maxSize: 10 * KB })).toBe(true);
    expect(validateFile({ name: "s.bin", size: 10 * KB }, { minSize: KB, maxSize: 10 * KB })).toBe(true);
  });

  it("refuses a name that does not match the pattern", () => {
    expect(validateFile({ name: "a.exe", size: KB }, { fileNamePattern: "\\.png$" })).not.toBe(true);
    expect(errorMessages()).toEqual([`a.exe ${ERR_PATTERN}`]);
  });

  it("refuses every file, with the reason, when the pattern is not a regular expression", () => {
    expect(validateFile({ name: "a.png", size: KB }, { fileNamePattern: "(" })).not.toBe(true);
    expect(errorMessages()).toHaveLength(1);
    expect(errorMessages()[0]).toContain("Invalid File Name Pattern: ");
    expect(errorMessages()[0]).toContain("SyntaxError");
  });
});

describe("maxFilesOf", () => {
  it.each([
    { uploadType: "single", maxFiles: 5, expected: 1 },
    { uploadType: "multiple", maxFiles: 5, expected: 5 },
    { uploadType: "directory", maxFiles: 0, expected: 100 },
    { uploadType: "multiple", maxFiles: -3, expected: 100 },
  ] as const)("$uploadType with maxFiles $maxFiles keeps at most $expected", ({ uploadType, maxFiles, expected }) => {
    expect(maxFilesOf({ uploadType, maxFiles })).toBe(expected);
  });
});

describe("commonProps", () => {
  const props = (uploadType: "single" | "multiple" | "directory") =>
    commonProps({ fileType: [".png", ".jpg"], showUploadList: true, uploadType } as any);

  it("joins the file types for accept and sets multiple and directory by the upload type", () => {
    expect(props("single")).toMatchObject({ accept: ".png,.jpg", multiple: false, directory: false, showUploadList: true });
    expect(props("multiple")).toMatchObject({ multiple: true, directory: false });
    expect(props("directory")).toMatchObject({ multiple: false, directory: true });
  });

  it("answers the upload request with success instead of sending the file anywhere", () => {
    const onSuccess = jest.fn();
    props("single").customRequest!({ onSuccess } as any);
    expect(onSuccess).toHaveBeenCalledWith({});
    expect(() => props("single").customRequest!({} as any)).not.toThrow();
  });
});

describe("resolveValue and resolveParsedValue of unreadable files", () => {
  const fileWith = (read: () => Promise<ArrayBuffer>, type = "text/plain") => ({ originFileObj: { arrayBuffer: read, type } }) as any;
  // an ArrayBuffer made in the test's own realm: xlsx tells a buffer from a string by `instanceof ArrayBuffer`, which the
  // buffer of Node's TextEncoder (another realm in jest's jsdom) fails
  const bytesOf = (text: string) => () => {
    const bytes = new TextEncoder().encode(text);
    const buffer = new ArrayBuffer(bytes.length);
    new Uint8Array(buffer).set(bytes);
    return Promise.resolve(buffer);
  };

  it("gives null for an entry without a file object, and base64 for one with", async () => {
    expect(await resolveValue([{} as any, fileWith(bytesOf("abc"))])).toEqual([null, base64("abc")]);
    expect(await resolveParsedValue([{} as any])).toEqual([null]);
  });

  it("gives null for a file that cannot be read", async () => {
    const failing = fileWith(() => Promise.reject(new Error("unreadable")));
    expect(await resolveValue([failing])).toEqual([null]);
    expect(await resolveParsedValue([failing])).toEqual([null]);
  });

  it("gives null for a text that is empty or not JSON, and the object for JSON", async () => {
    expect(await resolveParsedValue([fileWith(bytesOf(""))])).toEqual([null]);
    expect(await resolveParsedValue([fileWith(bytesOf("not json"))])).toEqual([null]);
    expect(await resolveParsedValue([fileWith(bytesOf('{"a":1}'), "application/json")])).toEqual([{ a: 1 }]);
  });

  it("parses a csv file by its type", async () => {
    expect(await resolveParsedValue([fileWith(bytesOf("id,name\n1,Ada"), "text/csv")])).toEqual([[{ id: "1", name: "Ada" }]]);
  });
});

// ---- the comp ----------------------------------------------------------------------------------------------------

const fileInput = (container: HTMLElement) => container.querySelector("input[type=file]") as HTMLInputElement;
const makeFile = (name: string, content = "content", type = "text/plain") => new File([content], name, { type });
const select = (container: HTMLElement, ...files: File[]) =>
  act(async () => {
    fireEvent.change(fileInput(container), { target: { files } });
  });
const exposed = (rendered: Awaited<ReturnType<typeof renderCompView>>) => (rendered.comp() as any).exposingValues as Record<string, any>;
const callMethod = (rendered: Awaited<ReturnType<typeof renderCompView>>, methodName: string, ...params: unknown[]) =>
  act(async () => {
    rendered.dispatch(customAction({ type: "execute", methodName, params } as any, false));
  });

beforeEach(() => {
  stubMatchMedia(false);
});

describe("FileComp size limits", () => {
  it.each([
    { text: "1kb", bytes: KB },
    { text: "2 MB", bytes: 2 * KB * KB },
    { text: "3", bytes: 3 },
    { text: " ", bytes: 0 },
    { text: "1GB", bytes: KB * KB * KB },
    { text: "5 tb", bytes: 5 * KB * KB * KB * KB },
    { text: "not a size", bytes: 0 },
  ])("reads '$text' as $bytes bytes", async ({ text, bytes }) => {
    const rendered = await renderCompView(FileComp, { maxSize: text, minSize: text } as any);
    expect((rendered.comp() as any).children.maxSize.getView()).toBe(bytes);
    expect((rendered.comp() as any).children.minSize.getView()).toBe(bytes);
  });

  it("takes a number as bytes", async () => {
    const rendered = await renderCompView(FileComp, { maxSize: "{{2048}}" } as any);
    expect((rendered.comp() as any).children.maxSize.getView()).toBe(2048);
  });
});

describe("FileComp button", () => {
  it("shows its text, its prefix icon and is not disabled", async () => {
    await renderCompView(FileComp, { text: "Pick", tabIndex: "3" } as any);
    const button = screen.getByRole("button", { name: /Pick/ });
    expect(button).toBeEnabled();
    expect(button).toHaveAttribute("tabindex", "3");
  });

  it("is disabled when asked to", async () => {
    await renderCompView(FileComp, { text: "Pick", disabled: "true" } as any);
    expect(screen.getByRole("button")).toBeDisabled();
  });

  it("has no content when it has no text and no icon", async () => {
    await renderCompView(FileComp, { text: "", prefixIcon: "", suffixIcon: "" } as any);
    expect(screen.getByRole("button").querySelector("span")).toBeNull();
  });

  it("shows the text and both icons", async () => {
    await renderCompView(FileComp, { text: "Pick", suffixIcon: "/icon:solid/AngleUp" } as any);
    expect(screen.getByRole("button").querySelectorAll("span > span").length).toBeGreaterThanOrEqual(2);
  });

  it("is a multiple upload for the type multiple, a directory upload for directory", async () => {
    const multiple = await renderCompView(FileComp, { uploadType: "multiple" } as any);
    expect(fileInput(multiple.view.container).multiple).toBe(true);
    multiple.unmount();
    const directory = await renderCompView(FileComp, { uploadType: "directory" } as any);
    expect(fileInput(directory.view.container).hasAttribute("webkitdirectory")).toBe(true);
  });

  it("limits the accepted types", async () => {
    const rendered = await renderCompView(FileComp, { fileType: '[".png", ".jpg"]' } as any);
    expect(fileInput(rendered.view.container).accept).toBe(".png,.jpg");
  });
});

describe("FileComp selecting files", () => {
  it("exposes the value, the file data and the parsed value of a json file and fires change and parse", async () => {
    const rendered = await renderCompView(FileComp, { parseFiles: true, onEvent: events("change", "parse") } as any);
    const content = '{"id": 7}';
    await select(rendered.view.container, makeFile("data.json", content, "application/json"));
    await waitFor(() => expect(exposed(rendered).files).toHaveLength(1));
    await rendered.settle();
    expect(exposed(rendered).value).toEqual([base64(content)]);
    expect(exposed(rendered).parsedValue).toEqual([{ id: 7 }]);
    expect(exposed(rendered).files[0]).toMatchObject({ name: "data.json", type: "application/json", size: content.length });
    expect(firedEvents()).toEqual(["change", "parse"]);
    expect(screen.getByText("data.json")).toBeInTheDocument();
  });

  it("keeps parsedValue empty when parsing is off", async () => {
    const rendered = await renderCompView(FileComp, { onEvent: events("change") } as any);
    await select(rendered.view.container, makeFile("data.json", '{"id": 7}', "application/json"));
    await waitFor(() => expect(exposed(rendered).files).toHaveLength(1));
    expect(exposed(rendered).parsedValue).toEqual([]);
  });

  it("keeps only the last file for the single type", async () => {
    const rendered = await renderCompView(FileComp, {} as any);
    await select(rendered.view.container, makeFile("first.txt"));
    await waitFor(() => expect(exposed(rendered).files.map((f: any) => f.name)).toEqual(["first.txt"]));
    await select(rendered.view.container, makeFile("second.txt"));
    await waitFor(() => expect(exposed(rendered).files.map((f: any) => f.name)).toEqual(["second.txt"]));
  });

  it.each([
    { label: "an empty file", file: makeFile("e.txt", ""), message: `e.txt ${ERR_EMPTY}` },
    { label: "a file above the maximum", file: makeFile("big.txt", "x".repeat(20)), message: `big.txt ${ERR_SIZE}`, extra: { maxSize: "10" } },
    { label: "a file below the minimum", file: makeFile("tiny.txt", "x"), message: `tiny.txt ${ERR_SIZE}`, extra: { minSize: "10" } },
    { label: "a name that does not match", file: makeFile("a.exe", "data"), message: `a.exe ${ERR_PATTERN}`, extra: { fileNamePattern: "\\.png$" } },
  ])("refuses $label with a message and does not take it", async ({ file, message, extra }) => {
    const rendered = await renderCompView(FileComp, { ...(extra ?? {}), onEvent: events("change") } as any);
    await select(rendered.view.container, file);
    await waitFor(() => expect(errorMessages()).toContain(message));
    expect(exposed(rendered).files).toEqual([]);
    expect(firedEvents()).toEqual([]);
  });

  it("removes a file from the list: value, files and parsedValue lose it and change fires", async () => {
    const user = setupUser();
    const rendered = await renderCompView(FileComp, { uploadType: "multiple", parseFiles: true, onEvent: events("change") } as any);
    await select(rendered.view.container, makeFile("a.txt", '{"a":1}'), makeFile("b.txt", '{"b":2}'));
    await waitFor(() => expect(exposed(rendered).files).toHaveLength(2));
    await rendered.settle();
    (copy as unknown as jest.Mock).mockClear();
    await user.click(rendered.view.container.querySelectorAll(".ant-upload-list-item-actions button")[0] as HTMLElement);
    await rendered.settle();
    expect(exposed(rendered).files.map((f: any) => f.name)).toEqual(["b.txt"]);
    expect(exposed(rendered).value).toEqual([base64('{"b":2}')]);
    expect(exposed(rendered).parsedValue).toEqual([{ b: 2 }]);
    expect(firedEvents()).toEqual(["change"]);
  });

  it("hides the upload list when asked to", async () => {
    const rendered = await renderCompView(FileComp, { showUploadList: false } as any);
    await select(rendered.view.container, makeFile("hidden.txt"));
    await waitFor(() => expect(exposed(rendered).files).toHaveLength(1));
    expect(screen.queryByText("hidden.txt")).toBeNull();
  });
});

describe("FileComp methods", () => {
  async function withThreeFiles() {
    const rendered = await renderCompView(FileComp, { uploadType: "multiple", parseFiles: true } as any);
    await select(rendered.view.container, makeFile("a.txt", '{"n":1}'), makeFile("b.txt", '{"n":2}'), makeFile("c.txt", '{"n":3}'));
    await waitFor(() => expect(exposed(rendered).files).toHaveLength(3));
    await rendered.settle();
    return rendered;
  }
  const names = (rendered: Awaited<ReturnType<typeof renderCompView>>) => exposed(rendered).files.map((f: any) => f.name);

  it("clearValue empties value, files and parsedValue", async () => {
    const rendered = await withThreeFiles();
    await callMethod(rendered, "clearValue");
    await rendered.settle();
    expect(exposed(rendered)).toMatchObject({ value: [], files: [], parsedValue: [] });
  });

  it("clearValueAt removes the file at the index from all three", async () => {
    const rendered = await withThreeFiles();
    await callMethod(rendered, "clearValueAt", 1);
    await rendered.settle();
    expect(names(rendered)).toEqual(["a.txt", "c.txt"]);
    expect(exposed(rendered).value).toEqual([base64('{"n":1}'), base64('{"n":3}')]);
    expect(exposed(rendered).parsedValue).toEqual([{ n: 1 }, { n: 3 }]);
  });

  it.each([{ index: -1 }, { index: 3 }])("clearValueAt ignores the index $index", async ({ index }) => {
    const rendered = await withThreeFiles();
    await callMethod(rendered, "clearValueAt", index);
    await rendered.settle();
    expect(names(rendered)).toEqual(["a.txt", "b.txt", "c.txt"]);
  });
});

describe("FileComp drag area", () => {
  it("shows the default texts and the folder icon", async () => {
    await renderCompView(FileComp, { uploadMode: "dragArea", prefixIcon: "" } as any);
    // the text field falls back to its own default, so the text of an empty drag area is that default
    expect(screen.getByText(trans("file.upload"))).toBeInTheDocument();
    expect(screen.getByText(trans("file.dragAreaHint"))).toBeInTheDocument();
    expect(screen.getByText("📁")).toBeInTheDocument();
  });

  it("shows its own text and hint and a custom icon instead of the folder", async () => {
    await renderCompView(FileComp, { uploadMode: "dragArea", text: "Drop it", dragHintText: "Any file", prefixIcon: "/icon:solid/AngleUp" } as any);
    expect(screen.getByText("Drop it")).toBeInTheDocument();
    expect(screen.getByText("Any file")).toBeInTheDocument();
    expect(screen.queryByText("📁")).toBeNull();
  });

  it("takes a file dropped on the area", async () => {
    const rendered = await renderCompView(FileComp, { uploadMode: "dragArea" } as any);
    // the drop handler is on the element inside the drag area that also holds the file input
    const area = fileInput(rendered.view.container).parentElement as HTMLElement;
    await act(async () => {
      fireEvent.drop(area, { dataTransfer: { files: [makeFile("dragged.txt")], types: ["Files"] } });
    });
    await waitFor(() => expect(exposed(rendered).files.map((f: any) => f.name)).toEqual(["dragged.txt"]));
  });
});

describe("FileComp camera capture", () => {
  const CAPTURED_BYTES = "photo-bytes";
  beforeEach(() => {
    restoreProperty(globalThis, "fetch", Object.getOwnPropertyDescriptor(globalThis, "fetch"));
    (globalThis as any).fetch = jest.fn(async () => ({ blob: async () => new Blob([CAPTURED_BYTES], { type: "image/jpeg" }) }));
  });
  const setWidth = (width: number) => {
    restoreProperty(window, "innerWidth", Object.getOwnPropertyDescriptor(window, "innerWidth"));
    Object.defineProperty(window, "innerWidth", { configurable: true, writable: true, value: width });
  };
  const DESKTOP_WIDTH = 1024;
  const MOBILE_WIDTH = 400;

  it("opens the camera instead of the file dialog on a desktop and takes the photo as image.jpg", async () => {
    const user = setupUser();
    setWidth(DESKTOP_WIDTH);
    const rendered = await renderCompView(FileComp, { forceCapture: true, text: "Shoot", onEvent: events("change") } as any);
    expect(fileInput(rendered.view.container)).toHaveAttribute("capture");
    await user.click(screen.getByRole("button", { name: /Shoot/ }));
    await screen.findByTestId("camera");
    await user.click(screen.getByRole("button", { name: trans("file.capture") }));
    await user.click(screen.getByRole("button", { name: trans("file.usePhoto") }));
    await waitFor(() => expect(exposed(rendered).files).toHaveLength(1));
    expect((globalThis as any).fetch).toHaveBeenCalledWith("data:image/jpeg;base64,SCREENSHOT");
    expect(exposed(rendered).files[0]).toMatchObject({ name: "image.jpg", type: "image/jpeg", size: CAPTURED_BYTES.length });
    expect(exposed(rendered).value).toEqual([base64(CAPTURED_BYTES)]);
    expect(screen.queryByTestId("camera")).toBeNull();
  });

  it("does not open the camera on a phone, where the file dialog takes the photo", async () => {
    const user = setupUser();
    setWidth(MOBILE_WIDTH);
    await renderCompView(FileComp, { forceCapture: true, text: "Shoot" } as any);
    await user.click(screen.getByRole("button", { name: /Shoot/ }));
    expect(screen.queryByTestId("camera")).toBeNull();
  });

  it("does not open the camera when capture is not forced", async () => {
    const user = setupUser();
    setWidth(DESKTOP_WIDTH);
    await renderCompView(FileComp, { text: "Pick" } as any);
    await user.click(screen.getByRole("button", { name: /Pick/ }));
    expect(screen.queryByTestId("camera")).toBeNull();
  });

  it("drag area: an overlay opens the camera on a desktop and takes the photo", async () => {
    const user = setupUser();
    setWidth(DESKTOP_WIDTH);
    const rendered = await renderCompView(FileComp, { uploadMode: "dragArea", forceCapture: true } as any);
    const overlay = rendered.view.container.querySelector(".ant-upload-drag-container > div");
    expect(overlay).not.toBeNull();
    await user.click(overlay as HTMLElement);
    await screen.findByTestId("camera");
    await user.click(screen.getByRole("button", { name: trans("file.capture") }));
    await user.click(screen.getByRole("button", { name: trans("file.usePhoto") }));
    await waitFor(() => expect(exposed(rendered).files.map((f: any) => f.name)).toEqual(["image.jpg"]));
  });

  it("drag area: has no overlay on a phone", async () => {
    setWidth(MOBILE_WIDTH);
    const rendered = await renderCompView(FileComp, { uploadMode: "dragArea", forceCapture: true } as any);
    expect(rendered.view.container.querySelector(".ant-upload-drag-container")).not.toBeNull();
    expect(rendered.view.container.querySelector(".ant-upload-drag-container > div")).toBeNull();
  });
});

describe("FileComp auto height", () => {
  it.each([
    { setting: "auto", expected: true },
    { setting: "fixed", expected: false },
  ])("autoHeight() is $expected for $setting", async ({ setting, expected }) => {
    const rendered = await renderCompView(FileComp, { autoHeight: setting } as any);
    expect((rendered.comp() as any).autoHeight()).toBe(expected);
  });
});

describe("FileComp property view", () => {
  it("offers the basic, validation, interaction and advanced sections and the style sections", async () => {
    await renderPropertyView(FileComp, {} as any);
    for (const section of [sectionNames.basic, sectionNames.validation, sectionNames.interaction, sectionNames.advanced]) {
      expect(screen.getAllByText(section).length).toBeGreaterThan(0);
    }
    expect(screen.getAllByText(sectionNames.style).length).toBeGreaterThan(0);
  });

  it("offers max files only for a multiple or directory upload", async () => {
    const single = await renderPropertyView(FileComp, { uploadType: "single" } as any);
    expect(screen.queryByText(trans("file.maxFiles"))).toBeNull();
    single.view.unmount();
    await renderPropertyView(FileComp, { uploadType: "multiple" } as any);
    expect(screen.getByText(trans("file.maxFiles"))).toBeInTheDocument();
  });

  it("offers the drag hint text only in the drag area mode", async () => {
    const button = await renderPropertyView(FileComp, { uploadMode: "button" } as any);
    expect(screen.queryByText(trans("file.dragHintText"))).toBeNull();
    button.view.unmount();
    await renderPropertyView(FileComp, { uploadMode: "dragArea" } as any);
    expect(screen.getByText(trans("file.dragHintText"))).toBeInTheDocument();
  });

  it("offers the capture resolution only when capture is forced", async () => {
    const off = await renderPropertyView(FileComp, { forceCapture: false } as any);
    expect(screen.queryByText(trans("file.captureResolution"))).toBeNull();
    off.view.unmount();
    await renderPropertyView(FileComp, { forceCapture: true } as any);
    expect(screen.getByText(trans("file.captureResolution"))).toBeInTheDocument();
  });

  it("shows only the style sections in the layout mode and only the logic sections in the logic mode", async () => {
    const layout = await renderPropertyView(FileComp, {} as any, { editorModeStatus: "layout" });
    expect(screen.queryByText(sectionNames.validation)).toBeNull();
    expect(screen.getAllByText(sectionNames.style).length).toBeGreaterThan(0);
    layout.view.unmount();
    await renderPropertyView(FileComp, {} as any, { editorModeStatus: "logic" });
    expect(screen.getAllByText(sectionNames.validation).length).toBeGreaterThan(0);
    expect(screen.queryByText(sectionNames.animationStyle)).toBeNull();
  });
});
