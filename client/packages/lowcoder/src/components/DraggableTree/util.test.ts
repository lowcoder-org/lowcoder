import { checkDroppableFlag } from "./util";

describe("[checkDroppableFlag]", () => {
  it("allows when there is no flag", () => {
    expect(checkDroppableFlag(undefined, "x")).toBe(true);
  });

  it("allows when the flag is true", () => {
    expect(checkDroppableFlag(true, "x")).toBe(true);
  });

  it("asks a flag function with the argument and returns its answer", () => {
    const flag = jest.fn((source: string) => source === "ok");
    expect(checkDroppableFlag(flag, "ok")).toBe(true);
    expect(checkDroppableFlag(flag, "nope")).toBe(false);
    expect(flag).toHaveBeenNthCalledWith(1, "ok");
    expect(flag).toHaveBeenNthCalledWith(2, "nope");
  });

  it("passes an undefined argument on to the flag function", () => {
    const flag = jest.fn(() => false);
    expect(checkDroppableFlag(flag, undefined)).toBe(false);
    expect(flag).toHaveBeenCalledWith(undefined);
  });

  // COV-DEF-205: a literal false flag is read as "no flag" (plans/coverage-defects.md)
  it.failing("COV-DEF-205 refuses when the flag is false", () => {
    expect(checkDroppableFlag(false, "x")).toBe(false);
  });
});
