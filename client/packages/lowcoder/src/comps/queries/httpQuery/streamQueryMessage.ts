import type { JSONArray, JSONObject } from "util/jsonTypes";

/** What a frame of a stream query's WebSocket amounts to. */
export type StreamMessageResult =
  | { kind: "json"; value: JSONObject | JSONArray | null }
  | { kind: "ignored" }
  | { kind: "invalid"; error: string };

/** A JSON object, array or `null`: the values a stream query takes as data. */
function isJsonContainer(parsed: unknown): parsed is JSONObject | JSONArray | null {
  return typeof parsed === "object";
}

/** The text of a frame: a text frame as it is, a binary one decoded as UTF-8; nothing for any other type. */
async function frameText(data: unknown): Promise<string | undefined> {
  if (typeof data === "string") {
    return data;
  }
  if (data instanceof Blob) {
    return data.text();
  }
  if (data instanceof ArrayBuffer || ArrayBuffer.isView(data)) {
    return new TextDecoder("utf-8").decode(data);
  }
  return undefined;
}

/**
 * Reads one frame. A JSON object, array or `null` is data; other JSON values (a number, a string, a boolean) are ignored;
 * text that is no JSON is invalid. Not covered: binary frames in another encoding than UTF-8.
 */
export async function decodeStreamMessage(data: unknown): Promise<StreamMessageResult> {
  const text = await frameText(data);
  if (text === undefined) {
    return { kind: "invalid", error: `unsupported frame type ${typeof data}` };
  }
  try {
    const parsed: unknown = JSON.parse(text);
    return isJsonContainer(parsed) ? { kind: "json", value: parsed } : { kind: "ignored" };
  } catch (e) {
    if (e instanceof SyntaxError) {
      return { kind: "invalid", error: e.message };
    }
    throw e;
  }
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
