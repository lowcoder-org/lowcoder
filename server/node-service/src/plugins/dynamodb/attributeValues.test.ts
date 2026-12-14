import { InvalidTypedValueError, STATUS_BAD_REQUEST } from "../../common/error";
import { BAD_LENGTH } from "../../common/base64";
import {
  binariesToBase64,
  ELEMENTS_MUST_BE_NUMBERS,
  ELEMENTS_MUST_BE_TEXT,
  fromAttributeMap,
  MUST_BE_A_NUMBER,
  toAttributeMap,
  toKeyAttributeMap,
  typedBinariesToBytes,
} from "./attributeValues";

const HELLO = Buffer.from("hello");
const HELLO_BASE64 = "aGVsbG8=";
const wrapped = (value: unknown) => toAttributeMap({ a: value }).a;

describe("toAttributeMap: plain JSON", () => {
  test.each<[string, unknown, unknown]>([
    ["text", "x", { S: "x" }],
    ["a number", 2.5, { N: "2.5" }],
    ["a boolean", false, { BOOL: false }],
    ["null", null, { NULL: true }],
    ["an array of text as a list in its order", ["z", "a", "a"], { L: [{ S: "z" }, { S: "a" }, { S: "a" }] }],
    ["an array of numbers as a list", [2, 1], { L: [{ N: "2" }, { N: "1" }] }],
    ["an empty array as an empty list", [], { L: [] }],
    ["an object as a map", { x: ["y"] }, { M: { x: { L: [{ S: "y" }] } } }],
  ])("stores %s", (_case, value, expected) => {
    expect(wrapped(value)).toStrictEqual(expected);
  });
});

describe("toAttributeMap: typed values", () => {
  test.each<[string, unknown, unknown]>([
    ["a string set", { SS: ["a", "b"] }, { SS: ["a", "b"] }],
    ["a number set, numbers and text", { NS: [1, "12345678901234567890"] }, { NS: ["1", "12345678901234567890"] }],
    ["a binary", { B: HELLO_BASE64 }, { B: HELLO }],
    ["a binary from a data URL", { B: `data:text/plain;base64,${HELLO_BASE64}` }, { B: HELLO }],
    ["a binary set", { BS: [HELLO_BASE64] }, { BS: [HELLO] }],
    ["a number written as text", { N: "12345678901234567890" }, { N: "12345678901234567890" }],
  ])("sends %s", (_case, value, expected) => {
    expect(wrapped(value)).toStrictEqual(expected);
  });

  test("recognises a typed value inside a map inside a list", () => {
    expect(wrapped([{ deep: { SS: ["a"] } }])).toStrictEqual({ L: [{ M: { deep: { SS: ["a"] } } }] });
  });

  test.each<[string, unknown]>([
    ["a type key holding another JSON type", { B: 5 }],
    ["a number type holding a number", { N: 5 }],
    ["an N member holding an object", { N: { x: "1" } }],
    ["a key that is no typed-value type", { SSX: [] }],
    ["a type key with a second member", { SS: ["a"], other: 1 }],
    ["another DynamoDB type name", { S: "x" }],
  ])("keeps %s as a map", (_case, value) => {
    expect(wrapped(value)).toHaveProperty("M");
  });

  test.each<[string, unknown, string]>([
    ["a string set with a number", { SS: ["a", 1] }, ELEMENTS_MUST_BE_TEXT],
    ["a number set with a word", { NS: ["1", "one"] }, ELEMENTS_MUST_BE_NUMBERS],
    ["a binary set with a number", { BS: [1] }, ELEMENTS_MUST_BE_TEXT],
    ["a binary that is not base64", { B: "QUJDR" }, BAD_LENGTH],
    ["a number that is not one", { N: "ten" }, MUST_BE_A_NUMBER],
  ])("refuses %s and names the attribute", (_case, value, problem) => {
    let thrown: unknown;
    try {
      toAttributeMap({ outer: [{ inner: value }] });
    } catch (e) {
      thrown = e;
    }
    expect(thrown).toBeInstanceOf(InvalidTypedValueError);
    expect((thrown as InvalidTypedValueError).code).toBe(STATUS_BAD_REQUEST);
    expect((thrown as InvalidTypedValueError).message).toBe(`outer[0].inner is not a valid typed value: ${problem}.`);
  });
});

describe("fromAttributeMap", () => {
  test.each<[string, unknown, unknown]>([
    ["a safe number", { N: "42" }, 42],
    ["a decimal", { N: "1.50" }, 1.5],
    ["a large number as text", { N: "12345678901234567890" }, "12345678901234567890"],
    ["a number set, each member on its own", { NS: ["1", "12345678901234567890"] }, [1, "12345678901234567890"]],
    ["a binary as base64", { B: new Uint8Array(HELLO) }, HELLO_BASE64],
    ["a binary set as base64", { BS: [new Uint8Array(HELLO)] }, [HELLO_BASE64]],
    ["a string set as an array", { SS: ["a"] }, ["a"]],
    ["nested lists and maps", { L: [{ M: { n: { N: "9007199254740993" } } }] }, [{ n: "9007199254740993" }]],
    ["null", { NULL: true }, null],
    ["a boolean", { BOOL: false }, false],
  ])("reads %s", (_case, attribute, expected) => {
    expect(fromAttributeMap({ a: attribute })).toStrictEqual({ a: expected });
  });

  test("refuses an unknown type", () => {
    expect(() => fromAttributeMap({ a: { ZZ: 1 } })).toThrow();
  });
});

describe("typed request parameters and answers", () => {
  test("typedBinariesToBytes decodes typed binaries and leaves attribute names alone", () => {
    const request = {
      ExpressionAttributeValues: { ":b": { B: HELLO_BASE64 }, ":s": { BS: [HELLO_BASE64] }, ":m": { M: { B: { S: "x" } } } },
      Item: { B: { S: "kept" } },
    };
    expect(typedBinariesToBytes(request)).toStrictEqual({
      ExpressionAttributeValues: { ":b": { B: HELLO }, ":s": { BS: [HELLO] }, ":m": { M: { B: { S: "x" } } } },
      Item: { B: { S: "kept" } },
    });
  });

  test("binariesToBase64 turns every byte array into text and keeps other objects", () => {
    const created = new Date(0);
    expect(binariesToBase64({ Attributes: { a: { B: new Uint8Array(HELLO) } }, list: [new Uint8Array(HELLO)], created })).toStrictEqual({
      Attributes: { a: { B: HELLO_BASE64 } },
      list: [HELLO_BASE64],
      created,
    });
  });
});

describe("toKeyAttributeMap: a start key written plainly, typed, or both", () => {
  test.each<[string, Record<string, unknown>, unknown]>([
    ["a plain number", { id: 1 }, { id: { N: "1" } }],
    ["plain text", { id: "a" }, { id: { S: "a" } }],
    ["a typed number as given", { id: { N: "1" } }, { id: { N: "1" } }],
    ["typed text as given", { id: { S: "a" } }, { id: { S: "a" } }],
    ["a typed binary as given, its text unchanged", { id: { B: HELLO_BASE64 } }, { id: { B: HELLO_BASE64 } }],
    ["a typed and a plain member", { pk: { S: "a" }, sk: 2 }, { pk: { S: "a" }, sk: { N: "2" } }],
    ["a member typed S whose content is not text: a map", { id: { S: 5 } }, { id: { M: { S: { N: "5" } } } }],
  ])("%s", (_case, key, expected) => {
    expect(toKeyAttributeMap(key)).toStrictEqual(expected);
  });
});
