import {
  alphaOfRgba,
  darkenColor,
  fadeColor,
  genActiveColor,
  genHoverColor,
  isDarkColor,
  isTransparentColor,
  isValidColor,
  isValidGradient,
  lightenColor,
  toHex,
  toRGBA,
} from "lowcoder-design/src/components/colorSelect/colorUtils";

// isValidGradient is covered by lowcoder/src/util/gradientValidation.test.ts and is not repeated here.

describe("[colorUtils] conversions", () => {
  it("toRGBA writes any colour notation as rgb()", () => {
    expect(toRGBA("#ff0000")).toBe("rgb(255, 0, 0)");
    expect(toRGBA("red")).toBe("rgb(255, 0, 0)");
    expect(toRGBA("#00000080")).toBe("rgba(0, 0, 0, 0.5)");
  });

  it("toHex writes upper case hex and keeps the alpha channel", () => {
    expect(toHex("red")).toBe("#FF0000");
    expect(toHex("rgb(0, 128, 0)")).toBe("#008000");
    expect(toHex("rgba(255, 0, 0, 0.5)")).toBe("#FF000080");
  });

  it("alphaOfRgba returns the opacity as text", () => {
    expect(alphaOfRgba("rgba(0, 0, 0, 0.5)")).toBe("0.5");
    expect(alphaOfRgba("rgb(0, 0, 0)")).toBe("1");
    expect(alphaOfRgba("rgba(0, 0, 0, 0)")).toBe("0");
  });
});

describe("[colorUtils] validity", () => {
  it("isValidColor accepts colours and refuses empty or unknown input", () => {
    expect(isValidColor("#fff")).toBe(true);
    expect(isValidColor("rgb(1, 2, 3)")).toBe(true);
    expect(isValidColor("red")).toBe(true);
    expect(isValidColor("not-a-color")).toBe(false);
    expect(isValidColor("")).toBe(false);
    expect(isValidColor(undefined)).toBe(false);
  });

  it.each([
    ["undefined", undefined, true],
    ["empty string", "", true],
    ["the transparent keyword", "transparent", true],
    ["zero alpha", "rgba(0, 0, 0, 0)", true],
    ["zero alpha hex", "#ff000000", true],
    ["a barely visible colour", "rgba(0, 0, 0, 0.01)", false],
    ["an opaque colour", "#ffffff", false],
    ["an unparsable string", "garbage", false],
  ])("isTransparentColor: %s", (_name, input, expected) => {
    expect(isTransparentColor(input)).toBe(expected);
  });
});

describe("[colorUtils] gradients", () => {
  it("isValidGradient refuses a missing or empty value", () => {
    expect(isValidGradient(undefined)).toBe(false);
    expect(isValidGradient("")).toBe(false);
  });
});

describe("[colorUtils] brightness", () => {
  it.each([
    ["black", "#000000", true],
    ["dark grey", "#808080", true],
    ["a grey just under the threshold", "#bdbdbd", true],
    ["a grey at the threshold", "#bfbfbf", false],
    ["light grey", "#c8c8c8", false],
    ["white", "#ffffff", false],
  ])("isDarkColor: %s", (_name, input, expected) => {
    expect(isDarkColor(input)).toBe(expected);
  });
});

describe("[colorUtils] derived colours", () => {
  it("lightenColor and darkenColor move the lightness by the given fraction", () => {
    expect(lightenColor("#000000", 0.5)).toBe("#808080");
    expect(lightenColor("#ffffff", 0.5)).toBe("#FFFFFF");
    expect(darkenColor("#ffffff", 0.5)).toBe("#808080");
    expect(darkenColor("#000000", 0.5)).toBe("#000000");
  });

  it("fadeColor sets the opacity", () => {
    expect(fadeColor("#ff0000", 0.5)).toBe("#FF000080");
    expect(fadeColor("#ff0000", 1)).toBe("#FF0000");
    expect(fadeColor("#ff0000", 0)).toBe("#FF000000");
  });

  it("genActiveColor and genHoverColor pick the 7th and 5th colour of the antd palette", () => {
    // the palette of antd's primary blue: [... #4096ff (5th), #1677ff, #0958d9 (7th), ...]
    expect(genActiveColor("#1677ff")).toBe("#0958D9");
    expect(genHoverColor("#1677ff")).toBe("#4096FF");
  });
});
