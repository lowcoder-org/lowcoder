import {
  checkEmailValid,
  checkOtpValid,
  checkPhoneValid,
  COLOR_PALETTE,
  EMAIL_PATTERN,
  formatString,
  getColorCode,
  getInitialsAndColorCode,
  getNextEntityName,
  hashToNum,
  isNumeric,
  PHONE_NUMBER_PATTERN,
  replaceMiddleWithStar,
  toReadableString,
} from "util/stringUtils";

describe("getInitialsAndColorCode", () => {
  it("returns only an empty string for a missing or empty name (no colour)", () => {
    expect(getInitialsAndColorCode(undefined)).toEqual([""]);
    expect(getInitialsAndColorCode("")).toEqual([""]);
  });

  it("takes the first letters of the first two words, upper-cased", () => {
    const [initials] = getInitialsAndColorCode("john smith");
    expect(initials).toBe("JS");
  });

  it("keeps only two initials from three words, from the head by default", () => {
    expect(getInitialsAndColorCode("anna berta carla")[0]).toBe("AB");
  });

  it("takes the last two initials when fromTail is set", () => {
    expect(getInitialsAndColorCode("anna berta carla", true)[0]).toBe("BC");
  });

  it("splits CamelCase into words", () => {
    expect(getInitialsAndColorCode("TacoDev")[0]).toBe("TD");
    expect(getInitialsAndColorCode("lowCoderApp")[0]).toBe("LC");
  });

  it("a single word gives a single initial", () => {
    expect(getInitialsAndColorCode("admin")[0]).toBe("A");
  });

  it("uses the first two CJK characters, or the last two from the tail", () => {
    expect(getInitialsAndColorCode("张伟明")[0]).toBe("张伟");
    expect(getInitialsAndColorCode("张伟明", true)[0]).toBe("伟明");
  });

  it("detects CJK anywhere in a mixed string and then slices raw characters", () => {
    expect(getInitialsAndColorCode("ab伟c")[0]).toBe("ab");
  });

  it("returns the colour that getColorCode gives for the initials", () => {
    const [initials, color] = getInitialsAndColorCode("john smith");
    expect(color).toBe(getColorCode(initials));
  });
});

describe("getColorCode", () => {
  it("indexes the palette by the sum of the character codes modulo its length", () => {
    // "A" = 65, 65 % 20 = 5
    expect(getColorCode("A")).toBe(COLOR_PALETTE[65 % COLOR_PALETTE.length]);
    expect(getColorCode("A")).toBe("#2693FF");
  });

  it("wraps around the palette end", () => {
    // sum 79 ("O") % 20 = 19
    expect(getColorCode("O")).toBe(COLOR_PALETTE[COLOR_PALETTE.length - 1]);
  });

  it("is order-independent and the empty string maps to the first colour", () => {
    expect(getColorCode("AB")).toBe(getColorCode("BA"));
    expect(getColorCode("")).toBe(COLOR_PALETTE[0]);
  });

  it("always yields a palette member, even for non-BMP input", () => {
    for (const text of ["", "x", "ZZ", "伟明", "😀"]) {
      expect(COLOR_PALETTE).toContain(getColorCode(text));
    }
  });
});

describe("validators", () => {
  it.each([
    ["123456", true],
    ["000000", true],
    ["12345", false],
    ["1234567", false],
    ["12345a", false],
    ["", false],
    [" 123456", false],
    ["123456\n", false],
  ])("checkOtpValid(%p) = %p", (value, expected) => {
    expect(checkOtpValid(value)).toBe(expected);
  });

  it.each([
    ["13812345678", true],
    ["23812345678", false],
    ["1381234567", false],
    ["138123456789", false],
    ["1381234567a", false],
  ])("checkPhoneValid(%p) = %p", (value, expected) => {
    expect(checkPhoneValid(value)).toBe(expected);
    expect(PHONE_NUMBER_PATTERN.test(value)).toBe(expected);
  });

  it.each([
    ["user@example.com", true],
    ["first.last+tag@sub.example.org", true],
    ["a-b@c-d.io", true],
    ["admin@localhost", true], // the one host name without a dot that is accepted
    ["user@localhost", false],
    ["user@example", false],
    ["user@example.c", false], // top-level domain needs at least two characters
    ["@example.com", false],
    ["user example@x.com", false],
    ["", false],
  ])("checkEmailValid(%p) = %p", (value, expected) => {
    expect(checkEmailValid(value)).toBe(expected);
  });

  it("the plain pattern does not accept admin@localhost (only the function special-cases it)", () => {
    expect(EMAIL_PATTERN.test("admin@localhost")).toBe(false);
  });
});

describe("getNextEntityName", () => {
  it("starts at 1 when no name uses the prefix", () => {
    expect(getNextEntityName("query", [])).toBe("query1");
    expect(getNextEntityName("query", ["table1", "text2"])).toBe("query1");
  });

  it("continues after the highest index, not after the count (gaps stay unused)", () => {
    expect(getNextEntityName("query", ["query1", "query7", "query3"])).toBe("query8");
  });

  it("ignores names that only start with the prefix or have a non-numeric tail", () => {
    expect(getNextEntityName("query", ["query", "queryA", "query2x", "xquery9"])).toBe("query1");
  });

  it("skips falsy names without throwing", () => {
    expect(getNextEntityName("a", ["", undefined as unknown as string, "a2"])).toBe("a3");
  });

  it("returns the bare trimmed prefix when asked to start without an index and nothing is taken", () => {
    expect(getNextEntityName("table", [], true)).toBe("table");
    expect(getNextEntityName("table ", ["other"], true)).toBe("table");
  });

  it("falls back to index 1 when the bare prefix is taken", () => {
    expect(getNextEntityName("table", ["table"], true)).toBe("table1");
    expect(getNextEntityName("table", [" table "], true)).toBe("table1");
  });

  it("uses indexed names when starting without an index but one already exists", () => {
    expect(getNextEntityName("table", ["table2"], true)).toBe("table3");
  });
});

describe("replaceMiddleWithStar", () => {
  it("returns an empty string for empty text", () => {
    expect(replaceMiddleWithStar("")).toBe("");
    expect(replaceMiddleWithStar("", 3)).toBe("");
  });

  it("masks about half of the text by default, centred", () => {
    // length 10 -> n = 4, start = 3
    expect(replaceMiddleWithStar("abcdefghij")).toBe("abc****hij");
  });

  it("masks at least one character", () => {
    expect(replaceMiddleWithStar("ab")).toBe("*b");
    expect(replaceMiddleWithStar("abc")).toBe("a*c");
  });

  it("masks exactly n characters when n is given", () => {
    expect(replaceMiddleWithStar("abcdefghij", 2)).toBe("abcd**ghij");
  });

  it("treats n = 0 like no n", () => {
    expect(replaceMiddleWithStar("abcdefghij", 0)).toBe("abc****hij");
  });
});

describe("toReadableString", () => {
  it("prints non-finite and undefined numbers without quotes", () => {
    expect(toReadableString(undefined)).toBe("undefined");
    expect(toReadableString(NaN)).toBe("NaN");
    expect(toReadableString(Infinity)).toBe("Infinity");
    expect(toReadableString(-Infinity)).toBe("-Infinity");
    expect(toReadableString(-0)).toBe("0");
  });

  it("wraps a string in quotes without escaping", () => {
    expect(toReadableString('a"b')).toBe('"a"b"');
  });

  it("prints a RegExp as its literal", () => {
    expect(toReadableString(/x+/g)).toBe("/x+/g");
  });

  it("serializes objects and shows hidden values inside them as strings", () => {
    const fn = function named() {
      return 1;
    };
    const text = toReadableString({
      u: undefined,
      n: NaN,
      inf: -Infinity,
      f: fn,
      b: BigInt(5),
      s: Symbol("sym"),
      ok: 1.5,
    });
    const parsed = JSON.parse(text);
    expect(parsed).toEqual({
      u: "undefined",
      n: "NaN",
      inf: "-Infinity",
      f: fn.toString(),
      b: "5",
      s: "Symbol(sym)",
      ok: 1.5,
    });
  });

  it("serializes null, booleans and arrays", () => {
    expect(toReadableString(null)).toBe("null");
    expect(toReadableString(true)).toBe("true");
    expect(toReadableString([1, undefined])).toBe('[1,"undefined"]');
  });

  it("renders a value that JSON would drop (undefined from toJSON, a function) as text, so the result is never empty", () => {
    // `ret === undefined` (stringUtils.ts:162) cannot happen: the replacer maps every value JSON drops to a string
    const fnValue = () => 1;
    expect(toReadableString({ toJSON: () => undefined })).toBe('"undefined"');
    expect(toReadableString(fnValue)).toBe(JSON.stringify(fnValue.toString()));
    expect(toReadableString(Symbol("top"))).toBe('"Symbol(top)"');
  });
});

describe("isNumeric", () => {
  it.each([
    [1, true],
    ["1", true],
    ["-1.5", true],
    ["1e3", true],
    [" 12 ", true],
    ["12px", false], // parseFloat accepts it, isFinite does not
    ["", false],
    ["abc", false],
    [NaN, false],
    [Infinity, false],
    [null, false],
    [undefined, false],
    [true, false],
    [[], false],
    [[1], false], // arrays are rejected up front even though "1" is numeric
    [{}, false],
  ])("isNumeric(%p) = %p", (value, expected) => {
    expect(isNumeric(value)).toBe(expected);
  });
});

describe("hashToNum", () => {
  it("is 0 for an empty or missing string", () => {
    expect(hashToNum("")).toBe(0);
    expect(hashToNum(undefined as unknown as string)).toBe(0);
  });

  it("matches the 31-multiplier string hash", () => {
    expect(hashToNum("a")).toBe(97);
    expect(hashToNum("ab")).toBe(97 * 31 + 98);
    expect(hashToNum("abc")).toBe(96354);
  });

  it("stays within the signed 32-bit range for long input and is deterministic", () => {
    const long = "the quick brown fox jumps over the lazy dog".repeat(20);
    const hash = hashToNum(long);
    expect(hash).toBe(hashToNum(long));
    expect(hash).toBeGreaterThanOrEqual(-(2 ** 31));
    expect(hash).toBeLessThan(2 ** 31);
    expect(Number.isInteger(hash)).toBe(true);
  });

  it("distinguishes different strings", () => {
    expect(hashToNum("abc")).not.toBe(hashToNum("acb"));
  });
});

describe("formatString", () => {
  it("fills numbered placeholders", () => {
    expect(formatString("xxx {0} xxx{1}", "a", "b")).toBe("xxx a xxxb");
  });

  it("fills a placeholder repeated and out of order", () => {
    expect(formatString("{1}-{0}-{1}", "x", "y")).toBe("y-x-y");
  });

  it("leaves a placeholder without an argument untouched", () => {
    expect(formatString("{0} and {2}", "a")).toBe("a and {2}");
  });

  it("an empty template yields the arguments joined by commas", () => {
    expect(formatString("", "a", "b")).toBe("a,b");
    expect(formatString("")).toBe("");
  });

  it("does not touch non-numeric braces", () => {
    expect(formatString("{name} {0}", "v")).toBe("{name} v");
  });
});
