import { Buffer } from "buffer";
import type { JSONArray, JSONObject } from "util/jsonTypes";

/**
 * The largest binary frame handed over as data: base64 grows it by a third and the whole string lands in the app's state
 * and in the editor's data view.
 */
export const STREAM_BINARY_FRAME_MAX_BYTES = 10 * 1024 * 1024;

/** The type of a binary frame that starts with none of the known signatures. */
const STREAM_BINARY_DEFAULT_MIME_TYPE = "application/octet-stream";

/** The first bytes of the image formats the Image component shows; every part of a signature has to match. */
const BINARY_SIGNATURES: ReadonlyArray<{
  mimeType: string;
  parts: ReadonlyArray<{ offset: number; bytes: readonly number[] }>;
}> = [
  { mimeType: "image/png", parts: [{ offset: 0, bytes: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] }] },
  { mimeType: "image/jpeg", parts: [{ offset: 0, bytes: [0xff, 0xd8, 0xff] }] },
  { mimeType: "image/gif", parts: [{ offset: 0, bytes: [0x47, 0x49, 0x46, 0x38] }] },
  {
    mimeType: "image/webp",
    parts: [
      { offset: 0, bytes: [0x52, 0x49, 0x46, 0x46] },
      { offset: 8, bytes: [0x57, 0x45, 0x42, 0x50] },
    ],
  },
];

/** A binary frame that is not JSON, as the data of the query. `type` is a MIME type read from the first bytes. */
export interface StreamBinaryFrame extends JSONObject {
  binary: true;
  type: string;
  size: number;
  base64: string;
}

/** What a frame of a stream query's WebSocket amounts to. */
export type StreamMessageResult =
  | { kind: "json"; value: JSONObject | JSONArray | null }
  | { kind: "binary"; value: StreamBinaryFrame }
  | { kind: "tooLarge"; size: number }
  | { kind: "ignored" }
  | { kind: "invalid"; error: string };

/** A JSON object, array or `null`: the values a stream query takes as data. */
function isJsonContainer(parsed: unknown): parsed is JSONObject | JSONArray | null {
  return typeof parsed === "object";
}

/** The bytes of a binary frame; a view gives only its own window of its buffer. */
async function frameBytes(data: Blob | ArrayBuffer | ArrayBufferView): Promise<Uint8Array> {
  if (data instanceof Blob) {
    return new Uint8Array(await data.arrayBuffer());
  }
  if (data instanceof ArrayBuffer) {
    return new Uint8Array(data);
  }
  return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
}

/** The MIME type of the first signature the bytes start with, else `application/octet-stream`. */
export function sniffMimeType(bytes: Uint8Array): string {
  const signature = BINARY_SIGNATURES.find(({ parts }) =>
    parts.every((part) => part.bytes.every((byte, index) => bytes[part.offset + index] === byte)),
  );
  return signature?.mimeType ?? STREAM_BINARY_DEFAULT_MIME_TYPE;
}

/** What the JSON text of a frame amounts to, or the parser's error when it is no JSON: the caller decides what that means. */
function parseJsonText(text: string): StreamMessageResult | SyntaxError {
  try {
    const parsed: unknown = JSON.parse(text);
    return isJsonContainer(parsed) ? { kind: "json", value: parsed } : { kind: "ignored" };
  } catch (e) {
    if (e instanceof SyntaxError) {
      return e;
    }
    throw e;
  }
}

/** A binary frame that is not JSON: its bytes as data, unless there are more than the limit. */
function binaryResult(bytes: Uint8Array): StreamMessageResult {
  const size = bytes.byteLength;
  if (size > STREAM_BINARY_FRAME_MAX_BYTES) {
    return { kind: "tooLarge", size };
  }
  return {
    kind: "binary",
    value: { binary: true, type: sniffMimeType(bytes), size, base64: Buffer.from(bytes).toString("base64") },
  };
}

/**
 * Reads one frame. A JSON object, array or `null`, in a text frame or as UTF-8 in a binary one, is data; other JSON values
 * (a number, a string, a boolean) are ignored; any other binary frame is data too, as a `StreamBinaryFrame`. Not covered:
 * text frames that are not JSON (invalid); binary frames that are not JSON and exceed `STREAM_BINARY_FRAME_MAX_BYTES`
 * (too large). The limit does not apply to JSON.
 */
export async function decodeStreamMessage(data: unknown): Promise<StreamMessageResult> {
  if (typeof data === "string") {
    const result = parseJsonText(data);
    return result instanceof SyntaxError ? { kind: "invalid", error: result.message } : result;
  }
  if (data instanceof Blob || data instanceof ArrayBuffer || ArrayBuffer.isView(data)) {
    const bytes = await frameBytes(data);
    const result = parseJsonText(new TextDecoder("utf-8").decode(bytes));
    return result instanceof SyntaxError ? binaryResult(bytes) : result;
  }
  return { kind: "invalid", error: `unsupported frame type ${typeof data}` };
}

/**
 * Hands the frames of one socket to `deliver` in the order they arrived, although a binary frame is read asynchronously. A
 * frame that cannot be read is delivered as invalid and the later ones still follow. The returned promise settles once the
 * given frame is delivered.
 */
export function createStreamMessageQueue(deliver: (result: StreamMessageResult) => void): (data: unknown) => Promise<void> {
  let previous: Promise<void> = Promise.resolve();
  return (data) => {
    const delivered = previous
      .then(() => decodeStreamMessage(data))
      .catch((e): StreamMessageResult => ({ kind: "invalid", error: e instanceof Error ? e.message : String(e) }))
      .then(deliver);
    // an error thrown by `deliver` reaches the caller of this frame, not the frames after it
    previous = delivered.catch(() => undefined);
    return delivered;
  };
}
