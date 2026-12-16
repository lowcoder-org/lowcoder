import {
  COLOR_PALETTE,
  DEFAULT_IMG_URL,
  formatString,
  getColorCode,
  getInitialsAndColorCode,
  getNextEntityName,
  hashToNum,
  isNumeric,
  replaceMiddleWithStar,
  toReadableString,
} from "util/stringUtils";

test("test is isNumeric", () => {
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

describe("isNumeric: boxed values and non-numeric strings", () => {
  it("accepts Number and String wrapper objects", () => {
    expect(isNumeric(new Number(7) as any)).toBe(true);
    expect(isNumeric(new String("7") as any)).toBe(true);
    expect(isNumeric(new String("seven") as any)).toBe(false);
  });

  // COV-DEF-476: an empty String wrapper object is reported numeric (plans/coverage-defects.md)
  it.failing("COV-DEF-476 rejects an empty String wrapper object like the empty primitive", () => {
    expect(isNumeric(new String("") as any)).toBe(false);
  });

  it("rejects strings that do not parse as numbers, accepts exponent notation", () => {
    expect(isNumeric("abc")).toBe(false);
    expect(isNumeric("12px")).toBe(false);
    expect(isNumeric("1e3")).toBe(true);
  });

  it("treats NaN (a number) as numeric: typeof decides, not the value", () => {
    expect(isNumeric(NaN)).toBe(true);
  });
});

describe("getColorCode", () => {
  it("indexes the palette by the sum of the char codes modulo the palette size", () => {
    expect(getColorCode("FN")).toBe("#2440B3");
    expect(getColorCode("A")).toBe("#FFD400");
    expect(getColorCode("zz")).toBe("#2440B3");
  });

  it("the empty string maps to the first color", () => {
    expect(getColorCode("")).toBe(COLOR_PALETTE[0]);
  });

  it("wraps around: a sum that is an exact multiple of the palette size maps to the first color", () => {
    // 'H' is 72 = 9 * 8
    expect(getColorCode("H")).toBe(COLOR_PALETTE[0]);
  });

  it("sums UTF-16 code units for non-ASCII input, so each of these lands on its own exact color", () => {
    // sums: 630, 112189 (a surrogate pair), 26085, 24352 -> indexes 6, 5, 5, 0
    expect(getColorCode("ÄÖÜ")).toBe("#4965F2");
    expect(getColorCode("😀")).toBe("#2693FF");
    expect(getColorCode("日")).toBe("#2693FF");
    expect(getColorCode("张")).toBe("#FA9C3F");
  });
});

describe("getInitialsAndColorCode", () => {
  it("returns only an empty initials entry for an empty or missing name", () => {
    expect(getInitialsAndColorCode(undefined)).toEqual([""]);
    expect(getInitialsAndColorCode("")).toEqual([""]);
  });

  it("takes the first letters of the words, upper-cased and limited to two", () => {
    expect(getInitialsAndColorCode("Full Name")).toEqual(["FN", "#2440B3"]);
    expect(getInitialsAndColorCode("alice bob carol")).toEqual(["AB", getColorCode("AB")]);
  });

  it("takes the last two initials when wordTail is set", () => {
    expect(getInitialsAndColorCode("alice bob carol", true)).toEqual(["BC", getColorCode("BC")]);
  });

  it("a single word gives a single initial, for head and tail alike", () => {
    expect(getInitialsAndColorCode("alice")).toEqual(["A", getColorCode("A")]);
    expect(getInitialsAndColorCode("alice", true)).toEqual(["A", getColorCode("A")]);
  });

  it("splits CamelCase words", () => {
    expect(getInitialsAndColorCode("TacoDev")).toEqual(["TD", "#FA9C3F"]);
  });

  it("picks the first two characters of a CJK name, or the last two with wordTail", () => {
    expect(getInitialsAndColorCode("张三丰")[0]).toBe("张三");
    expect(getInitialsAndColorCode("张三丰", true)[0]).toBe("三丰");
    expect(getInitialsAndColorCode("ひらがな")[0]).toBe("ひら");
    expect(getInitialsAndColorCode("张三丰")[1]).toBe(getColorCode("张三"));
  });

  it("a name that mixes Latin and CJK is treated as CJK (no word splitting)", () => {
    expect(getInitialsAndColorCode("Bob 张")[0]).toBe("Bo");
  });
});

describe("getNextEntityName", () => {
  it("starts at 1 when nothing with the prefix exists", () => {
    expect(getNextEntityName("text", [])).toBe("text1");
    expect(getNextEntityName("text", ["button1", "table3"])).toBe("text1");
  });

  it("continues after the highest used index, not after the count", () => {
    expect(getNextEntityName("text", ["text1", "text3"])).toBe("text4");
    expect(getNextEntityName("text", ["text10", "text2"])).toBe("text11");
  });

  it("ignores names that only start with the prefix or carry a suffix after the digits", () => {
    expect(getNextEntityName("text", ["text", "textA", "text1a", "mytext5", "text_7"])).toBe("text1");
  });

  it("ignores empty names", () => {
    expect(getNextEntityName("text", ["", "text2"])).toBe("text3");
  });

  it("returns the bare prefix when startWithoutIndex is set and the prefix is free", () => {
    expect(getNextEntityName("text", [], true)).toBe("text");
    expect(getNextEntityName("  text  ", ["other"], true)).toBe("text");
  });

  it("adds an index when startWithoutIndex is set but the bare name is taken", () => {
    expect(getNextEntityName("text", ["text"], true)).toBe("text1");
    expect(getNextEntityName("text", [" text "], true)).toBe("text1");
  });

  it("adds an index after the highest one when startWithoutIndex is set and indexed names exist", () => {
    expect(getNextEntityName("text", ["text2"], true)).toBe("text3");
  });

  it("an empty prefix without index yields an empty string", () => {
    expect(getNextEntityName("", [], true)).toBe("");
  });

  // COV-DEF-478: the prefix is compiled into a RegExp unescaped (plans/coverage-defects.md)
  it.failing("COV-DEF-478 does not count a name that only matches the prefix as a regex", () => {
    expect(getNextEntityName("a.b", ["axb4"])).toBe("a.b1");
  });

  it.failing("COV-DEF-478 accepts a prefix containing regex syntax characters", () => {
    let name: string | undefined;
    let thrown: unknown;
    try {
      name = getNextEntityName("f(", ["f(2"]);
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeUndefined();
    expect(name).toBe("f(3");
  });
});

describe("replaceMiddleWithStar", () => {
  it("masks about half of the text in the middle by default", () => {
    expect(replaceMiddleWithStar("abcdefgh")).toBe("ab***fgh");
    expect(replaceMiddleWithStar("abcdefghij")).toBe("abc****hij");
  });

  it("masks the given number of characters, centered", () => {
    expect(replaceMiddleWithStar("abcdefgh", 2)).toBe("abc**fgh");
    expect(replaceMiddleWithStar("abcdefgh", 4)).toBe("ab****gh");
  });

  it("masks at least one character, however short the text", () => {
    expect(replaceMiddleWithStar("a")).toBe("*");
    expect(replaceMiddleWithStar("ab")).toBe("*b");
  });

  it("treats n = 0 like no n", () => {
    expect(replaceMiddleWithStar("abcdefgh", 0)).toBe("ab***fgh");
  });

  it("returns an empty string for an empty text", () => {
    expect(replaceMiddleWithStar("")).toBe("");
    expect(replaceMiddleWithStar("", 3)).toBe("");
  });

  it("keeps the text length when the mask fits inside", () => {
    const masked = replaceMiddleWithStar("0123456789abcdef");
    expect(masked.length).toBe(16);
    expect(masked).toBe("0123*******bcdef");
  });
});

describe("toReadableString", () => {
  it("prints a RegExp with its source and flags", () => {
    expect(toReadableString(/a+b/gi)).toBe("/a+b/gi");
  });

  it("prints numbers, including the ones JSON cannot represent", () => {
    expect(toReadableString(12)).toBe("12");
    expect(toReadableString(-0.5)).toBe("-0.5");
    expect(toReadableString(NaN)).toBe("NaN");
    expect(toReadableString(Infinity)).toBe("Infinity");
    expect(toReadableString(-Infinity)).toBe("-Infinity");
  });

  it("prints undefined as text", () => {
    expect(toReadableString(undefined)).toBe("undefined");
  });

  it("quotes a string without escaping its content", () => {
    expect(toReadableString("a\nb\"c")).toBe('"a\nb"c"');
    expect(toReadableString("")).toBe('""');
  });

  it("serializes plain JSON values", () => {
    expect(toReadableString(null)).toBe("null");
    expect(toReadableString(true)).toBe("true");
    expect(toReadableString({ a: [1, "x", null], b: { c: false } })).toBe(
      '{"a":[1,"x",null],"b":{"c":false}}'
    );
  });

  it("turns functions, bigints, undefined and non-finite numbers nested in objects into strings", () => {
    const fn = function namedFn() {
      return 1;
    };
    const text = toReadableString({
      f: fn,
      big: BigInt(10),
      u: undefined,
      nan: NaN,
      inf: Infinity,
      ok: 3,
    });
    const parsed = JSON.parse(text);
    expect(parsed.f).toBe(fn + "");
    expect(parsed.big).toBe("10");
    expect(parsed.u).toBe("undefined");
    expect(parsed.nan).toBe("NaN");
    expect(parsed.inf).toBe("Infinity");
    expect(parsed.ok).toBe(3);
  });

  // COV-DEF-477: a symbol makes toReadableString throw (plans/coverage-defects.md)
  it.failing("COV-DEF-477 prints a symbol nested in an object instead of throwing", () => {
    let text: string | undefined;
    let thrown: unknown;
    try {
      text = toReadableString({ sym: Symbol("s") });
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeUndefined();
    expect(text).toBe('{"sym":"Symbol(s)"}');
  });

  // COV-DEF-479: a circular structure makes toReadableString throw (plans/coverage-defects.md)
  it.failing("COV-DEF-479 prints a circular structure instead of throwing", () => {
    const circular: Record<string, unknown> = { name: "loop" };
    circular.self = circular;
    let text: string | undefined;
    let thrown: unknown;
    try {
      text = toReadableString(circular);
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeUndefined();
    // the plain data is shown, and the back reference is marked rather than expanded forever
    expect(text).toContain('"name":"loop"');
    expect(text).toMatch(/"self":"[^"]*(circular|Circular|\[Circular\]|self|\$)[^"]*"/);
  });

  it("also converts undefined inside arrays", () => {
    expect(toReadableString([1, undefined])).toBe('[1,"undefined"]');
  });
});

describe("hashToNum", () => {
  it("is zero for an empty or missing string", () => {
    expect(hashToNum("")).toBe(0);
    expect(hashToNum(undefined as unknown as string)).toBe(0);
  });

  it("matches the 31-multiplier string hash (Java String.hashCode) on known values", () => {
    expect(hashToNum("a")).toBe(97);
    expect(hashToNum("ab")).toBe(97 * 31 + 98);
    expect(hashToNum("hello")).toBe(99162322);
  });

  it("wraps to a signed 32 bit integer", () => {
    // a well-known string whose hash is exactly Integer.MIN_VALUE
    expect(hashToNum("polygenelubricants")).toBe(-2147483648);
    const big = hashToNum("the quick brown fox jumps over the lazy dog".repeat(5));
    expect(Number.isInteger(big)).toBe(true);
    expect(big).toBeGreaterThanOrEqual(-2147483648);
    expect(big).toBeLessThanOrEqual(2147483647);
  });

  it("is order sensitive", () => {
    expect(hashToNum("ab")).not.toBe(hashToNum("ba"));
  });
});

describe("formatString", () => {
  it("replaces numbered placeholders with the arguments", () => {
    expect(formatString("xxx {0} xxx{1}", "a", "b")).toBe("xxx a xxxb");
  });

  it("replaces every occurrence of a placeholder, in any order", () => {
    expect(formatString("{1}-{0}-{1}", "a", "b")).toBe("b-a-b");
  });

  it("keeps a placeholder that has no matching argument", () => {
    expect(formatString("{0} and {2}", "a", "b")).toBe("a and {2}");
  });

  it("leaves text without placeholders alone, and ignores non-numeric braces", () => {
    expect(formatString("plain", "a")).toBe("plain");
    expect(formatString("{name} {0}", "a")).toBe("{name} a");
  });

  it("an empty template yields the arguments joined by commas", () => {
    expect(formatString("", "a", "b")).toBe("a,b");
    expect(formatString("")).toBe("");
  });

  it("an empty-string argument counts as given", () => {
    expect(formatString("[{0}]", "")).toBe("[]");
  });
});

describe("DEFAULT_IMG_URL", () => {
  it("is a base64 SVG data URL that decodes to an svg document", () => {
    const prefix = "data:image/svg+xml;base64,";
    expect(DEFAULT_IMG_URL.startsWith(prefix)).toBe(true);
    const svg = Buffer.from(DEFAULT_IMG_URL.slice(prefix.length), "base64").toString("utf8");
    expect(svg).toContain("<svg");
    expect(svg).toContain("</svg>");
  });
});
