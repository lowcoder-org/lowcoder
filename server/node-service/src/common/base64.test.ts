import { InvalidBase64Error, STATUS_BAD_REQUEST } from "./error";
import {
  BAD_LENGTH,
  BAD_PADDING,
  bytesToBase64,
  decodeBase64Strict,
  FOREIGN_CHARACTER,
  NOT_A_BASE64_DATA_URL,
} from "./base64";

const LABEL = "data";
const BYTES = Buffer.from([0xfb, 0xff, 0x00, 0x10]);

describe("decodeBase64Strict", () => {
  test.each<[string, string, Buffer]>([
    ["padded standard text", "+/8AEA==", BYTES],
    ["unpadded standard text", "+/8AEA", BYTES],
    ["URL-safe text", "-_8AEA", BYTES],
    ["CRLF-wrapped text", "+/8A\r\nEA==\r\n", BYTES],
    ["LF-wrapped text", "+/8A\nEA==", BYTES],
    ["a data URL", "data:image/png;base64,+/8AEA==", BYTES],
    ["a data URL in capitals without a media type", "DATA:;BASE64,+/8AEA==", BYTES],
    ["nothing", "", Buffer.alloc(0)],
  ])("decodes %s", (_case, text, bytes) => {
    expect(decodeBase64Strict(text, LABEL).equals(bytes)).toBe(true);
  });

  test.each<[string, string, string]>([
    ["plain text", "hello world, this is not base64!", FOREIGN_CHARACTER],
    ["words that would be base64 without their space", "test data", FOREIGN_CHARACTER],
    ["a tab", "QUJD\tRA==", FOREIGN_CHARACTER],
    ["both alphabets at once", "ab+_", FOREIGN_CHARACTER],
    ["a dangling character", "QUJDR", BAD_LENGTH],
    ["bits beyond the last byte", "QR==", BAD_LENGTH],
    ["short padding", "QQ=", BAD_PADDING],
    ["padding inside", "QQ==QQ==", BAD_PADDING],
    ["a data URL that is not base64", "data:text/plain,hello", NOT_A_BASE64_DATA_URL],
  ])("refuses %s", (_case, text, reason) => {
    let thrown: unknown;
    try {
      decodeBase64Strict(text, LABEL);
    } catch (e) {
      thrown = e;
    }
    expect(thrown).toBeInstanceOf(InvalidBase64Error);
    expect((thrown as InvalidBase64Error).code).toBe(STATUS_BAD_REQUEST);
    expect((thrown as InvalidBase64Error).message).toBe(
      `${LABEL} is not valid base64: ${reason}. Choose the Text data type for plain text.`
    );
  });
});

describe("bytesToBase64", () => {
  test("writes padded standard base64, also for a view into a larger buffer", () => {
    expect(bytesToBase64(BYTES)).toBe("+/8AEA==");
    expect(bytesToBase64(new Uint8Array([9, 0xfb, 0xff, 9]).subarray(1, 3))).toBe("+/8=");
    expect(bytesToBase64(new Uint8Array())).toBe("");
  });
});
