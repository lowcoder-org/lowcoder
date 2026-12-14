import { ServiceError, STATUS_BAD_REQUEST, UpstreamStatusError } from "../../common/error";
import {
  errorBodyExcerpt,
  maskSecrets,
  MIN_MASKED_SECRET_LENGTH,
  SECRET_MASK,
  secretsOf,
  UPSTREAM_ERROR_BODY_MAX_CHARS,
  UPSTREAM_ERROR_BODY_TRUNCATED_MARK,
  UPSTREAM_STATUS_MESSAGE_PREFIX,
  UpstreamResponse,
  upstreamStatusError,
} from "./upstreamError";

const STATUS_NOT_FOUND = 404;
const STATUS_FORBIDDEN = 403;
const SECRET = "s3cret-value";
const LONGER_SECRET = `${SECRET}-and-more`;
const BINARY_TYPE = "application/octet-stream";
const ASTRAL = "\u{1F600}";

/** What swagger-client holds for a non-text answer: an object with a size, as node-fetch's Blob is. */
const blobOf = (size: number) => ({ size });
const answer = (text: unknown, contentType?: string): UpstreamResponse => ({
  statusText: "Not Found",
  headers: (contentType ? { "content-type": contentType } : {}) as Record<string, string>,
  text,
});
const body = (length: number) => "b".repeat(length);

describe("errorBodyExcerpt", () => {
  test.each([
    ["a JSON body as sent", answer('{"message":"missing"}'), '{"message":"missing"}'],
    ["a body without its surrounding blank space", answer("  boom \n"), "boom"],
    ["nothing for a blank body", answer(" \n\t "), ""],
    ["nothing for no body", answer(undefined), ""],
    ["nothing for an empty binary body", answer(blobOf(0), BINARY_TYPE), ""],
    ["the size and type of a binary body", answer(blobOf(4), BINARY_TYPE), `(4 bytes of ${BINARY_TYPE}, not shown)`],
    ["the size of a Buffer", answer(Buffer.from("abc"), BINARY_TYPE), `(3 bytes of ${BINARY_TYPE}, not shown)`],
    ["an unknown type for a binary body without one", answer(blobOf(4)), "(4 bytes of unknown type, not shown)"],
    ["a body of exactly the limit whole", answer(body(UPSTREAM_ERROR_BODY_MAX_CHARS)), body(UPSTREAM_ERROR_BODY_MAX_CHARS)],
    [
      "a body one over the limit cut and marked",
      answer(body(UPSTREAM_ERROR_BODY_MAX_CHARS + 1)),
      `${body(UPSTREAM_ERROR_BODY_MAX_CHARS)}${UPSTREAM_ERROR_BODY_TRUNCATED_MARK}`,
    ],
    [
      "no half of a two-unit character at the cut",
      answer(`${body(UPSTREAM_ERROR_BODY_MAX_CHARS - 1)}${ASTRAL}tail`),
      `${body(UPSTREAM_ERROR_BODY_MAX_CHARS - 1)}${ASTRAL}${UPSTREAM_ERROR_BODY_TRUNCATED_MARK}`,
    ],
  ])("gives %s", (_case, response, expected) => {
    expect(errorBodyExcerpt(response, [])).toBe(expected);
  });

  test("masks a secret that starts inside the limit and ends beyond it, before cutting", () => {
    const lead = body(UPSTREAM_ERROR_BODY_MAX_CHARS - 3);
    const excerpt = errorBodyExcerpt(answer(`${lead}${SECRET} tail`), [SECRET]);
    expect(excerpt).toBe(`${lead}${SECRET_MASK.slice(0, 3)}${UPSTREAM_ERROR_BODY_TRUNCATED_MARK}`);
  });
});

describe("errorBodyExcerpt on a body far longer than the limit", () => {
  const LONG_SECRET = "k".repeat(30) + "end-of-secret";

  test("shows no part of a secret, also when masking shortens the text and the window ends inside one", () => {
    const excerpt = errorBodyExcerpt(answer(LONG_SECRET.repeat(500)), [LONG_SECRET]);
    expect(excerpt.endsWith(UPSTREAM_ERROR_BODY_TRUNCATED_MARK)).toBe(true);
    const shown = excerpt.slice(0, -UPSTREAM_ERROR_BODY_TRUNCATED_MARK.length);
    expect(shown.length).toBeGreaterThan(0);
    expect(shown.split(SECRET_MASK).join("")).toBe("");
  });

  test("shows no part of a long secret that holds a shorter one and is cut off by the window", () => {
    const inner = "inner-secret";
    const outer = `outer-head-${inner}-${"t".repeat(40)}`;
    // copies of a long filler secret shorten the text, so that what ends the window lands inside the shown part
    const filler = "f".repeat(200);
    const windowLength = (UPSTREAM_ERROR_BODY_MAX_CHARS + 1) * 2 + filler.length;
    const copies = Math.floor((windowLength - 40) / filler.length);
    const lead = filler.repeat(copies) + " ".repeat(windowLength - 30 - copies * filler.length);
    const excerpt = errorBodyExcerpt(answer(`${lead}${outer}${"z".repeat(100)}`), [inner, outer, filler]);
    expect(excerpt).not.toContain("outer-head");
  });

  test("masks only a window of the body", () => {
    const searched = jest.spyOn(String.prototype, "indexOf");
    errorBodyExcerpt(answer(body(1024 * 1024)), [SECRET]);
    const lengths = searched.mock.contexts.map((context) => String(context).length);
    searched.mockRestore();
    expect(lengths.length).toBeGreaterThan(0);
    expect(Math.max(...lengths)).toBeLessThan(3 * UPSTREAM_ERROR_BODY_MAX_CHARS);
  });
});

describe("maskSecrets and secretsOf", () => {
  test("replaces every occurrence, the longer of two overlapping secrets first", () => {
    expect(maskSecrets(`a ${LONGER_SECRET} b ${SECRET} c ${SECRET}`, [SECRET, LONGER_SECRET])).toBe(
      `a ${SECRET_MASK} b ${SECRET_MASK} c ${SECRET_MASK}`
    );
  });

  test("masks the whole of two secrets that overlap", () => {
    expect(maskSecrets("x abcdefghi y", ["abcdef", "defghi"])).toBe(`x ${SECRET_MASK} y`);
  });

  test("drops the start of a secret at the end of a cut-off text, a shorter secret inside it included", () => {
    expect(maskSecrets("kept head-inner-secret-ta", ["inner-secret", "head-inner-secret-tail"], true)).toBe("kept ");
  });

  test.each([
    ["a start that repeats within the secret", "text aab", "aabaaab", "text "],
    ["the longest of several possible starts", "x abab", "ababc", "x "],
    ["nothing when the end is no start of the secret", "text abx", "abc", "text abx"],
    ["the whole of a text shorter than the secret", "abc", "abcdefgh", ""],
  ])("drops %s from a cut-off text", (_case, text, secret, expected) => {
    expect(maskSecrets(text, [secret], true)).toBe(expected);
  });

  test("drops what an exhaustive search over a two-letter alphabet would drop", () => {
    const words = (length: number): string[] => (length === 0 ? [""] : words(length - 1).flatMap((w) => [`${w}a`, `${w}b`]));
    for (const secret of words(5)) {
      for (const text of words(6)) {
        if (text.includes(secret)) continue;
        let cut = secret.length - 1;
        while (cut > 0 && !text.endsWith(secret.slice(0, cut))) cut--;
        expect(maskSecrets(text, [secret], true)).toBe(text.slice(0, text.length - cut));
      }
    }
  });

  test("handles a very long secret cut off at the end quickly", () => {
    const secret = `${"a".repeat(200_000)}b`;
    const started = Date.now();
    expect(maskSecrets(`kept ${"a".repeat(150_000)}`, [secret], true)).toBe("kept ");
    expect(Date.now() - started).toBeLessThan(2000);
  });

  test(`collects nested text values of at least ${MIN_MASKED_SECRET_LENGTH} characters and nothing shorter`, () => {
    const tooShort = "x".repeat(MIN_MASKED_SECRET_LENGTH - 1);
    const justEnough = "y".repeat(MIN_MASKED_SECRET_LENGTH);
    expect(secretsOf({ a: { value: SECRET }, b: tooShort }, undefined, { c: justEnough, d: 123456789 }).sort()).toEqual(
      [SECRET, justEnough].sort()
    );
  });
});

describe("upstreamStatusError", () => {
  test("puts the status, reason and body in the message and keeps the body out of the log message", () => {
    const error = upstreamStatusError({ status: STATUS_NOT_FOUND, response: answer("missing") }, []);
    expect(error).toBeInstanceOf(UpstreamStatusError);
    expect(error).toBeInstanceOf(ServiceError);
    expect(error.code).toBe(STATUS_BAD_REQUEST);
    expect(error.upstreamStatus).toBe(STATUS_NOT_FOUND);
    expect(error.message).toBe(`${UPSTREAM_STATUS_MESSAGE_PREFIX} 404 Not Found: missing`);
    expect(error.logMessage).toBe(`${UPSTREAM_STATUS_MESSAGE_PREFIX} 404 Not Found`);
  });

  test("leaves out an empty reason phrase", () => {
    const error = upstreamStatusError({ status: STATUS_FORBIDDEN, response: { statusText: "", text: "no" } }, []);
    expect(error.message).toBe(`${UPSTREAM_STATUS_MESSAGE_PREFIX} 403: no`);
  });

  test("names only the status when there is no answer to read", () => {
    expect(upstreamStatusError({ status: STATUS_NOT_FOUND }, []).message).toBe(`${UPSTREAM_STATUS_MESSAGE_PREFIX} 404`);
  });

  test("never names the URL of the answer", () => {
    const response = { ...answer("missing"), url: `http://api.test/?api_key=${SECRET}` };
    const error = upstreamStatusError({ status: STATUS_NOT_FOUND, response }, []);
    expect(`${error.message} ${error.logMessage}`).not.toContain("api.test");
  });
});
