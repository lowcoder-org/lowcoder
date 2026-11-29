import { AsyncLocalStorage } from "async_hooks";
import "./logger";

/**
 * The user's settings for the requests a plugin sends, held for the duration of one plugin call (a query run or a setup
 * request) so that the transports can read them without every plugin passing them on.
 *
 * Not covered: a request made outside `runWithOutbound`, and a transport that does not call `userHeadersFor`.
 */
export interface OutboundSettings {
  datasourceHeaders: Record<string, string>;
  queryHeaders: Record<string, string>;
}

/** Header names (compared in lower case) and name prefixes a user header must not set. */
export interface ReservedHeaders {
  names: readonly string[];
  prefixes: readonly string[];
}

export const NO_RESERVED_HEADERS: ReservedHeaders = { names: [], prefixes: [] };

/** The transport sets these from the connection or the body: a user header never replaces them. */
export const TRANSPORT_RESERVED_HEADERS: ReservedHeaders = {
  names: ["host", "content-length", "transfer-encoding", "connection"],
  prefixes: [],
};

/** Reserved while the transport derives the content type from the body. */
export const BODY_RESERVED_HEADERS: ReservedHeaders = { names: ["content-type"], prefixes: [] };

/** An RFC 7230 token: what a header name may consist of. */
const HEADER_NAME_TOKEN = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;
const LINE_BREAK = /[\r\n]/;

const store = new AsyncLocalStorage<OutboundSettings>();

export function runWithOutbound<T>(settings: OutboundSettings, fn: () => Promise<T>): Promise<T> {
  return store.run(settings, fn);
}

export function currentOutbound(): OutboundSettings | undefined {
  return store.getStore();
}

type Named = { ok: true; name: string } | { ok: false; reason: string };
type Valued = { ok: true; value: string } | { ok: false; reason: string };

function headerName(raw: unknown): Named {
  if (typeof raw !== "string" && typeof raw !== "number" && typeof raw !== "boolean") {
    return { ok: false, reason: "the name is not text" };
  }
  const name = String(raw).trim();
  return HEADER_NAME_TOKEN.test(name) ? { ok: true, name } : { ok: false, reason: "the name is blank or not a valid header name" };
}

function headerValue(raw: unknown): Valued {
  let value: unknown;
  switch (typeof raw) {
    case "string":
      value = raw;
      break;
    case "number":
    case "boolean":
    case "bigint":
      value = String(raw);
      break;
    case "undefined":
      value = "";
      break;
    case "object":
      try {
        // an expression can yield an object; stringify throws on cycles and BigInt and can return undefined
        value = raw === null ? "" : JSON.stringify(raw);
      } catch {
        return { ok: false, reason: "the value cannot be written as JSON" };
      }
      break;
    default:
      return { ok: false, reason: "the value is not data" };
  }
  if (typeof value !== "string") {
    return { ok: false, reason: "the value cannot be written as JSON" };
  }
  return LINE_BREAK.test(value) ? { ok: false, reason: "the value holds a line break" } : { ok: true, value };
}

/**
 * The headers of a saved `[{ key, value }]` list as a record. Never throws: anything that cannot be a header is left out
 * (logged by position or name, never by value). Of names that differ only in case the last one wins, with its spelling.
 * An empty value is kept: the user's entry is sent.
 */
export function headerRecordOf(list: unknown): Record<string, string> {
  if (!Array.isArray(list)) {
    return {};
  }
  const headers = new Map<string, [string, string]>();
  list.forEach((entry: unknown, index) => {
    if (entry === null || typeof entry !== "object") {
      return;
    }
    let key: unknown;
    let rawValue: unknown;
    try {
      ({ key, value: rawValue } = entry as { key?: unknown; value?: unknown });
    } catch {
      logger.warn(`header ${index} is not sent: the entry cannot be read`);
      return;
    }
    // the form saves an unused row with a blank name
    if (key === undefined || key === null || (typeof key === "string" && key.trim() === "")) {
      return;
    }
    const named = headerName(key);
    if (named.ok === false) {
      logger.warn(`header ${index} is not sent: ${named.reason}`);
      return;
    }
    const valued = headerValue(rawValue);
    if (valued.ok === false) {
      logger.warn(`header ${named.name} is not sent: ${valued.reason}`);
      return;
    }
    headers.set(named.name.toLowerCase(), [named.name, valued.value]);
  });
  return Object.fromEntries(headers.values());
}

/** `record` without the names of `reserved`, of its prefixes and of `TRANSPORT_RESERVED_HEADERS`. */
export function withoutReserved(record: Record<string, string>, reserved: ReservedHeaders = NO_RESERVED_HEADERS): Record<string, string> {
  const names = new Set([...TRANSPORT_RESERVED_HEADERS.names, ...reserved.names].map((name) => name.toLowerCase()));
  const prefixes = [...TRANSPORT_RESERVED_HEADERS.prefixes, ...reserved.prefixes].map((prefix) => prefix.toLowerCase());
  return Object.fromEntries(
    Object.entries(record).filter(([name]) => {
      const lower = name.toLowerCase();
      return !names.has(lower) && !prefixes.some((prefix) => lower.startsWith(prefix));
    })
  );
}

/**
 * The user headers to add to a request that already has the headers named in `own`. This is the precedence rule for every
 * transport: the request's own headers (the spec's security headers, a plugin's fixed headers) over the query's headers
 * over the data source's headers, names compared case-insensitively. Empty outside `runWithOutbound`.
 */
export function userHeadersFor(own: Iterable<string>, reserved: ReservedHeaders = NO_RESERVED_HEADERS): Record<string, string> {
  const settings = currentOutbound();
  if (!settings) {
    return {};
  }
  const queryNames = new Set(Object.keys(settings.queryHeaders).map((name) => name.toLowerCase()));
  const fromDatasource = Object.entries(settings.datasourceHeaders).filter(([name]) => !queryNames.has(name.toLowerCase()));
  const merged = { ...Object.fromEntries(fromDatasource), ...settings.queryHeaders };
  const ownNames = Array.from(own, (name) => name.toLowerCase());
  return withoutReserved(merged, { names: [...ownNames, ...reserved.names], prefixes: reserved.prefixes });
}
