import type { ConsoleMessage, Page } from "@playwright/test";

/**
 * Reads everything a page writes to its browser console, in a form a test can search for a secret.
 *
 * `ConsoleMessage.text()` prints an object argument as `JSHandle@object`, and `JSHandle.jsonValue()` throws for a circular object
 * (an Axios error holds its request, which holds the error). The logs of a failed request are exactly such objects, so each
 * argument is flattened IN THE PAGE by `serializeForSearch`: every string, number and property name reachable from it, own
 * non-enumerable members included (an `Error`'s `message` and `stack`), cycles cut, depth and count bounded.
 *
 * Limits: it reads what the page logs through `console.*` and what it throws (`pageerror`); a value reachable only through a
 * getter that throws, a function's source, or a node deeper than `SEARCH_MAX_DEPTH` is not read. It sees the page's console, not
 * the network, Redux DevTools or the server's log.
 */

/** Deepest level of an object `serializeForSearch` follows. */
export const SEARCH_MAX_DEPTH = 8;
/** Most values `serializeForSearch` reads from one argument, so a large state object cannot stall the page. */
export const SEARCH_MAX_NODES = 20_000;

/**
 * The text a search for a secret runs over: the strings, numbers, booleans and property names reachable from `root`, one per
 * line. SELF-CONTAINED on purpose (it is passed to `JSHandle.evaluate`, which sends its source to the page): it may use no
 * name of this module, so its bounds are written as literals that equal `SEARCH_MAX_DEPTH` and `SEARCH_MAX_NODES` (a unit test checks it).
 */
export function serializeForSearch(root: unknown): string {
  const parts: string[] = [];
  const seen = new WeakSet<object>();
  let nodes = 0;
  const visit = (value: unknown, depth: number): void => {
    if (value === null || value === undefined) {
      return;
    }
    const kind = typeof value;
    if (kind === "string") {
      parts.push(value as string);
      return;
    }
    if (kind === "number" || kind === "boolean" || kind === "bigint") {
      parts.push(String(value));
      return;
    }
    if (kind !== "object") {
      return;
    }
    const object = value as object;
    if (seen.has(object) || depth > 8 || nodes >= 20000) {
      return;
    }
    seen.add(object);
    for (const name of Object.getOwnPropertyNames(object)) {
      if (nodes >= 20000) {
        return;
      }
      nodes += 1;
      parts.push(name);
      let child: unknown;
      try {
        child = (object as Record<string, unknown>)[name];
      } catch {
        continue;
      }
      visit(child, depth + 1);
    }
  };
  visit(root, 0);
  return parts.join("\n");
}

/** The part of a console message `captureConsole` reads (a structural type, so a unit test needs no browser). */
export interface ReadableConsoleMessage {
  type(): string;
  text(): string;
  args(): { evaluate<R>(pageFunction: (argument: unknown) => R): Promise<R> }[];
}

/** One console message as text: its level, its own text and the flattened arguments. */
export async function consoleMessageText(message: ReadableConsoleMessage): Promise<string> {
  const flattened = await Promise.all(
    message.args().map((argument) => argument.evaluate(serializeForSearch).catch(() => "")),
  );
  return [message.type(), message.text(), ...flattened].join("\n");
}

/** The messages a page logged since `captureConsole`, ready to search. */
export interface ConsoleCapture {
  /** Every message so far as text, after the arguments of each have been read. */
  texts(): Promise<string[]>;
  /** Whether any message so far holds `needle`. A boolean, so a secret never reaches an assertion's message. */
  includes(needle: string): Promise<boolean>;
}

/** Starts reading the console and the uncaught errors of `page`. Call it BEFORE the action under test. */
export function captureConsole(page: Page): ConsoleCapture {
  const pending: Promise<string>[] = [];
  page.on("console", (message: ConsoleMessage) => {
    pending.push(consoleMessageText(message));
  });
  page.on("pageerror", (error: Error) => {
    pending.push(Promise.resolve(`pageerror\n${error.message}\n${error.stack ?? ""}`));
  });
  const texts = async (): Promise<string[]> => Promise.all([...pending]);
  return {
    texts,
    includes: async (needle) => (await texts()).some((text) => text.includes(needle)),
  };
}
