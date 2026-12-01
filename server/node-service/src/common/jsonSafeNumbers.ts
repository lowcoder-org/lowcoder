/**
 * Numbers a service answers as text, turned into what the browser can hold: a number where it holds the same value, else
 * the text. The safe range is that of the SQL data sources (`JsonSafeIntegers` in api-service).
 */
const DECIMAL_TEXT = /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/;
const DECIMAL_PARTS = /^([+-]?)(\d*)(?:\.(\d*))?(?:[eE]([+-]?\d+))?$/;

export function isDecimalText(text: string): boolean {
  return DECIMAL_TEXT.test(text);
}

/** For the text of a whole number: a number within the safe range, else the text. */
export function toJsonSafeInteger(text: string): number | string {
  const value = Number(text);
  // `|| 0` turns -0 into 0
  return Number.isSafeInteger(value) ? value || 0 : text;
}

/** One spelling per decimal value: sign, significant digits and exponent. `undefined` for text that is no decimal. */
function canonicalDecimal(text: string): string | undefined {
  const parts = isDecimalText(text) ? DECIMAL_PARTS.exec(text) : null;
  if (!parts) {
    return undefined;
  }
  const [, sign, whole, fraction = "", exponent = "0"] = parts;
  const digits = (whole + fraction).replace(/^0+/, "");
  let length = digits.length;
  while (length > 0 && digits[length - 1] === "0") {
    length--;
  }
  if (length === 0) {
    return "0";
  }
  const scale = Number(exponent) - fraction.length + (digits.length - length);
  return `${sign === "-" ? "-" : ""}${digits.slice(0, length)}e${scale}`;
}

/**
 * For the text of any number: a number only when it prints as the same decimal value and, if whole, lies within the safe
 * range; else the text. This is a decimal round trip, not binary exactness: 0.1 is a number.
 */
export function toJsonSafeDecimal(text: string): number | string {
  const value = Number(text);
  if (!Number.isFinite(value) || (Number.isInteger(value) && !Number.isSafeInteger(value))) {
    return text;
  }
  const canonical = canonicalDecimal(text);
  return canonical !== undefined && canonical === canonicalDecimal(String(value)) ? value || 0 : text;
}
