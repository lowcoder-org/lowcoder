import { getDynamicStringSegments, isDynamicSegment } from "./segmentUtils";

describe("isDynmicSegment", () => {
  it("legal dynamic string should return true from isDynamicSegment", () => {
    expect(isDynamicSegment("{{}}")).toBe(true);
    expect(isDynamicSegment("{{ button }}")).toBe(true);
  });

  it("illegal dynamic string should not return true from isDynamicSegment", () => {
    expect(isDynamicSegment("{{")).toBe(false);
    expect(isDynamicSegment("{{}")).toBe(false);
    expect(isDynamicSegment("}}{{")).toBe(false);
    expect(isDynamicSegment("plain")).toBe(false);
  });

  it("a closing that overlaps the opening does not count, one after it does", () => {
    expect(isDynamicSegment("{{}}")).toBe(true);
    expect(isDynamicSegment("a{{b}}c")).toBe(true);
    expect(isDynamicSegment("}}a{{b}}")).toBe(true);
    expect(isDynamicSegment("{{{}}")).toBe(true);
  });

  it("many unclosed openings are answered without backtracking", () => {
    const start = Date.now();
    expect(isDynamicSegment("{{{{a".repeat(20000))).toBe(false);
    expect(Date.now() - start).toBeLessThan(500);
  });
});

describe.each([
  ["", []],
  ["{{A}}", ["{{A}}"]],
  ["A {{B}}", ["A ", "{{B}}"]],
  [
    "Hello {{Customer.Name}}, the status for your order id {{orderId}} is {{status}}",
    [
      "Hello ",
      "{{Customer.Name}}",
      ", the status for your order id ",
      "{{orderId}}",
      " is ",
      "{{status}}",
    ],
  ],
  ["{{data.map(datum => {return {id: datum}})}}", ["{{data.map(datum => {return {id: datum}})}}"]],
  ["{{}}{{}}}", ["{{}}", "{{}}", "}"]],
  ["{{{}}", ["{", "{{}}"]],
  ["a{{{A}}}b", ["a", "{{{A}}}", "b"]],
  ["{{{A}} {{B}}}", ["{", "{{A}}", " ", "{{B}}", "}"]],
  ["#{{'{'}}", ["#", "{{'{'}}"]],
  ["{{", ["{{"]],
  ["}}", ["}}"]],
  ["{{ {{", ["{{ {{"]],
  ["}} }}", ["}} }}"]],
  ["}} {{", ["}} {{"]],
])("getDynamicStringSegments(%s, %j)", (dynamicString, expected) => {
  test(`returns ${expected}`, () => {
    expect(getDynamicStringSegments(dynamicString as string)).toStrictEqual(expected);
  });
});
