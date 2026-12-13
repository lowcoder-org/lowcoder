import { isNumeric, toReadableString, URL_PATTERN } from "util/stringUtils";

test("is isNumeric", () => {
  expect(isNumeric(true)).toEqual(false);
  expect(isNumeric(0)).toEqual(true);
  expect(isNumeric(-4)).toEqual(true);
  expect(isNumeric(1.2)).toEqual(true);
  expect(isNumeric(Number(3))).toEqual(true);
  expect(isNumeric("13.3")).toEqual(true);
  expect(isNumeric("-13.3")).toEqual(true);
  expect(isNumeric("")).toEqual(false);
  expect(isNumeric(undefined)).toEqual(false);
  expect(isNumeric(null)).toEqual(false);
  expect(isNumeric({})).toEqual(false);
  expect(isNumeric([])).toEqual(false);
  expect(isNumeric([3])).toEqual(false);
});

test("toReadableString", () => {
  [[new Proxy({}, {}), "{}"]].forEach(([a, b]) => {
    expect(toReadableString(a)).toBe(b);
  });
});

describe("URL_PATTERN", () => {
  /** The pattern before the rewrite: the same strings were accepted, but a long path ending in a line break took exponential time. */
  const EARLIER_URL_PATTERN = /^(https?:\/\/)?([\w-])+\.{1}([a-zA-Z]{2,63})([/\w-]*)*\/?\??([^#\n\r]*)?#?([^\n\r]*)$/;
  const ALPHABET = ["a", ".", "-", "/", "?", "#", "\n", "\r", ":"];
  const MAX_LENGTH = 7;
  const PREFIXES = ["", "http://", "https://", "a.", "a.com", "www.example.com", "ftp://a.com"];
  const REFUSAL_TIME_LIMIT_MS = 250;
  const LONG_RUN = 20_000;

  test("accepts exactly the strings the earlier pattern accepted", () => {
    let compared = 0;
    let accepted = 0;
    const visit = (suffix: string, depth: number) => {
      for (const prefix of PREFIXES) {
        const value = prefix + suffix;
        const now = URL_PATTERN.test(value);
        if (now !== EARLIER_URL_PATTERN.test(value)) {
          throw new Error("the patterns differ on " + JSON.stringify(value));
        }
        compared++;
        accepted += now ? 1 : 0;
      }
      if (depth < MAX_LENGTH) {
        for (const character of ALPHABET) {
          visit(suffix + character, depth + 1);
        }
      }
    };
    visit("", 0);
    console.log("[stringUtils.test] URL_PATTERN compared on " + compared + " strings, " + accepted + " accepted by both");
    expect(accepted).toBeGreaterThan(0);
  });

  test.each(["https://example.com", "example.com/path?x=1#top", "http://a-b.co.uk/a/b-c"])("accepts %s", (value) => {
    expect(URL_PATTERN.test(value)).toBe(true);
  });

  test.each(["", "example", "http://", "example.c", "a.com\nb", "a.com\r"])("refuses %j", (value) => {
    expect(URL_PATTERN.test(value)).toBe(false);
  });

  test.each(["-", "/", "a", "a/"])("refuses a long path of %j that ends in a line break without a long wait", (unit) => {
    const value = "a.com" + unit.repeat(LONG_RUN) + "\n";
    const start = Date.now();
    expect(URL_PATTERN.test(value)).toBe(false);
    const elapsed = Date.now() - start;
    console.log("[stringUtils.test] URL_PATTERN refused " + LONG_RUN + " x " + JSON.stringify(unit) + " in " + elapsed + " ms");
    expect(elapsed).toBeLessThan(REFUSAL_TIME_LIMIT_MS);
  });
});
