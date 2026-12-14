import { InvalidBase64Error } from "./error";

export const BASE64_ENCODING = "base64";
const BASE64_URL_ENCODING = "base64url";
const UPLOAD_DATA_LABEL = "data";

export const NOT_A_BASE64_DATA_URL = "a data URL must be base64";
export const FOREIGN_CHARACTER = "it holds a character that base64 does not use";
export const BAD_PADDING = "its padding is wrong";
export const BAD_LENGTH = "its length or last character does not fit";

const DATA_URL_BASE64_PREFIX = /^data:[^,]*;base64,/i;
const DATA_URL_PREFIX = /^data:/i;
const LINE_BREAKS = /\r?\n/g;
const STANDARD_CHARACTERS = /^[A-Za-z0-9+/=]*$/;
const URL_SAFE_CHARACTERS = /^[A-Za-z0-9\-_=]*$/;
const TRAILING_PADDING = /^[^=]*={0,2}$/;
const PADDING_CHARACTER = "=";
const QUANTUM = 4;

const withoutPadding = (text: string) => text.split(PADDING_CHARACTER, 1)[0];

/**
 * The bytes of base64 text, refusing what Node's decoder would silently turn into other bytes. Accepted: one of the two
 * alphabets, padded or not, line breaks, and a base64 data URL, whose prefix is dropped. Spaces are refused, because
 * without them many a sentence reads as base64.
 *
 * Not covered: text that happens to be valid base64 cannot be told apart from data meant as such.
 */
export function decodeBase64Strict(text: string, label: string): Buffer {
  const unprefixed = text.replace(DATA_URL_BASE64_PREFIX, "");
  if (DATA_URL_PREFIX.test(unprefixed)) {
    throw new InvalidBase64Error(label, NOT_A_BASE64_DATA_URL);
  }
  const encoded = unprefixed.replace(LINE_BREAKS, "");
  const isUrlSafe = URL_SAFE_CHARACTERS.test(encoded);
  if (!isUrlSafe && !STANDARD_CHARACTERS.test(encoded)) {
    throw new InvalidBase64Error(label, FOREIGN_CHARACTER);
  }
  if (encoded.includes(PADDING_CHARACTER) && (!TRAILING_PADDING.test(encoded) || encoded.length % QUANTUM !== 0)) {
    throw new InvalidBase64Error(label, BAD_PADDING);
  }
  const alphabet = isUrlSafe ? BASE64_URL_ENCODING : BASE64_ENCODING;
  const bytes = Buffer.from(encoded, alphabet);
  // a dangling character or bits beyond the last byte do not survive the way back
  if (withoutPadding(bytes.toString(alphabet)) !== withoutPadding(encoded)) {
    throw new InvalidBase64Error(label, BAD_LENGTH);
  }
  return bytes;
}

/** Padded standard base64 of the bytes. */
export function bytesToBase64(bytes: Uint8Array): string {
  return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString(BASE64_ENCODING);
}

/** The bytes an upload action sends: base64 data, the default, is checked strictly; any other data type is encoded as is. */
export function uploadBytes(data: string, encoding: string | undefined): Buffer {
  const dataType = encoding || BASE64_ENCODING;
  return dataType === BASE64_ENCODING ? decodeBase64Strict(data, UPLOAD_DATA_LABEL) : Buffer.from(data, dataType as BufferEncoding);
}
