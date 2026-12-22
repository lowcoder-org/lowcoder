import { registerRestorer, restoreProperty } from "test/teardown.test.helpers";

// Local helpers of phase 29 (app bootstrap, SDK app view, i18n, constants), kept out of the source tree (P0c §4). They add
// only what the shared helpers do not. Every change to a global registers its restorer with the shared teardown.

/** Scoped timeout of the cold heavy renders (the whole comp registry) of this phase: a per-test value, never a file-wide one. */
export const APP_SHELL_TEST_TIMEOUT_MS = 20000;

/** `test` with the scoped timeout of the cold heavy renders. */
export const appShellTest = (name: string, fn: jest.ProvidesCallback) => test(name, fn, APP_SHELL_TEST_TIMEOUT_MS);

/** `it.failing` (a known defect, COV-DEF-nnn in the name) with the same scoped timeout. */
export const appShellFailing = (name: string, fn: jest.ProvidesCallback) => it.failing(name, fn, APP_SHELL_TEST_TIMEOUT_MS);

/**
 * Runs `load` in a fresh module registry in which the browser reports `languages` as its preferred languages
 * (`navigator.languages`), so that modules that read the browser language when they load (lowcoder-core's i18n) see it.
 * The shared setup replaces `window.navigator` with a plain object, which is what is changed and put back.
 */
export function withBrowserLanguages<T>(languages: string[], load: () => T): T {
  const original = Object.getOwnPropertyDescriptor(window.navigator, "languages");
  Object.defineProperty(window.navigator, "languages", { configurable: true, value: languages });
  restoreProperty(window.navigator, "languages", original);
  let loaded!: T;
  jest.isolateModules(() => {
    loaded = load();
  });
  return loaded;
}

/** Puts `window.location` back after the test; the replaced object only has what the test gives it. */
export function stubWindowLocation(location: Partial<Location>): void {
  const original = Object.getOwnPropertyDescriptor(window, "location");
  Object.defineProperty(window, "location", { configurable: true, value: { ...window.location, ...location } });
  restoreProperty(window, "location", original);
}

/** Replaces `window.open` by a recording spy, put back after the test. */
export function stubWindowOpen(): jest.Mock {
  const original = Object.getOwnPropertyDescriptor(window, "open");
  const open = jest.fn();
  Object.defineProperty(window, "open", { configurable: true, writable: true, value: open });
  restoreProperty(window, "open", original);
  return open;
}

/** Removes the elements the test appended to `document.body` / `document.head` (by tag and id list) after it. */
export function removeAfterTest(...nodes: Node[]): void {
  registerRestorer(() => nodes.forEach((node) => node.parentNode?.removeChild(node)));
}

/** Snapshots `sessionStorage` and puts exactly its previous entries back after the test. */
export function restoreSessionStorage(): void {
  const before = Object.keys(sessionStorage).map((key) => [key, sessionStorage.getItem(key)!] as const);
  registerRestorer(() => {
    sessionStorage.clear();
    before.forEach(([key, value]) => sessionStorage.setItem(key, value));
  });
}

const LIBRARY_GLOBALS = ["numbro", "Papa", "uuid", "supabase", "kinde", "alasql"] as const;

/** The entry modules (`index.ts`) put libraries on `window`: their previous descriptors are put back after the test. */
export function restoreLibraryGlobals(): void {
  LIBRARY_GLOBALS.forEach((name) => restoreProperty(window, name, Object.getOwnPropertyDescriptor(window, name)));
}
