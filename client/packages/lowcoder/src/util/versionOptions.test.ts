import { getVersionOptions } from "util/versionOptions";

describe("getVersionOptions", () => {
  it("offers the first two releases when there is no version yet", () => {
    expect(getVersionOptions()).toEqual([
      { label: "v1.0.0", value: "v1.0.0" },
      { label: "v0.1.0", value: "v0.1.0" },
    ]);
    expect(getVersionOptions("")).toHaveLength(2);
  });

  it("offers the next major, minor and patch release of a version", () => {
    expect(getVersionOptions("v1.2.3").map((option) => option.value)).toEqual(["v2.0.0", "v1.3.0", "v1.2.4"]);
  });

  it("label and value are the same text", () => {
    for (const option of getVersionOptions("v0.0.0")) {
      expect(option.label).toBe(option.value);
    }
    expect(getVersionOptions("v0.0.0").map((option) => option.value)).toEqual(["v1.0.0", "v0.1.0", "v0.0.1"]);
  });

  it("counts numerically, not as text (9 becomes 10)", () => {
    expect(getVersionOptions("v1.9.9").map((option) => option.value)).toEqual(["v2.0.0", "v1.10.0", "v1.9.10"]);
    expect(getVersionOptions("v9.9.9")[0].value).toBe("v10.0.0");
  });
});
