import {
  check,
  showTransform,
  toArray,
  toArrayJSONObject,
  toBooleanOrCss,
  toBooleanOrJsonObject,
  toJSONArray,
  toJSONObject,
  toJSONObjectArray,
  toJSONValue,
  toNumber,
  toNumberArray,
  toNumberOrJSONObjectArray,
  toObject,
  toString,
  toStringArray,
  toStringNumberArray,
  toStringOrJSONObject,
  toStringOrNumber,
  tryToNumber,
} from "util/convertUtils";

const JSON_PARSE_HINT = "Forget to use JSON.parse()?";
const ISO_DATE = "2024-03-05T10:20:30.000Z";

describe("toString on non-JSON-primitive inputs", () => {
  it("serializes a Date as its ISO string, not as a quoted JSON string", () => {
    expect(toString(new Date(ISO_DATE))).toBe(ISO_DATE);
  });

  it("serializes a RegExp through its literal form", () => {
    expect(toString(/ab+c/gi)).toBe("/ab+c/gi");
  });

  it("serializes a bigint nested in an object as its decimal string", () => {
    expect(toString({ big: BigInt("9007199254740993") })).toBe('{"big":"9007199254740993"}');
  });

  it("serializes a top-level bigint as a quoted decimal string", () => {
    expect(toString(BigInt(12))).toBe('"12"');
  });
});

describe("toStringOrNumber", () => {
  it.each([
    [undefined, ""],
    [null, ""],
    ["", ""],
    ["abc", "abc"],
    [0, 0],
    [-1.5, -1.5],
  ])("keeps %p as %p", (input, expected) => {
    expect(toStringOrNumber(input)).toBe(expected);
  });

  it("stringifies a boolean, an array and an object", () => {
    expect(toStringOrNumber(true)).toBe("true");
    expect(toStringOrNumber([1, "a"])).toBe('[1,"a"]');
    expect(toStringOrNumber({ a: 1 })).toBe('{"a":1}');
  });
});

describe("toNumber boundaries", () => {
  it("keeps an infinite number (only non-number input is range checked)", () => {
    expect(toNumber(Infinity)).toBe(Infinity);
  });

  it("maps an infinite numeric string to 0", () => {
    expect(toNumber("Infinity")).toBe(0);
    expect(toNumber("1e999")).toBe(0);
  });

  it("parses exponent and hex strings", () => {
    expect(toNumber("1e3")).toBe(1000);
    expect(toNumber("0x10")).toBe(16);
  });
});

describe("tryToNumber", () => {
  it.each([
    ["12", 12],
    ["-3.5", -3.5],
    ["", 0], // Number("") is 0, not NaN
    ["abc", "abc"],
    ["12px", "12px"],
  ])("%p -> %p", (input, expected) => {
    expect(tryToNumber(input)).toBe(expected);
  });
});

describe("toJSONObject / toJSONValue validation", () => {
  it("rejects a string, a number and an array with the required type in the message", () => {
    expect(() => toJSONObject("abc")).toThrow(TypeError);
    expect(() => toJSONObject("abc")).toThrow('Type "JSON Object" is required, but find "string" type with value: `abc`');
    expect(() => toJSONObject(5)).toThrow('Type "JSON Object" is required, but find "number" type with value: 5');
    expect(() => toJSONObject([1])).toThrow('Type "JSON Object" is required, but find "object" type with value: 1');
  });

  it("rejects an object holding a function and names the offending key", () => {
    expect(() => toJSONObject({ ok: 1, fn: () => 1 })).toThrow(/Type "JSON" is required, but find "fn" type/);
  });

  it("rejects an undefined member (it is not JSON)", () => {
    expect(() => toJSONObject({ a: undefined })).toThrow(/find "a" type with value: undefined/);
  });

  it("accepts nested JSON", () => {
    const value = { a: [1, "2", true, null, { b: {} }] };
    expect(toJSONObject(value)).toBe(value);
  });

  it("toJSONValue turns undefined into an empty string but validates everything else", () => {
    expect(toJSONValue(undefined)).toBe("");
    expect(toJSONValue(null)).toBeNull();
    expect(toJSONValue(0)).toBe(0);
    expect(toJSONValue([1, { a: 2 }])).toEqual([1, { a: 2 }]);
    expect(() => toJSONValue(() => 1)).toThrow(TypeError);
    expect(() => toJSONValue([undefined])).toThrow(TypeError);
    expect(() => toJSONValue(Symbol("s"))).toThrow(TypeError);
  });
});

describe("toObject", () => {
  it.each([[undefined], [null], [""]])("maps %p to an empty object", (input) => {
    expect(toObject(input)).toEqual({});
  });

  it("returns the very same object (no copy, no JSON validation)", () => {
    const withFunction = { fn: () => 1 };
    expect(toObject(withFunction)).toBe(withFunction);
  });

  it.each([["abc"], [3], [true], [[1]]])("rejects %p", (input) => {
    expect(() => toObject(input)).toThrow(TypeError);
  });

  it("names the required type", () => {
    expect(() => toObject([1])).toThrow(/^Type "Object" is required/);
  });
});

describe("toArray", () => {
  it.each([[undefined], [null], [""]])("maps %p to an empty array", (input) => {
    expect(toArray(input)).toEqual([]);
  });

  it("returns the same array when no transform is given", () => {
    const input = [1, "a"];
    expect(toArray(input)).toBe(input);
  });

  it("maps every item through the transform (and not the array itself)", () => {
    const seen: unknown[] = [];
    const result = toArray([1, 2], (item) => {
      seen.push(item);
      return `#${item}`;
    });
    expect(result).toEqual(["#1", "#2"]);
    expect(seen).toEqual([1, 2]);
  });

  it("points at JSON.parse for a string that looks like an array literal", () => {
    let caught: any;
    try {
      toArray("[1,2]");
    } catch (e) {
      caught = e;
    }
    expect(caught).toBeInstanceOf(TypeError);
    expect(caught.hint).toBe(JSON_PARSE_HINT);
    expect(caught.message).toContain('Type "Array" is required, but find "string" type with value: `[1,2]`');
  });

  it("gives no hint for other strings, numbers and objects", () => {
    for (const input of ["abc", 5, { a: 1 }, true]) {
      let caught: any;
      try {
        toArray(input);
      } catch (e) {
        caught = e;
      }
      expect(caught).toBeInstanceOf(TypeError);
      expect(caught.hint).toBeUndefined();
    }
  });

  describe("typed variants", () => {
    it("toStringNumberArray keeps strings and numbers and empties nullish items", () => {
      expect(toStringNumberArray(["a", 1, null, undefined, true])).toEqual(["a", 1, "", "", "true"]);
    });

    it("toStringArray stringifies each item", () => {
      expect(toStringArray([1, null, { a: 1 }, new Date(ISO_DATE)])).toEqual(["1", "", '{"a":1}', ISO_DATE]);
    });

    it("toNumberArray coerces each item with toNumber", () => {
      expect(toNumberArray(["3", "x", null, true, 2.5])).toEqual([3, 0, 0, 1, 2.5]);
    });

    it("toJSONObjectArray maps nullish items to {} and rejects a scalar item", () => {
      expect(toJSONObjectArray([{ a: 1 }, null, undefined, ""])).toEqual([{ a: 1 }, {}, {}, {}]);
      expect(() => toJSONObjectArray([1])).toThrow(/JSON Object/);
    });

    it("toJSONArray validates each item as JSON", () => {
      expect(toJSONArray([1, undefined, "a"])).toEqual([1, "", "a"]);
      expect(() => toJSONArray([() => 1])).toThrow(TypeError);
    });

    it("every typed variant propagates the not-an-array rejection", () => {
      for (const fn of [toStringNumberArray, toStringArray, toNumberArray, toJSONObjectArray, toJSONArray]) {
        expect(() => fn({ a: 1 })).toThrow(/^Type "Array" is required/);
      }
    });
  });
});

describe("combined converters", () => {
  it("toNumberOrJSONObjectArray returns a finite number as a number", () => {
    expect(toNumberOrJSONObjectArray("12")).toBe(12);
    expect(toNumberOrJSONObjectArray(0)).toBe(0);
    // Number(null) and Number("") are 0: they are finite and so count as numbers here
    expect(toNumberOrJSONObjectArray(null)).toBe(0);
    expect(toNumberOrJSONObjectArray("")).toBe(0);
  });

  it("toNumberOrJSONObjectArray treats everything non-finite as an array of JSON objects", () => {
    expect(toNumberOrJSONObjectArray([{ a: 1 }, null])).toEqual([{ a: 1 }, {}]);
    expect(toNumberOrJSONObjectArray(undefined)).toEqual([]); // Number(undefined) is NaN
    expect(() => toNumberOrJSONObjectArray("abc")).toThrow(/^Type "Array" is required/); // NaN, so the array path rejects it
  });

  it("toStringOrJSONObject keeps any string and otherwise requires a JSON object", () => {
    expect(toStringOrJSONObject("")).toBe("");
    expect(toStringOrJSONObject("{x")).toBe("{x");
    expect(toStringOrJSONObject({ a: 1 })).toEqual({ a: 1 });
    expect(toStringOrJSONObject(undefined)).toEqual({});
    expect(() => toStringOrJSONObject(3)).toThrow(/JSON Object/);
  });

  it("toArrayJSONObject picks the array branch for arrays and the object branch otherwise", () => {
    expect(toArrayJSONObject([1, undefined])).toEqual([1, ""]);
    expect(toArrayJSONObject({ a: 1 })).toEqual({ a: 1 });
    expect(toArrayJSONObject(null)).toEqual({});
    expect(() => toArrayJSONObject("x")).toThrow(/JSON Object/);
  });
});

describe("showTransform branches not reached by the primitives", () => {
  it("shows nothing for a non-null object target with a defined source (avoids long info)", () => {
    expect(showTransform("abc", { a: 1 })).toBe(false);
    expect(showTransform(1, [1])).toBe(false);
  });

  it("shows nothing for function, symbol and bigint targets", () => {
    expect(showTransform("abc", () => 1)).toBe(false);
    expect(showTransform("abc", Symbol("s"))).toBe(false);
    expect(showTransform("abc", BigInt(1))).toBe(false);
  });

  it("number target: a trimmed numeric string is not shown, a number source is", () => {
    expect(showTransform(" 12 ", 12)).toBe(false);
    expect(showTransform(12.0, 13)).toBe(true);
    expect(showTransform(true, 12)).toBe(true);
  });

  it("string target with an object source compares the JSON form exactly", () => {
    expect(showTransform({ a: 1 }, '{"a":1}')).toBe(false);
    expect(showTransform({ a: 1 }, '{"a": 1}')).toBe(true);
  });

  it("boolean target: shown when the unevaluated text is not the plain literal", () => {
    expect(showTransform("true", true, undefined)).toBe(true);
    expect(showTransform("true", true, "true")).toBe(false);
    expect(showTransform("false", true)).toBe(true);
  });
});

describe("check", () => {
  it.each([
    ["s", ["string"]],
    [1, ["number"]],
    [true, ["boolean"]],
    [undefined, ["undefined"]],
    [null, ["null"]],
    [{ a: 1 }, ["object"]],
    ["s", ["number", "string"]],
  ] as const)("accepts %p for %p and returns it unchanged", (value, types) => {
    expect(check(value, [...types])).toBe(value);
  });

  it.each([
    ["s", ["number"]],
    [1, ["string"]],
    [true, ["string", "number"]],
    [undefined, ["string"]],
    [null, ["object"]], // null is not an object here
    [{ a: 1 }, ["array", "null"]],
    [[1], ["object"]], // an array is not an object here
    [() => 1, ["string", "object", "array"]], // other typeof results fall to the throw
  ] as const)("rejects %p when only %p is allowed", (value, types) => {
    expect(() => check(value, [...types])).toThrow(TypeError);
  });

  it("transforms array items with their index as a string key", () => {
    const calls: [unknown, string][] = [];
    const result = check([10, 20], ["array"], "k", (v, key) => {
      calls.push([v, key]);
      return v * 2;
    });
    expect(result).toEqual([20, 40]);
    expect(calls).toEqual([
      [10, "0"],
      [20, "1"],
    ]);
  });

  it("without a transformer an array maps to undefined items", () => {
    expect(check([1, 2], ["array"])).toEqual([undefined, undefined]);
  });

  it("builds the message from the allowed types without 'undefined', plus the key", () => {
    expect(() => check(3, ["string", "undefined", "null"], "name")).toThrow(
      'Type "string | null" is required, but find "name: " type with value: 3'
    );
  });

  it("builds the message without a key when none is given", () => {
    expect(() => check(3, ["string"])).toThrow('Type "string" is required, but find "" type with value: 3');
  });
});

describe("toBooleanOrCss", () => {
  it.each([[undefined], [null], [""]])("maps %p to undefined", (input) => {
    expect(toBooleanOrCss(input)).toBeUndefined();
  });

  it("is case-insensitive for the boolean literals", () => {
    expect(toBooleanOrCss("true")).toBe(true);
    expect(toBooleanOrCss("TRUE")).toBe(true);
    expect(toBooleanOrCss("False")).toBe(false);
  });

  it("parses a JSON object", () => {
    expect(toBooleanOrCss('{"color":"red","style":{"margin":"1px"}}')).toEqual({
      color: "red",
      style: { margin: "1px" },
    });
  });

  it("propagates the JSON syntax error and the not-an-object rejection", () => {
    expect(() => toBooleanOrCss("{oops")).toThrow(SyntaxError);
    expect(() => toBooleanOrCss("[1]")).toThrow(/JSON Object/);
    expect(() => toBooleanOrCss("5")).toThrow(/JSON Object/);
  });
});

describe("toBooleanOrJsonObject", () => {
  it.each([[undefined], [null], [""]])("maps %p to undefined", (input) => {
    expect(toBooleanOrJsonObject(input)).toBeUndefined();
  });

  it("parses boolean literals case-insensitively", () => {
    expect(toBooleanOrJsonObject("true")).toBe(true);
    expect(toBooleanOrJsonObject("FALSE")).toBe(false);
  });

  it("accepts an object with a truthy pointAtCenter", () => {
    expect(toBooleanOrJsonObject('{"pointAtCenter":true}')).toEqual({ pointAtCenter: true });
  });

  it("rejects an object whose pointAtCenter is missing or falsy", () => {
    expect(() => toBooleanOrJsonObject("{}")).toThrow('Type "Object or Boolean" is required');
    expect(() => toBooleanOrJsonObject('{"pointAtCenter":false}')).toThrow(/Object or Boolean/);
  });

  it("propagates JSON syntax errors", () => {
    expect(() => toBooleanOrJsonObject("nope")).toThrow(SyntaxError);
  });
});
