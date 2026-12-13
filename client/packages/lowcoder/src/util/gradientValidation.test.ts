import { gradientColors, isValidGradient } from "components/colorSelect/colorUtils";

/**
 * The patterns behind `isValidGradient`. The result decides whether a value is written into CSS as it is, so the property that
 * matters is that the rewritten patterns accept nothing the earlier ones refused, and that a long input is refused quickly.
 *
 * Limits: the comparison with the earlier patterns is over generated strings (a fixed seed), not a proof.
 */
const TAG = "[gradientValidation.test] ";

/** The patterns of `isValidGradient` before the rewrite, kept here as the reference for the comparison. */
const EARLIER_LINEAR = /^linear-gradient\((\d+deg|to\s+(top|right|bottom|left)(\s+(top|right|bottom|left))?)\s*,\s*((#[0-9a-fA-F]{3,6}|rgba?\(\d+,\s*\d+,\s*\d+(,\s*\d+(\.\d+)?)?\)|[a-zA-Z]+)(\s+\d+%?)?,?\s*)+\)$/i;
const EARLIER_RADIAL = /^radial-gradient\(\s*(circle|ellipse)?\s*,\s*((#[0-9a-fA-F]{3,6}|rgba?\(\d+,\s*\d+,\s*\d+(,\s*\d+(\.\d+)?)?\)|[a-zA-Z]+)(\s+\d+%?)?,?\s*)+\)$/i;
const earlierAccepts = (value: string) => EARLIER_LINEAR.test(value) || EARLIER_RADIAL.test(value);

const REFUSAL_TIME_LIMIT_MS = 250;
const LONG_RUN = 20_000;
const GENERATED_STRINGS = 300_000;
const GENERATED_TOKENS_MAX = 10;
const PRNG_SEED = 20261213;

const TOKENS = [
  "linear-gradient(", "radial-gradient(", "0deg", "45deg", "to top", "to right bottom", "circle", "ellipse", ",", ", ", " ", "  ",
  "#fff", "#00ff00", "red", "blue", "50%", "100", "rgb(1,2,3)", "rgba(1, 2, 3, 0.5)", ")", "(", "a", "#", ";", "url(x)",
];

/** A small deterministic generator (mulberry32), so a failure repeats. */
function prng(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function timeOf(action: () => void): number {
  const start = Date.now();
  action();
  return Date.now() - start;
}

describe("isValidGradient", () => {
  test("accepts every gradient of the colour picker's presets", () => {
    for (const preset of gradientColors) {
      expect({ preset, valid: isValidGradient(preset) }).toEqual({ preset, valid: true });
    }
    console.log(TAG + gradientColors.length + " presets accepted");
  });

  test.each([
    "linear-gradient(90deg, #fff 0%, #000 100%)",
    "linear-gradient(to right, red, blue)",
    "linear-gradient(to top right, rgba(1, 2, 3, 0.5) 10%, #abc 90%)",
    "radial-gradient(circle, #fff 0%, #000 100%)",
    "radial-gradient(, red, blue)",
    "radial-gradient( ellipse , red blue )",
    "linear-gradient(0deg, red, blue,)",
  ])("accepts %s", (value) => {
    expect(isValidGradient(value)).toBe(true);
  });

  test.each([
    "",
    undefined,
    "red",
    "linear-gradient(0deg, red, blue); color: red",
    "linear-gradient(0deg, url(x) 0%, blue)",
    "linear-gradient(0deg, red, blue) }",
    "linear-gradient(0deg red, blue)",
    "radial-gradient(square, red, blue)",
    // stops with nothing between them were accepted by accident before the rewrite
    "linear-gradient(0deg, #fff#000)",
    "linear-gradient(0deg, rgb(1,2,3)red)",
    // white space before a comma was refused before the rewrite and still is
    "linear-gradient(0deg, red , blue)",
    "radial-gradient(circle, ato topellipse  ,)",
  ])("refuses %s", (value) => {
    expect(isValidGradient(value)).toBe(false);
  });

  test("accepts nothing that the earlier patterns refused, over generated strings", () => {
    const random = prng(PRNG_SEED);
    let accepted = 0;
    for (let n = 0; n < GENERATED_STRINGS; n++) {
      const count = 1 + Math.floor(random() * GENERATED_TOKENS_MAX);
      let value = random() < 0.7 ? (random() < 0.5 ? "linear-gradient(0deg," : "radial-gradient(circle,") : "";
      for (let i = 0; i < count; i++) {
        value += TOKENS[Math.floor(random() * TOKENS.length)];
      }
      if (random() < 0.7) {
        value += ")";
      }
      if (isValidGradient(value)) {
        accepted++;
        if (!earlierAccepts(value)) {
          throw new Error("accepted but refused by the earlier patterns: " + JSON.stringify(value));
        }
      }
    }
    console.log(TAG + accepted + " of " + GENERATED_STRINGS + " generated strings accepted, each also by the earlier patterns");
    expect(accepted).toBeGreaterThan(0);
  });

  test.each(["a", "#", " ", "1", ",a", "a "])("refuses a long run of %j without a long wait", (unit) => {
    for (const head of ["linear-gradient(0deg,", "radial-gradient(circle,"]) {
      const value = head + unit.repeat(LONG_RUN) + "!";
      const elapsed = timeOf(() => expect(isValidGradient(value)).toBe(false));
      console.log(TAG + head + " + " + LONG_RUN + " x " + JSON.stringify(unit) + " refused in " + elapsed + " ms");
      expect(elapsed).toBeLessThan(REFUSAL_TIME_LIMIT_MS);
    }
  });
});
