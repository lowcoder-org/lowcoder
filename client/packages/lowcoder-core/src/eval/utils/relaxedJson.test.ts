import { relaxedJSONToJSON } from "./relaxedJson";

describe("relaxedJSONToJSON", () => {
  it("returns an empty string for empty or blank text instead of failing to parse it", () => {
    expect(relaxedJSONToJSON("", true)).toBe("");
    expect(relaxedJSONToJSON(" \n\t ", false)).toBe("");
  });

  it("turns relaxed syntax (unquoted keys, single quotes, trailing comma) into JSON", () => {
    const json = relaxedJSONToJSON("{ a: 1, 'b': 'x', }", true);
    expect(JSON.parse(json)).toEqual({ a: 1, b: "x" });
  });

  it("compact output has no insignificant whitespace, the other mode keeps a readable layout", () => {
    expect(relaxedJSONToJSON("{ a: [1, 2] }", true)).toBe('{"a":[1,2]}');
    const pretty = relaxedJSONToJSON("{ a: [1, 2] }", false);
    expect(pretty).not.toBe('{"a":[1,2]}');
    expect(JSON.parse(pretty)).toEqual({ a: [1, 2] });
  });
});
