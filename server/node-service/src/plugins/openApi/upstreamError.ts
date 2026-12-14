import { UpstreamStatusError } from "../../common/error";

/** The stable start of the message: an app can test for it. */
export const UPSTREAM_STATUS_MESSAGE_PREFIX = "Request failed with status";
/** How much of an error body the message holds, so that a notification stays readable. */
export const UPSTREAM_ERROR_BODY_MAX_CHARS = 1000;
export const UPSTREAM_ERROR_BODY_TRUNCATED_MARK = " … (truncated)";
export const SECRET_MASK = "[redacted]";
/** Shorter values are not masked: they would blank out ordinary words. */
export const MIN_MASKED_SECRET_LENGTH = 6;

const CONTENT_TYPE_HEADER = "content-type";
const UNKNOWN_CONTENT_TYPE = "unknown type";
/** A character takes at most this many UTF-16 units. */
const MAX_UNITS_PER_CHAR = 2;

/** The parts of a swagger-client error answer that are read here. `text` is a string only for textual content types. */
export interface UpstreamResponse {
  statusText?: string;
  headers?: Record<string, string>;
  text?: unknown;
}

/**
 * How many characters at the end of `text` are the start of `secret`, short of the whole of it. One pass over the secret
 * and one over the end of the text (Knuth-Morris-Pratt), so a very long credential costs no more than its length.
 */
function partialSecretLength(text: string, secret: string): number {
  // fallback[i]: the longest proper start of the secret that also ends its first i + 1 characters
  const fallback = new Array<number>(secret.length).fill(0);
  const extend = (matched: number, char: string) => {
    while (matched > 0 && secret[matched] !== char) {
      matched = fallback[matched - 1];
    }
    return secret[matched] === char ? matched + 1 : matched;
  };
  for (let i = 1, matched = 0; i < secret.length; i++) {
    matched = extend(matched, secret[i]);
    fallback[i] = matched;
  }
  let matched = 0;
  // only fewer characters than the secret has, so the match can never be the whole of it
  for (let i = Math.max(0, text.length - secret.length + 1); i < text.length; i++) {
    matched = extend(matched, text[i]);
  }
  return matched;
}

/** How much of the end of `text` is the start of a secret: what a secret leaves behind when the text is cut within it. */
function cutOffSecretLength(text: string, secrets: readonly string[]): number {
  return secrets.reduce((longest, secret) => Math.max(longest, partialSecretLength(text, secret)), 0);
}

/**
 * `text` with every occurrence of each secret replaced. The occurrences are all found in the text as given, so secrets
 * that overlap or hold one another are covered whole. With `isCutOff`, an end that may be the start of a secret is
 * dropped as well.
 *
 * Not covered: a secret in another form than the one given, such as base64, URL encoding or a signature made from it.
 */
export function maskSecrets(text: string, secrets: readonly string[], isCutOff = false): string {
  const spans: [number, number][] = [];
  for (const secret of secrets.filter(Boolean)) {
    for (let from = text.indexOf(secret); from >= 0; from = text.indexOf(secret, from + 1)) {
      spans.push([from, from + secret.length]);
    }
  }
  spans.sort(([a], [b]) => a - b);
  const end = isCutOff ? text.length - cutOffSecretLength(text, secrets) : text.length;
  let masked = "";
  let copied = 0;
  for (const [from, to] of spans) {
    if (from >= end) {
      break;
    }
    // a span that starts inside the previous one only lengthens it
    if (from >= copied) {
      masked += text.slice(copied, from) + SECRET_MASK;
    }
    copied = Math.max(copied, to);
  }
  return masked + text.slice(copied, end);
}

/**
 * The text values, at any depth of `sources`, long enough to be masked.
 *
 * Not covered: shorter values and values that are not text.
 */
export function secretsOf(...sources: unknown[]): string[] {
  return sources.flatMap((source) => {
    if (typeof source === "string") {
      return source.length >= MIN_MASKED_SECRET_LENGTH ? [source] : [];
    }
    return source && typeof source === "object" ? secretsOf(...Object.values(source)) : [];
  });
}

/**
 * The part of an error answer's body that goes into the message: textual bodies masked and cut, binary ones only
 * described, nothing for an empty one.
 */
export function errorBodyExcerpt(response: UpstreamResponse, secrets: readonly string[]): string {
  const { text, headers } = response;
  if (typeof text !== "string") {
    const size = Buffer.isBuffer(text) ? text.length : (text as { size?: number } | undefined)?.size;
    return size ? `(${size} bytes of ${headers?.[CONTENT_TYPE_HEADER] || UNKNOWN_CONTENT_TYPE}, not shown)` : "";
  }
  const body = text.trim();
  // only a window of the body is masked, so a large body costs no more than a small one. It reaches past the limit by
  // the longest secret, so a secret that starts inside the limit is whole in it
  const longestSecret = secrets.reduce((longest, secret) => Math.max(longest, secret.length), 0);
  const windowLength = (UPSTREAM_ERROR_BODY_MAX_CHARS + 1) * MAX_UNITS_PER_CHAR + longestSecret;
  const isWindowed = body.length > windowLength;
  const masked = maskSecrets(body.slice(0, windowLength), secrets, isWindowed);
  const head = Array.from(masked.slice(0, (UPSTREAM_ERROR_BODY_MAX_CHARS + 1) * MAX_UNITS_PER_CHAR));
  if (!isWindowed && head.length <= UPSTREAM_ERROR_BODY_MAX_CHARS) {
    return masked;
  }
  return `${head.slice(0, UPSTREAM_ERROR_BODY_MAX_CHARS).join("")}${UPSTREAM_ERROR_BODY_TRUNCATED_MARK}`;
}

/** The error of a non-2xx answer. Neither of its messages names the URL or a header of the request. */
export function upstreamStatusError(
  error: { status: number; response?: UpstreamResponse },
  secrets: readonly string[]
): UpstreamStatusError {
  const summary = [UPSTREAM_STATUS_MESSAGE_PREFIX, error.status, error.response?.statusText].filter(Boolean).join(" ");
  const excerpt = error.response ? errorBodyExcerpt(error.response, secrets) : "";
  return new UpstreamStatusError(excerpt ? `${summary}: ${excerpt}` : summary, error.status, summary);
}
