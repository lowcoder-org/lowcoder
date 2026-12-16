import { getHorizontalMargin, getVerticalMargin, parseMarginOrPadding } from "util/cssUtil";

describe("parseMarginOrPadding", () => {
  it("one value applies to all four sides", () => {
    expect(parseMarginOrPadding("4px")).toEqual({ top: "4px", right: "4px", bottom: "4px", left: "4px" });
  });

  it("two values are vertical then horizontal", () => {
    expect(parseMarginOrPadding("1px 2px")).toEqual({ top: "1px", right: "2px", bottom: "1px", left: "2px" });
  });

  it("three values are top, horizontal, bottom", () => {
    expect(parseMarginOrPadding("1px 2px 3px")).toEqual({ top: "1px", right: "2px", bottom: "3px", left: "2px" });
  });

  it("four values are top, right, bottom, left", () => {
    expect(parseMarginOrPadding("1px 2px 3px 4px")).toEqual({ top: "1px", right: "2px", bottom: "3px", left: "4px" });
  });

  it("more than four values is invalid and gives zero margins", () => {
    expect(parseMarginOrPadding("1px 2px 3px 4px 5px")).toEqual({ top: "0px", right: "0px", bottom: "0px", left: "0px" });
  });

  it("an empty string is one empty value", () => {
    expect(parseMarginOrPadding("")).toEqual({ top: "", right: "", bottom: "", left: "" });
  });

  it("splits on single spaces only (a double space makes an empty value, so this is three values)", () => {
    expect(parseMarginOrPadding("1px  2px")).toEqual({ top: "1px", right: "", bottom: "2px", left: "" });
  });
});

describe("getVerticalMargin", () => {
  it("adds top and bottom for one, two, three and four values", () => {
    expect(getVerticalMargin(["1px"])).toBe("(1px + 1px)");
    expect(getVerticalMargin(["1px", "2px"])).toBe("(1px + 1px)");
    expect(getVerticalMargin(["1px", "2px", "3px"])).toBe("(1px + 3px)");
    expect(getVerticalMargin(["1px", "2px", "3px", "4px"])).toBe("(1px + 3px)");
  });

  it("is 0px for no values or too many", () => {
    expect(getVerticalMargin([])).toBe("0px");
    expect(getVerticalMargin(["1px", "2px", "3px", "4px", "5px"])).toBe("0px");
  });
});

describe("getHorizontalMargin", () => {
  it("adds left and right for one, two and four values", () => {
    expect(getHorizontalMargin(["1px"])).toBe("(1px + 1px)");
    expect(getHorizontalMargin(["1px", "2px"])).toBe("(2px + 2px)");
    expect(getHorizontalMargin(["1px", "2px", "3px", "4px"])).toBe("(2px + 4px)");
  });

  it("is 0px for no values or too many", () => {
    expect(getHorizontalMargin([])).toBe("0px");
    expect(getHorizontalMargin(["1px", "2px", "3px", "4px", "5px"])).toBe("0px");
  });

  // COV-DEF-058: with three values left and right are both the second value (see parseMarginOrPadding), but the sum reads a
  // fourth value that does not exist (plans/coverage-defects.md)
  it.failing("COV-DEF-058 three values give the horizontal margin of the second value on both sides", () => {
    expect(getHorizontalMargin(["1px", "2px", "3px"])).toBe("(2px + 2px)");
  });
});
