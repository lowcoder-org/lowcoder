import { formatEnvironmentType, getEnvironmentHeaderGradient, getEnvironmentTagColor } from "./environmentUtils";

const DEFAULT_GRADIENT = "linear-gradient(135deg, #1890ff 0%, #096dd9 100%)";
const PROD_GRADIENT = "linear-gradient(135deg, #f5222d 0%, #fa8c16 100%)";
const PREPROD_GRADIENT = "linear-gradient(135deg, #fa8c16 0%, #faad14 100%)";
const TEST_GRADIENT = "linear-gradient(135deg, #722ed1 0%, #b37feb 100%)";

describe("getEnvironmentTagColor", () => {
  test.each([
    ["PROD", "red"],
    ["PREPROD", "orange"],
    ["TEST", "purple"],
    ["DEV", "blue"],
    ["prod", "red"],
    ["PrePrOd", "orange"],
    ["staging", "default"],
    ["", "default"],
    [undefined, "default"],
  ])("%s gives %s", (type, color) => {
    expect(getEnvironmentTagColor(type)).toBe(color);
  });
});

describe("getEnvironmentHeaderGradient", () => {
  test.each([
    ["PROD", PROD_GRADIENT],
    ["preprod", PREPROD_GRADIENT],
    ["TEST", TEST_GRADIENT],
    ["DEV", DEFAULT_GRADIENT],
    ["unknown-type", DEFAULT_GRADIENT],
    [undefined, DEFAULT_GRADIENT],
  ])("%s gives its gradient", (type, gradient) => {
    expect(getEnvironmentHeaderGradient(type)).toBe(gradient);
  });

  test("the four known stages have four different gradients", () => {
    const gradients = ["PROD", "PREPROD", "TEST", "DEV"].map(getEnvironmentHeaderGradient);

    expect(new Set(gradients).size).toBe(4);
    expect(getEnvironmentHeaderGradient("DEV")).toBe(getEnvironmentHeaderGradient(undefined));
  });
});

describe("formatEnvironmentType", () => {
  test.each([
    ["dev", "DEV"],
    ["Prod", "PROD"],
    ["PREPROD", "PREPROD"],
    [undefined, "TEST"],
    ["", "TEST"],
  ])("%s is shown as %s", (type, shown) => {
    expect(formatEnvironmentType(type)).toBe(shown);
  });
});
