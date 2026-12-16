import { trans } from "i18n";
import { checkName } from "./rename";

describe("checkName", () => {
  it.each(["button1", "a", "my_name", "Name_2", "x9"])("accepts %s", (name) => {
    expect(checkName(name)).toBe("");
  });

  it("refuses an empty name", () => {
    expect(checkName("")).toBe(trans("comp.nameNotEmpty"));
  });

  it.each(["1abc", "_abc", "my-name", "my name", "näme", "a.b", " a"])("refuses %s because of its characters", (name) => {
    expect(checkName(name)).toBe(trans("comp.nameRegex"));
  });

  it.each(["class", "return", "var", "undefined", "NaN", "Math", "length", "toString", "global", "name"])(
    "refuses the reserved word %s",
    (name) => {
      expect(checkName(name)).toBe(trans("comp.nameJSKeyword"));
    }
  );

  it("refuses the name of a global variable of the page", () => {
    expect(checkName("document")).toBe(trans("comp.nameGlobalVariable"));
    expect(checkName("location")).toBe(trans("comp.nameGlobalVariable"));
  });

  it("checks the characters before the reserved words", () => {
    expect(checkName("class-name")).toBe(trans("comp.nameRegex"));
  });
});
