import { TextDecoder, TextEncoder } from "util";
import { createStreamMessageQueue, decodeStreamMessage, StreamMessageResult } from "./streamQueryMessage";

/** How the frames of a stream query's socket are read, and the order in which they are handed on. */
beforeAll(() => {
  // jsdom has neither of these, which every browser the application runs in has
  Object.assign(globalThis, { TextDecoder, TextEncoder });
  if (!Blob.prototype.text) {
    Blob.prototype.text = function (this: Blob) {
      return new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result as string);
        reader.onerror = () => reject(reader.error);
        reader.readAsText(this);
      });
    };
  }
});

const JSON_TEXT = '{"marker":"žluť"}';
const VALUE = { kind: "json", value: { marker: "žluť" } };
const bytes = () => new TextEncoder().encode(JSON_TEXT);

describe("decodeStreamMessage", () => {
  test.each([
    ["a text frame", () => JSON_TEXT],
    ["a Blob", () => new Blob([JSON_TEXT])],
    ["an ArrayBuffer", () => new Uint8Array(bytes()).buffer],
    ["a typed array", () => bytes()],
  ])("reads the JSON object of %s", async (_name, frame) => {
    await expect(decodeStreamMessage(frame())).resolves.toEqual(VALUE);
  });

  test("takes an array and null as data", async () => {
    await expect(decodeStreamMessage("[1]")).resolves.toEqual({ kind: "json", value: [1] });
    await expect(decodeStreamMessage("null")).resolves.toEqual({ kind: "json", value: null });
  });

  test.each(["42", '"x"', "true"])("ignores the JSON value %s", async (text) => {
    await expect(decodeStreamMessage(text)).resolves.toEqual({ kind: "ignored" });
  });

  test("reports text that is no JSON with the parser's message", async () => {
    const result = await decodeStreamMessage("not json");

    console.log("[streamQueryMessage]", result);
    expect(result.kind).toBe("invalid");
    expect((result as { error: string }).error).toContain("not json".slice(0, 2));
  });

  test("reports a frame of another type", async () => {
    await expect(decodeStreamMessage(7)).resolves.toEqual({ kind: "invalid", error: "unsupported frame type number" });
  });
});

/** A Blob whose text arrives only when `release` is called. */
function heldBlob(text: string | Error) {
  let release!: () => void;
  const blob = new Blob([]);
  blob.text = () =>
    new Promise<string>((resolve, reject) => {
      release = () => (typeof text === "string" ? resolve(text) : reject(text));
    });
  return { blob, release: () => release() };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("createStreamMessageQueue", () => {
  test("delivers a slow binary frame before the text frame that followed it", async () => {
    const delivered: StreamMessageResult[] = [];
    const queue = createStreamMessageQueue((result) => delivered.push(result));
    const first = heldBlob('{"n":1}');

    const one = queue(first.blob);
    const two = queue('{"n":2}');
    await flush();
    expect(delivered).toEqual([]);
    first.release();
    await Promise.all([one, two]);

    expect(delivered).toEqual([
      { kind: "json", value: { n: 1 } },
      { kind: "json", value: { n: 2 } },
    ]);
  });

  test("reports a frame that cannot be read and goes on with the next", async () => {
    const delivered: StreamMessageResult[] = [];
    const queue = createStreamMessageQueue((result) => delivered.push(result));
    const broken = heldBlob(new Error("unreadable"));

    const one = queue(broken.blob);
    const two = queue("[2]");
    await flush();
    broken.release();
    await Promise.all([one, two]);

    expect(delivered).toEqual([
      { kind: "invalid", error: "unreadable" },
      { kind: "json", value: [2] },
    ]);
  });

  test("goes on after a delivery that throws", async () => {
    const delivered: StreamMessageResult[] = [];
    const queue = createStreamMessageQueue((result) => {
      if (delivered.push(result) === 1) {
        throw new Error("handler failed");
      }
    });

    const one = queue("[1]");
    const two = queue("[2]");

    await expect(one).rejects.toThrow("handler failed");
    await two;
    expect(delivered).toHaveLength(2);
  });
});
