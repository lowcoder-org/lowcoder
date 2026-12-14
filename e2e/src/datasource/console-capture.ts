import type { ConsoleMessage, Page } from "@playwright/test";

/**
 * Reads everything a page writes to its browser console, in a form a test can search for a secret.
 *
 * `ConsoleMessage.text()` prints an object argument as `JSHandle@object`, and `JSHandle.jsonValue()` throws for a circular object
 * (an Axios error holds its request, which holds the error). The logs of a failed request are exactly such objects, so each
 * argument is flattened IN THE PAGE by `serializeForSearch`: every string, number and property name reachable from it, own
 * non-enumerable members included (an `Error`'s `message` and `stack`), cycles cut, depth and count bounded.
 *
 * An unhandled promise rejection is not a console message or a `pageerror` carrying its value: Playwright shows only the message
 * and stack, so the nested values of an Ant Design validation rejection (`values.password`) would be lost. `captureConsole`
 * therefore installs `installRejectionLogger` in the page, which logs a flattened JSON of `event.reason` with `console.error`.
 *
 * Limits: it reads what the page logs through `console.*` and what it throws (`pageerror`); a value reachable only through a
 * getter that throws, a function's source, or a node deeper than `SEARCH_MAX_DEPTH` is not read. An argument that cannot be
 * evaluated (a disposed handle) is NOT read either: it is recorded as `UNREADABLE_ARGUMENT` and `includes` throws when it finds
 * no match while one exists, so an unreadable argument never reads as "no secret". It sees the page's console, not the network,
 * Redux DevTools or the server's log. The rejection logger is added to the page's init scripts, so it applies to documents
 * loaded AFTER `captureConsole` (call it before navigating).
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

/** Line a console argument that could not be evaluated leaves in the message text; it carries nothing of the argument. */
export const UNREADABLE_ARGUMENT = "[console argument unreadable]";

/** Level of the `console` call the rejection logger makes, and the text it starts with. */
export const REJECTION_LOG_PREFIX = "unhandledrejection";

/**
 * Installed in the page (`page.addInitScript`): logs every `unhandledrejection` as `console.error(REJECTION_LOG_PREFIX, <JSON>)`,
 * the JSON being a flattened copy of `event.reason` (own property names including non-enumerable ones such as an `Error`'s
 * `message` and `stack`, cycles cut, depth 8, 20000 values). SELF-CONTAINED like `serializeForSearch`: its prefix literal equals
 * `REJECTION_LOG_PREFIX` (a unit test checks it).
 */
export function installRejectionLogger(): void {
  window.addEventListener("unhandledrejection", (event: PromiseRejectionEvent) => {
    const seen = new WeakSet<object>();
    let nodes = 0;
    const flatten = (value: unknown, depth: number): unknown => {
      if (value === null || value === undefined) {
        return null;
      }
      const kind = typeof value;
      if (kind === "string" || kind === "number" || kind === "boolean") {
        return value;
      }
      if (kind === "bigint") {
        return String(value);
      }
      if (kind !== "object") {
        return null;
      }
      const object = value as object;
      if (seen.has(object) || depth > 8 || nodes >= 20000) {
        return null;
      }
      seen.add(object);
      const out: Record<string, unknown> = {};
      for (const name of Object.getOwnPropertyNames(object)) {
        if (nodes >= 20000) {
          break;
        }
        nodes += 1;
        try {
          out[name] = flatten((object as Record<string, unknown>)[name], depth + 1);
        } catch {
          out[name] = null;
        }
      }
      return out;
    };
    let text: string;
    try {
      text = JSON.stringify(flatten(event.reason, 0));
    } catch {
      text = "{}";
    }
    console.error("unhandledrejection", text);
  });
}

/** The part of a console message `captureConsole` reads (a structural type, so a unit test needs no browser). */
export interface ReadableConsoleMessage {
  type(): string;
  text(): string;
  args(): { evaluate<R>(pageFunction: (argument: unknown) => R): Promise<R> }[];
}

/** One console message as text: its level, its own text and the flattened arguments (`UNREADABLE_ARGUMENT` for one that failed). */
export async function consoleMessageText(message: ReadableConsoleMessage): Promise<string> {
  const flattened = await Promise.all(
    message.args().map((argument) => argument.evaluate(serializeForSearch).catch(() => UNREADABLE_ARGUMENT)),
  );
  return [message.type(), message.text(), ...flattened].join("\n");
}

/** The messages a page logged since `captureConsole`, ready to search. */
export interface ConsoleCapture {
  /** Every message so far as text, after the arguments of each have been read. */
  texts(): Promise<string[]>;
  /**
   * Whether any message so far holds `needle`. A boolean, so a secret never reaches an assertion's message. When none holds it
   * and an argument of some message was unreadable, it throws (`UNREADABLE_ARGUMENT`, no content), because "absent" would be a guess.
   */
  includes(needle: string): Promise<boolean>;
}

/** Starts reading the console, the uncaught errors and the unhandled rejections of `page`. Call it BEFORE the action under test. */
export function captureConsole(page: Page): ConsoleCapture {
  const pending: Promise<string>[] = [];
  const installed = page.addInitScript(installRejectionLogger);
  installed.catch(() => undefined); // observed again by `texts`, which rethrows; this only keeps an unread rejection from escaping
  page.on("console", (message: ConsoleMessage) => {
    pending.push(consoleMessageText(message));
  });
  page.on("pageerror", (error: Error) => {
    pending.push(Promise.resolve(`pageerror\n${error.message}\n${error.stack ?? ""}`));
  });
  const texts = async (): Promise<string[]> => {
    await installed;
    return Promise.all([...pending]);
  };
  return {
    texts,
    includes: async (needle) => {
      const all = await texts();
      if (all.some((text) => text.includes(needle))) {
        return true;
      }
      if (all.some((text) => text.includes(UNREADABLE_ARGUMENT))) {
        throw new Error(`a console argument could not be read, so the absence of the searched text is unproven (${UNREADABLE_ARGUMENT})`);
      }
      return false;
    },
  };
}
