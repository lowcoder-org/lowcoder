import { checkMentionListData, fixOldInputCompData, textInputValidate } from "comps/comps/textInputComp/textInputConstants";
import { trans } from "i18n";

const baseParams = {
  value: { value: "" },
  required: false,
  minLength: 0,
  maxLength: 0,
  validationType: "Text" as const,
  regex: /^\d+$/,
  customRule: "",
};

describe("textInputValidate precedence and text types", () => {
  it("reports the custom rule before anything else, even for an empty required field", () => {
    expect(textInputValidate({ ...baseParams, required: true, customRule: "mine" })).toEqual({ validateStatus: "error", help: "mine" });
  });

  it("checks required, then maxLength, then minLength", () => {
    expect(textInputValidate({ ...baseParams, required: true, minLength: 3 }).help).toBe(trans("prop.required"));
    const both = textInputValidate({ ...baseParams, value: { value: "abcd" }, minLength: 10, maxLength: 2 });
    expect(both.help).toBe(trans("validationDesc.maxLength", { length: 4, maxLength: 2 }));
  });

  it("accepts a value exactly at the length bounds", () => {
    expect(textInputValidate({ ...baseParams, value: { value: "abc" }, minLength: 3, maxLength: 3 })).toEqual({ validateStatus: "" });
  });

  it.each([
    { type: "Email" as const, good: "me@example.com", bad: "me@", help: trans("validationDesc.email") },
    { type: "URL" as const, good: "https://example.com/a", bad: "not a url", help: trans("validationDesc.url") },
  ])("the $type type accepts $good and rejects $bad", ({ type, good, bad, help }) => {
    expect(textInputValidate({ ...baseParams, validationType: type, value: { value: good } })).toEqual({ validateStatus: "" });
    expect(textInputValidate({ ...baseParams, validationType: type, value: { value: bad } })).toEqual({ validateStatus: "error", help });
  });

  it("the Text type accepts anything, an empty value passes the Regex type, and Regex uses the given pattern", () => {
    expect(textInputValidate({ ...baseParams, value: { value: "anything at all" } })).toEqual({ validateStatus: "" });
    expect(textInputValidate({ ...baseParams, validationType: "Regex" })).toEqual({ validateStatus: "" });
    expect(textInputValidate({ ...baseParams, validationType: "Regex", value: { value: "12" } })).toEqual({ validateStatus: "" });
    expect(textInputValidate({ ...baseParams, validationType: "Regex", value: { value: "1x" } }).help).toBe(trans("validationDesc.regex"));
  });
});

describe("fixOldInputCompData", () => {
  it("moves an old value into the default value and clears the value", () => {
    expect(fixOldInputCompData({ value: "old", other: 1 })).toEqual({ value: "", defaultValue: "old", other: 1 });
  });

  it("leaves data that already has a default value, an empty value, or nothing at all as it is", () => {
    const withDefault = { value: "v", defaultValue: "d" };
    expect(fixOldInputCompData(withDefault)).toBe(withDefault);
    const empty = { value: "" };
    expect(fixOldInputCompData(empty)).toBe(empty);
    expect(fixOldInputCompData(undefined)).toBeUndefined();
    expect(fixOldInputCompData(null)).toBeNull();
  });
});

describe("checkMentionListData", () => {
  it("turns an empty string into an empty list and returns a valid list unchanged", () => {
    expect(checkMentionListData("")).toEqual({});
    const list = { "@": ["a", "b"] };
    expect(checkMentionListData(list)).toBe(list);
  });

  it("rejects a prefix whose entries are not an array of strings", () => {
    expect(() => checkMentionListData({ "@": "nope" })).toThrow();
    expect(() => checkMentionListData({ "@": [1] })).toThrow();
  });
});
