import { TextDecoder, TextEncoder } from "util";
import { Buffer } from "buffer";
import {
  createStreamMessageQueue,
  decodeStreamMessage,
  sniffMimeType,
  STREAM_BINARY_FRAME_MAX_BYTES,
  StreamMessageResult,
} from "./streamQueryMessage";

/** How the frames of a stream query's socket are read, and the order in which they are handed on. */
beforeAll(() => {
  // jsdom has none of these, which every browser the application runs in has
  Object.assign(globalThis, { TextDecoder, TextEncoder });
  if (!Blob.prototype.arrayBuffer) {
    Blob.prototype.arrayBuffer = function (this: Blob) {
      return new Promise<ArrayBuffer>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result as ArrayBuffer);
        reader.onerror = () => reject(reader.error);
        reader.readAsArrayBuffer(this);
      });
    };
  }
});

const JSON_TEXT = '{"marker":"žluť"}';
const VALUE = { kind: "json", value: { marker: "žluť" } };
const bytes = () => new TextEncoder().encode(JSON_TEXT);

/** The 8x8 red PNG of `e2e/src/media.ts` (`PNG_RED`), without its `data:` prefix. */
const PNG_RED_BASE64 = "iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEklEQVR4nGP4z8CAFWEXHbQSACj/P8Fu7N9hAAAAAElFTkSuQmCC";
const OCTET_STREAM = "application/octet-stream";
/** The 8 bytes ComfyUI puts before an image: event type 1, image format 2 (PNG). */
const COMFY_HEADER = [0, 0, 0, 1, 0, 0, 0, 2];
/** How much of a frame or of its base64 the log shows. */
const LOGGED_CHARACTERS = 16;

const pngBytes = () => new Uint8Array(Buffer.from(PNG_RED_BASE64, "base64"));

/** A frame as the log shows it: its type, its size and its first bytes or characters. */
function describeFrame(frame: unknown): string {
  if (typeof frame === "string") {
    return `text(${frame.length}) ${JSON.stringify(frame.slice(0, 40))}`;
  }
  if (frame instanceof Blob) {
    return `Blob(${frame.size} bytes)`;
  }
  if (frame instanceof ArrayBuffer || ArrayBuffer.isView(frame)) {
    const view = ArrayBuffer.isView(frame)
      ? new Uint8Array(frame.buffer, frame.byteOffset, frame.byteLength)
      : new Uint8Array(frame);
    return `${frame.constructor.name}(${view.byteLength} bytes) [${Array.from(view.subarray(0, LOGGED_CHARACTERS)).join(",")}]`;
  }
  return `${typeof frame} ${String(frame)}`;
}

/** A result as the log shows it, long base64 and long strings shortened. */
function describeResult(result: unknown): string {
  return JSON.stringify(result, (key, value) =>
    typeof value === "string" && value.length > 80 ? `${value.slice(0, LOGGED_CHARACTERS)}...(${value.length} characters)` : value,
  );
}

const log = (input: string, result: unknown) =>
  console.log("[streamQueryMessage]", `input: ${input}`, `result: ${describeResult(result)}`);

/** Decodes one frame and logs it with its result, before the caller asserts. */
async function decode(frame: unknown, input = describeFrame(frame)): Promise<StreamMessageResult> {
  const result = await decodeStreamMessage(frame);
  log(input, result);
  return result;
}

const binaryValue = (type: string, content: Uint8Array) => ({
  kind: "binary",
  value: { binary: true, type, size: content.byteLength, base64: Buffer.from(content).toString("base64") },
});

describe("decodeStreamMessage", () => {
  test.each([
    ["a text frame", () => JSON_TEXT],
    ["a Blob", () => new Blob([JSON_TEXT])],
    ["an ArrayBuffer", () => new Uint8Array(bytes()).buffer],
    ["a typed array", () => bytes()],
  ])("reads the JSON object of %s", async (_name, frame) => {
    const result = await decode(frame());

    expect(result).toEqual(VALUE);
  });

  test.each([
    ["[1]", [1]],
    ["null", null],
  ])("takes %s as data", async (text, value) => {
    const result = await decode(text);

    expect(result).toEqual({ kind: "json", value });
  });

  test.each(["42", '"x"', "true"])("ignores the JSON value %s", async (text) => {
    const result = await decode(text);

    expect(result).toEqual({ kind: "ignored" });
  });

  test("ignores a binary frame holding a JSON number", async () => {
    const result = await decode(new TextEncoder().encode("42"));

    expect(result).toEqual({ kind: "ignored" });
  });

  test("reports text that is no JSON with the parser's message", async () => {
    const result = await decode("not json");

    expect(result.kind).toBe("invalid");
    expect((result as { error: string }).error).toContain("not json".slice(0, 2));
  });

  test("reports a frame of another type", async () => {
    const result = await decode(7);

    expect(result).toEqual({ kind: "invalid", error: "unsupported frame type number" });
  });

  test.each([
    ["a typed array", () => pngBytes()],
    ["an ArrayBuffer", () => pngBytes().buffer],
    ["a Blob", () => new Blob([pngBytes()])],
  ])("hands over the PNG of %s as binary data", async (_name, frame) => {
    const result = await decode(frame());

    expect(result).toEqual({
      kind: "binary",
      value: { binary: true, type: "image/png", size: pngBytes().byteLength, base64: PNG_RED_BASE64 },
    });
  });

  test("takes only the window of a view into a larger buffer", async () => {
    const buffer = new Uint8Array([1, 2, 0xff, 0xd8, 0xff, 9]).buffer;
    const view = new DataView(buffer, 2, 3);

    const result = await decode(view);

    expect(result).toEqual(binaryValue("image/jpeg", new Uint8Array([0xff, 0xd8, 0xff])));
  });

  test("keeps a header before an image in the bytes, as of an unknown type", async () => {
    const result = await decode(new Uint8Array([...COMFY_HEADER, ...Array.from(pngBytes())]));

    expect(result).toMatchObject({ kind: "binary", value: { type: OCTET_STREAM, size: COMFY_HEADER.length + pngBytes().byteLength } });
    const { base64 } = (result as Extract<StreamMessageResult, { kind: "binary" }>).value;
    const image = Buffer.from(base64, "base64").subarray(COMFY_HEADER.length);
    log(`the base64 without ${COMFY_HEADER.length} header bytes`, image.toString("base64"));
    expect(image.toString("base64")).toBe(PNG_RED_BASE64);
  });

  test("hands over binary UTF-8 text that is no JSON as binary data", async () => {
    const content = new TextEncoder().encode("hello");

    const result = await decode(content);

    expect(result).toEqual(binaryValue(OCTET_STREAM, content));
  });

  test("hands over an empty binary frame as binary data", async () => {
    const result = await decode(new ArrayBuffer(0));

    expect(result).toEqual(binaryValue(OCTET_STREAM, new Uint8Array(0)));
  });

  test("hands over a binary frame of exactly the limit", async () => {
    const result = await decode(new Uint8Array(STREAM_BINARY_FRAME_MAX_BYTES).fill(0xff));

    expect(result).toMatchObject({ kind: "binary", value: { type: OCTET_STREAM, size: STREAM_BINARY_FRAME_MAX_BYTES } });
  });

  test("refuses a binary frame one byte above the limit", async () => {
    const result = await decode(new Uint8Array(STREAM_BINARY_FRAME_MAX_BYTES + 1).fill(0xff));

    expect(result).toEqual({ kind: "tooLarge", size: STREAM_BINARY_FRAME_MAX_BYTES + 1 });
  });

  test("reads a binary JSON frame above the limit: the limit is for base64 data only", async () => {
    const wrapper = '{"k":""}';
    const text = `{"k":"${"a".repeat(STREAM_BINARY_FRAME_MAX_BYTES + 1 - wrapper.length)}"}`;
    const content = new TextEncoder().encode(text);

    const result = await decode(content);

    expect(content.byteLength).toBe(STREAM_BINARY_FRAME_MAX_BYTES + 1);
    expect(result.kind).toBe("json");
  });
});

describe("sniffMimeType", () => {
  const ascii = (text: string) => Array.from(text, (character) => character.charCodeAt(0));

  test.each([
    ["a PNG", "image/png", [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]],
    ["a JPEG", "image/jpeg", [0xff, 0xd8, 0xff, 0xe0]],
    ["a GIF", "image/gif", ascii("GIF89a")],
    ["a WEBP", "image/webp", ascii("RIFF\0\0\0\0WEBPVP8 ")],
    ["a RIFF file that is no WEBP", OCTET_STREAM, ascii("RIFF\0\0\0\0WAVEfmt ")],
    ["a cut PNG signature", OCTET_STREAM, [0x89, 0x50, 0x4e]],
    ["three other bytes", OCTET_STREAM, [7, 3, 9]],
    ["no bytes", OCTET_STREAM, []],
  ])("reads %s as %s", (_name, expected, content) => {
    const input = new Uint8Array(content);

    const type = sniffMimeType(input);

    log(describeFrame(input), type);
    expect(type).toBe(expected);
  });
});

/** A Blob whose bytes arrive only when `release` is called. */
function heldBlob(content: string | Uint8Array | Error) {
  let release!: () => void;
  const blob = new Blob([]);
  blob.arrayBuffer = () =>
    new Promise<ArrayBuffer>((resolve, reject) => {
      release = () => {
        if (content instanceof Error) {
          reject(content);
          return;
        }
        resolve(new Uint8Array(typeof content === "string" ? new TextEncoder().encode(content) : content).buffer);
      };
    });
  return { blob, release: () => release() };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("createStreamMessageQueue", () => {
  test("delivers a slow binary frame before the text frame that followed it", async () => {
    const delivered: StreamMessageResult[] = [];
    const queue = createStreamMessageQueue((result) => delivered.push(result));
    const first = heldBlob('{"n":1}');
    const input = `held Blob {"n":1}, then text {"n":2}`;

    const one = queue(first.blob);
    const two = queue('{"n":2}');
    await flush();
    log(`${input}, before the release`, delivered);
    expect(delivered).toEqual([]);
    first.release();
    await Promise.all([one, two]);

    log(`${input}, after the release`, delivered);
    expect(delivered).toEqual([
      { kind: "json", value: { n: 1 } },
      { kind: "json", value: { n: 2 } },
    ]);
  });

  test("delivers a slow binary image frame before the text frame that followed it", async () => {
    const delivered: StreamMessageResult[] = [];
    const queue = createStreamMessageQueue((result) => delivered.push(result));
    const first = heldBlob(pngBytes());

    const one = queue(first.blob);
    const two = queue('{"n":2}');
    await flush();
    first.release();
    await Promise.all([one, two]);

    log(`held Blob of the PNG, then text {"n":2}`, delivered);
    expect(delivered).toEqual([binaryValue("image/png", pngBytes()), { kind: "json", value: { n: 2 } }]);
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

    log("a Blob whose read fails, then text [2]", delivered);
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
    const failure: unknown = await one.then(
      () => undefined,
      (e) => e,
    );
    await two;

    log("text [1] (its delivery throws), then text [2]", { delivered, failure: String(failure) });
    expect(failure).toEqual(new Error("handler failed"));
    expect(delivered).toHaveLength(2);
  });
});
