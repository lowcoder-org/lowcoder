import { customSelectOptions } from "./customSelectOptions";

/** What a single select with custom tags adds to its listed options. */
const OPTIONS = [
  { value: "1", label: "Option 1" },
  { value: "2", label: "Option 2" },
];

function extra(value: string, inputValue: string, allowCustomTags = true) {
  const result = customSelectOptions({ options: OPTIONS, value, inputValue, allowCustomTags }).map((option) => option.value);
  console.log("[customSelectOptions]", { value, inputValue, allowCustomTags }, "->", result);
  return result;
}

describe("customSelectOptions", () => {
  test("offers the typed text first, then the current custom value", () => {
    expect(extra("old-custom", "new text")).toEqual(["new text", "old-custom"]);
  });

  test("labels an extra option with its own text", () => {
    expect(customSelectOptions({ options: OPTIONS, value: "mine", inputValue: "", allowCustomTags: true })).toEqual([{ value: "mine", label: "mine" }]);
  });

  test("lists a typed value once when it is also the current one", () => {
    expect(extra("mine", "mine")).toEqual(["mine"]);
  });

  test("offers nothing for blank text, an option's value or an option's label", () => {
    expect(extra("2", "")).toEqual([]);
    expect(extra("2", "   ")).toEqual([]);
    expect(extra("2", "1")).toEqual([]);
    expect(extra("2", "Option 1")).toEqual([]);
  });

  test("an empty value is no extra option", () => {
    expect(extra("", "")).toEqual([]);
  });

  test("offers nothing without the switch", () => {
    expect(extra("mine", "typed", false)).toEqual([]);
  });
});
