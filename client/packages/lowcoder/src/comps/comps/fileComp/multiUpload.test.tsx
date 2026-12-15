import { TextDecoder, TextEncoder } from "util";
import { act, fireEvent, render, waitFor } from "@testing-library/react";
import { useState } from "react";
import { DraggerUpload } from "./draggerUpload";
import { pendingUploads, Upload } from "./fileComp";

// resolveParsedValue decodes the file with it, and jsdom has none (as in fileComp.test.tsx)
global.TextDecoder = TextDecoder as typeof global.TextDecoder;

/**
 * What loading `xlsx` may take. `resolveParsedValue` imports it for every file (`fileComp.tsx:308`), so the first test
 * that encodes a file would otherwise pay for transforming and evaluating about 1 MB of source inside jest's 5000 ms
 * limit per test, which a cold cache on a busy machine exceeds.
 */
const LAZY_MODULE_LOAD_TIMEOUT_MS = 60_000;

beforeAll(async () => {
  await import("xlsx");
}, LAZY_MODULE_LOAD_TIMEOUT_MS);

// Issue #2220: "Upload Type = Multiple" kept only the last of the files selected together.

const FILE_COUNT = 3;
const BATCH_FILE_NAMES = ["a.txt", "b.txt", "c.txt"];
const FILE_CONTENT = "content";

// jsdom's File has no arrayBuffer(), which resolveValue relies on in the browser.
/** A file whose name starts with this is read slowly, so a second selection can arrive while its batch is still being encoded. */
const SLOW_FILE_PREFIX = "slow-";
const SLOW_ENCODING_MS = 200;
/** What a file made by `makeFiles` holds; the content of a file that is not listed is FILE_CONTENT. */
const CONTENT_OF = new WeakMap<File, string>();
if (!File.prototype.arrayBuffer) {
  File.prototype.arrayBuffer = function (this: File) {
    const buffer = new TextEncoder().encode(CONTENT_OF.get(this) ?? FILE_CONTENT).buffer as ArrayBuffer;
    const delay = this.name.startsWith(SLOW_FILE_PREFIX) ? SLOW_ENCODING_MS : 0;
    return new Promise<ArrayBuffer>((resolve) => setTimeout(() => resolve(buffer), delay));
  };
}

jest.mock("lowcoder-design/src/components/GlobalInstances", () => ({
  messageInstance: { error: jest.fn() },
}));

interface Committed {
  files: Array<{ uid: string; name: string }>;
  value: Array<string | null>;
  parsedValue: Array<any>;
}

/** Mimics the component tree: `dispatch` writes the committed state back into the props, as the real comp does. */
function Harness(props: { uploadType: "single" | "multiple"; onCommit: (c: Committed) => void; Variant: typeof DraggerUpload | typeof Upload; parseFiles?: boolean; maxFiles?: number; heldUpdates?: Array<() => void> }) {
  const [committed, setCommitted] = useState<Committed>({ files: [], value: [], parsedValue: [] });
  return (
    <props.Variant
      value={committed.value}
      files={committed.files}
      fileType={[]}
      showUploadList
      disabled={false}
      onEvent={() => Promise.resolve([])}
      style={{} as any}
      animationStyle={{} as any}
      parseFiles={props.parseFiles ?? false}
      parsedValue={committed.parsedValue}
      prefixIcon={<i />}
      suffixIcon={<i />}
      forceCapture={false}
      captureResolution="auto"
      minSize={0}
      maxSize={0}
      maxFiles={props.maxFiles ?? 0}
      fileNamePattern=""
      uploadType={props.uploadType}
      text="drop"
      autoHeight={false}
      dispatch={(action: any) => {
        const next = { ...committed } as Committed;
        const { value, files, parsedValue } = action.changes;
        next.value = value.value;
        next.files = files.value;
        if (parsedValue) next.parsedValue = parsedValue.value;
        // the real component tree follows a dispatch after a delay (ROOT_VIEW_UPDATE_DEBOUNCE): a test can hold the update back
        if (props.heldUpdates) {
          props.heldUpdates.push(() => setCommitted(next));
        } else {
          setCommitted(next);
        }
        props.onCommit(next);
      }}
    />
  );
}

/** antd swaps the file input for a new one after each selection, so it is looked up again for every selection. */
const fileInputOf = (container: HTMLElement) => container.querySelector("input[type=file]") as HTMLInputElement;

function makeFiles(names: string[], content: Record<string, string> = {}) {
  return names.map((name) => {
    const file = new File([content[name] ?? FILE_CONTENT], name, { type: "text/plain" });
    CONTENT_OF.set(file, content[name] ?? FILE_CONTENT);
    return file;
  });
}

describe("pendingUploads", () => {
  test("keeps done files that are not committed yet, with the uploading ones", () => {
    const list = [
      { uid: "1", status: "done" },
      { uid: "2", status: "uploading" },
      { uid: "3", status: "done" },
    ] as any[];
    const pending = pendingUploads(list, [{ uid: "3" }]);
    console.log("pending uids:", pending.map((f) => `${f.uid}:${f.status}`));
    expect(pending.map((f) => f.uid)).toEqual(["1", "2"]);
  });

  test("is empty when everything is committed and keeps a failed file", () => {
    expect(pendingUploads([{ uid: "1", status: "done" }] as any[], [{ uid: "1" }])).toEqual([]);
    expect(pendingUploads([{ uid: "9", status: "error" }] as any[], [])).toHaveLength(1);
  });
});

describe.each([["DraggerUpload", DraggerUpload], ["Upload (button)", Upload]] as const)("%s multiple files (#2220)", (_name, Variant) => {
  test("commits every file selected together", async () => {
    const commits: Committed[] = [];
    const { container } = render(<Harness Variant={Variant as any} uploadType="multiple" onCommit={(c) => commits.push(c)} />);
    const input = container.querySelector("input[type=file]") as HTMLInputElement;
    expect(input).not.toBeNull();
    expect(input.multiple).toBe(true);

    await act(async () => {
      fireEvent.change(input, { target: { files: makeFiles(BATCH_FILE_NAMES.slice(0, FILE_COUNT)) } });
    });

    await waitFor(() => expect(commits.length).toBeGreaterThan(0));
    const last = commits[commits.length - 1];
    console.log("committed files:", last.files.map((f) => f.name), "values:", last.value.length);
    expect(last.files.map((f) => f.name)).toEqual(BATCH_FILE_NAMES.slice(0, FILE_COUNT));
    expect(last.value).toHaveLength(FILE_COUNT);
  });

  test("single type still keeps one file", async () => {
    const commits: Committed[] = [];
    const { container } = render(<Harness Variant={Variant as any} uploadType="single" onCommit={(c) => commits.push(c)} />);
    const input = container.querySelector("input[type=file]") as HTMLInputElement;
    await act(async () => {
      fireEvent.change(input, { target: { files: makeFiles(["a.txt"]) } });
    });
    await waitFor(() => expect(commits.length).toBeGreaterThan(0));
    expect(commits[commits.length - 1].files.map((f) => f.name)).toEqual(["a.txt"]);
  });
});

/** `resolveValue` and `resolveParsedValue` each read a file once. */
const READS_PER_ENCODING = 2;
const SETTLE_AFTER_ENCODING_MS = SLOW_ENCODING_MS * 3;
const waitMs = (ms: number) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });

describe.each([["DraggerUpload", DraggerUpload], ["Upload (button)", Upload]] as const)("%s while a batch is still being encoded", (_name, Variant) => {
  test("a second batch selected meanwhile does not replace the first", async () => {
    const commits: Committed[] = [];
    const { container } = render(<Harness Variant={Variant as any} uploadType="multiple" onCommit={(c) => commits.push(c)} />);

    await act(async () => {
      fireEvent.change(fileInputOf(container), { target: { files: makeFiles([`${SLOW_FILE_PREFIX}a.txt`, "b.txt"]) } });
    });
    await act(async () => {
      fireEvent.change(fileInputOf(container), { target: { files: makeFiles(["c.txt"]) } });
    });
    await waitMs(SETTLE_AFTER_ENCODING_MS);

    const last = commits[commits.length - 1];
    console.log("committed after two batches:", last?.files.map((f) => f.name), "values:", last?.value.length);
    expect(last.files.map((f) => f.name)).toEqual([`${SLOW_FILE_PREFIX}a.txt`, "b.txt", "c.txt"]);
    expect(last.value).toHaveLength(3);
    // the batch that was superseded by the second selection does not dispatch on its own
    expect(commits).toHaveLength(1);
  });

  test("a file is encoded once however many selections wait for it", async () => {
    const reads: string[] = [];
    const original = File.prototype.arrayBuffer;
    File.prototype.arrayBuffer = function (this: File) {
      reads.push(this.name);
      return original.call(this);
    };
    try {
      const commits: Committed[] = [];
      const { container } = render(<Harness Variant={Variant as any} uploadType="multiple" onCommit={(c) => commits.push(c)} />);
      await act(async () => {
        fireEvent.change(fileInputOf(container), { target: { files: makeFiles([`${SLOW_FILE_PREFIX}a.txt`]) } });
      });
      await act(async () => {
        fireEvent.change(fileInputOf(container), { target: { files: makeFiles(["b.txt"]) } });
      });
      await act(async () => {
        fireEvent.change(fileInputOf(container), { target: { files: makeFiles(["c.txt"]) } });
      });
      await waitMs(SETTLE_AFTER_ENCODING_MS);

      console.log("reads:", reads);
      // two reads make one encoding: the base64 value and the parse; a file encoded again for every selection would be read four times
      expect(reads.filter((name) => name === `${SLOW_FILE_PREFIX}a.txt`)).toHaveLength(READS_PER_ENCODING);
      expect(commits[commits.length - 1].files.map((f) => f.name)).toEqual([`${SLOW_FILE_PREFIX}a.txt`, "b.txt", "c.txt"]);
    } finally {
      File.prototype.arrayBuffer = original;
    }
  });

  test("a file removed meanwhile is not brought back by the batch that is being encoded", async () => {
    const commits: Committed[] = [];
    const { container } = render(<Harness Variant={Variant as any} uploadType="multiple" onCommit={(c) => commits.push(c)} />);
    await act(async () => {
      fireEvent.change(fileInputOf(container), { target: { files: makeFiles(["first.txt"]) } });
    });
    await waitFor(() => expect(commits.length).toBeGreaterThan(0));
    expect(commits[commits.length - 1].files.map((f) => f.name)).toEqual(["first.txt"]);

    await act(async () => {
      fireEvent.change(fileInputOf(container), { target: { files: makeFiles([`${SLOW_FILE_PREFIX}second.txt`]) } });
    });
    const removeButton = container.querySelector(".ant-upload-list-item-actions button") as HTMLElement;
    expect(removeButton).not.toBeNull();
    await act(async () => {
      fireEvent.click(removeButton);
    });
    await waitMs(SETTLE_AFTER_ENCODING_MS);

    const last = commits[commits.length - 1];
    console.log("committed after the removal:", last.files.map((f) => f.name));
    expect(last.files.map((f) => f.name)).toEqual([`${SLOW_FILE_PREFIX}second.txt`]);
    expect(last.value).toHaveLength(1);
  });
});

describe("parsing switched on after an upload", () => {
  test("never publishes undefined in parsedValue", async () => {
    const commits: Committed[] = [];
    const { container, rerender } = render(<Harness Variant={DraggerUpload} uploadType="multiple" onCommit={(c) => commits.push(c)} />);
    await act(async () => {
      fireEvent.change(fileInputOf(container), { target: { files: makeFiles(["a.txt"]) } });
    });
    await waitFor(() => expect(commits.length).toBe(1));

    rerender(<Harness Variant={DraggerUpload} uploadType="multiple" onCommit={(c) => commits.push(c)} parseFiles />);
    await act(async () => {
      fireEvent.change(fileInputOf(container), { target: { files: makeFiles(["b.txt"]) } });
    });
    await waitFor(() => expect(commits.length).toBe(2));

    const parsed = commits[1].parsedValue;
    console.log("parsedValue:", parsed);
    expect(parsed).toHaveLength(2);
    expect(parsed.every((entry) => entry !== undefined)).toBe(true);
  });
});

describe.each([["DraggerUpload", DraggerUpload], ["Upload (button)", Upload]] as const)("%s, the maximum of files and the delay of the props", (_name, Variant) => {
  test("a file beyond the maximum leaves the list and is not committed later", async () => {
    const commits: Committed[] = [];
    const { container } = render(<Harness Variant={Variant as any} uploadType="multiple" maxFiles={2} onCommit={(c) => commits.push(c)} />);
    await act(async () => {
      fireEvent.change(fileInputOf(container), { target: { files: makeFiles(["a.txt", "b.txt", "c.txt"]) } });
    });
    await waitFor(() => expect(commits.length).toBe(1));
    expect(commits[0].files.map((f) => f.name)).toEqual(["b.txt", "c.txt"]);
    await waitFor(() => expect(container.querySelectorAll(".ant-upload-list-item")).toHaveLength(2));

    await act(async () => {
      fireEvent.change(fileInputOf(container), { target: { files: makeFiles(["d.txt"]) } });
    });
    await waitFor(() => expect(commits.length).toBe(2));

    console.log("committed with a maximum of two:", commits.map((c) => c.files.map((f) => f.name)));
    expect(commits[1].files.map((f) => f.name)).toEqual(["c.txt", "d.txt"]);
  });

  test("a selection made before the props follow the first commit builds on it", async () => {
    const commits: Committed[] = [];
    const held: Array<() => void> = [];
    const { container } = render(<Harness Variant={Variant as any} uploadType="multiple" heldUpdates={held} onCommit={(c) => commits.push(c)} />);
    await act(async () => {
      fireEvent.change(fileInputOf(container), { target: { files: makeFiles(["a.txt"]) } });
    });
    await waitFor(() => expect(commits.length).toBe(1));
    // the props are held back: they still show no file when the second selection is made
    expect(held).toHaveLength(1);
    await act(async () => {
      fireEvent.change(fileInputOf(container), { target: { files: makeFiles(["b.txt"]) } });
    });
    await waitFor(() => expect(commits.length).toBe(2));
    await act(async () => {
      held.forEach((update) => update());
    });

    const last = commits[commits.length - 1];
    console.log("committed through a held props update:", last.files.map((f) => f.name));
    expect(last.files.map((f) => f.name)).toEqual(["a.txt", "b.txt"]);
    expect(last.value).toHaveLength(2);
  });
});

describe("parsing switched off and on between uploads", () => {
  const JSON_OF = (name: string) => JSON.stringify({ file: name });

  test("parsedValue stays aligned with the files", async () => {
    const commits: Committed[] = [];
    const harness = (parseFiles: boolean) => <Harness Variant={DraggerUpload} uploadType="multiple" onCommit={(c) => commits.push(c)} parseFiles={parseFiles} />;
    const { container, rerender } = render(harness(true));
    const uploads = [["a.txt", true], ["b.txt", false], ["c.txt", true]] as const;
    for (const [index, [name, parseFiles]] of uploads.entries()) {
      rerender(harness(parseFiles));
      await act(async () => {
        fireEvent.change(fileInputOf(container), { target: { files: makeFiles([name], { [name]: JSON_OF(name) }) } });
      });
      await waitFor(() => expect(commits.length).toBe(index + 1));
    }

    console.log("parsedValue after each upload:", commits.map((c) => c.parsedValue));
    expect(commits[0].parsedValue).toEqual([{ file: "a.txt" }]);
    // parsing is off: the commit publishes an empty parsedValue (the files are still parsed, the flag decides what is published), so a.txt's result cannot sit at the index of another file
    expect(commits[1].parsedValue).toEqual([]);
    expect(commits[2].files.map((f) => f.name)).toEqual(["a.txt", "b.txt", "c.txt"]);
    expect(commits[2].parsedValue).toEqual([null, null, { file: "c.txt" }]);
  });
});
