import { colord, extend } from "colord";
import namesPlugin from "colord/plugins/names";
import { generate } from "@ant-design/colors/es";

extend([namesPlugin]);

export const gradientColors = [
  "linear-gradient(0deg, #fdfbfb 0%, #ebedee 100%)",
  "linear-gradient(45deg, #cfd9df 0%, #e2ebf0 100%)",
  "linear-gradient(90deg, #e3ffe7 0%, #d9e7ff 100%)",

  "linear-gradient(135deg, #a8edea 0%, #fed6e3 100%)",
  "linear-gradient(0deg, #fbc2eb 0%, #a6c1ee 100%)",
  "linear-gradient(45deg, #efd5ff 0%, #515ada 100%)",
  "linear-gradient(90deg, #4b6cb7 0%, #72afd3 100%)",
  "linear-gradient(135deg, #72afd3 0%, #96e6a1 100%)",

  "linear-gradient(90deg, #fa709a 0%, #fee140 100%)",
  "linear-gradient(45deg, #d53369 0%, #daae51 100%)",
  "linear-gradient(0deg, #f43b47 0%, #453a94 100%)",
  
  "linear-gradient(135deg, #00d2ff 0%, #3a47d5 100%)",
  "linear-gradient(0deg, #f8ff00 0%, #3ad59f 100%)",
  "linear-gradient(45deg, #fcff9e 0%, #c67700 100%)",
  "linear-gradient(90deg, #fad0c4 0%, #ffd1ff 100%)",
];

// Color Palette
export const constantColors = [
  "#6D83F2",
  "#5589F2",
  "#36B389",
  "#E68E50",
  "#E67373",
  "#F5FFF7",
  "#F3FAFF",
  "#FFF6E6",
  "#F5F5F6",
  "#FFFFFF",
];

export const chartColorPalette = [
  "#4C64D9",
  "#30A1F2",
  "#fac858",
  "#ee6666",
  "#3ba272",
  "#fc8452",
  "#9a60b4",
  "#ea7ccc",
  "#91cc75",
];

const toRGBA = (color: string) => {
  return colord(color).toRgbString();
};
const toHex = (color: string) => {
  return colord(color).toHex().toUpperCase();
};
const alphaOfRgba = (rgba: string) => {
  return colord(rgba).alpha().toString();
};

// The pieces of a gradient, kept as source text so that the two patterns below share them.
const GRADIENT_COLOR = String.raw`(?:#[0-9a-fA-F]{3,6}|rgba?\(\d+,\s*\d+,\s*\d+(?:,\s*\d+(?:\.\d+)?)?\)|[a-zA-Z]+)`;
const GRADIENT_STOP = GRADIENT_COLOR + String.raw`(?:\s+\d+%?)?`;
// Stops are told apart by a comma that follows the stop directly or by white space, never by nothing: with a separator that may be empty, `aaaa` reads as
// one stop or as four, and a long run of letters that fails at the end takes exponential time to refuse.
const GRADIENT_STOP_SEPARATOR = String.raw`(?:,\s*|\s+)`;
const GRADIENT_STOPS = `${GRADIENT_STOP}(?:${GRADIENT_STOP_SEPARATOR}${GRADIENT_STOP})*` + String.raw`,?\s*`;
const LINEAR_GRADIENT_PATTERN = new RegExp(
  String.raw`^linear-gradient\((?:\d+deg|to\s+(?:top|right|bottom|left)(?:\s+(?:top|right|bottom|left))?)\s*,\s*` + GRADIENT_STOPS + String.raw`\)$`,
  "i"
);
const RADIAL_GRADIENT_PATTERN = new RegExp(
  String.raw`^radial-gradient\(\s*(?:(?:circle|ellipse)\s*)?,\s*` + GRADIENT_STOPS + String.raw`\)$`,
  "i"
);

/**
 * Whether `color` is a linear or radial gradient of the forms the colour picker writes. The result decides whether a value is
 * put into CSS as it is, so the patterns accept only: the angle or direction, then stops (a colour, then an optional position)
 * separated by a comma that follows the stop directly or by white space, then an optional trailing comma. Limit: a gradient whose
 * stops follow each other with no separator at all (`#fff#000`, `rgb(1,2,3)red`), which an earlier version accepted by accident, is refused.
 */
const isValidGradient = (color?: string) => {
  if (!color) return false;
  return LINEAR_GRADIENT_PATTERN.test(color) || RADIAL_GRADIENT_PATTERN.test(color);
}

const isValidColor = (str?: string) => {
  if (!str) return false;
  return colord(str).isValid();
};

const isTransparentColor = (color?: string) => {
  if (!color) return true;
  
  // Check for common transparent values
  if (color === 'transparent' || color === '') return true;
  
  // Check if it's a valid color with alpha = 0
  try {
    const colorObj = colord(color);
    if (colorObj.isValid()) {
      return colorObj.alpha() === 0;
    }
  } catch (e) {
    // If colord can't parse it, consider it transparent
    return true;
  }
  
  return false;
};

export const isDarkColor = (colorStr: string) => {
  return brightnessCompare(colorStr, 0.75);
};

// judge color is bright
const brightnessCompare = (colorStr: string, intensity: number) => {
  const color = colord(colorStr);
  return color.brightness() < intensity;
};

/**
 * generate active color.
 * @remarks
 * get the 7th color according to the antd design
 * @see {@link https://ant-design.antgroup.com/docs/spec/colors}
 */
export const genActiveColor = (color: string) => {
  return (generate(color)[6] || darkenColor(color, 0.1)).toUpperCase();
};

/**
 * generate hover color
 * @remark
 * get the 5th color according to the antd desgin
 * @see {@link https://ant-design.antgroup.com/docs/spec/colors}
 */
export const genHoverColor = (color: string) => {
  return (generate(color)[4] || lightenColor(color, 0.1)).toUpperCase();
};

// make color lighter
export const lightenColor = (colorStr: string, intensity: number) => {
  const color = colord(colorStr);
  return color.lighten(intensity).toHex().toUpperCase();
};

export const fadeColor = (colorStr: string, alpha: number) => {
  const color = colord(colorStr);
  return color.alpha(alpha).toHex().toUpperCase();
};

// make color darker
export const darkenColor = (colorStr: string, intensity: number) => {
  const color = colord(colorStr);
  return color.darken(intensity).toHex().toUpperCase();
};

export { toRGBA, toHex, alphaOfRgba, isValidColor, isValidGradient, isTransparentColor };
