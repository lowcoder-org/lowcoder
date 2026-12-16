// Per-test teardown shared by the test helpers (plans/client-coverage-p0c-test-harness-plan.md §3.2, §3.3 item 12).
//
// One `afterEach` is registered when this module is imported, i.e. while the importing suite is being defined: jest
// rejects an `afterEach` that a helper registers from inside a running test. Helpers add to two lists:
//  - restorers put a boundary back (spies, descriptors, listeners, persisted state) and always run, last in first out;
//  - checks assert something about the test that just ended (e.g. "no unexpected HTTP call") and may throw.
// A check that throws does not stop the restorers: both lists run, then the first error is thrown.
//
// Limits: it only covers helpers that registered themselves; a spy a test makes by hand is not restored here.

type Restorer = () => void;
type Check = () => void;

const restorers: Restorer[] = [];
const checks: Check[] = [];
const everyTeardown: Restorer[] = [];

/** Registers `restore` to run after the current test, after the checks, in reverse order of registration. */
export function registerRestorer(restore: Restorer): void {
  restorers.push(restore);
}

/** Registers `check` to run after the current test, before the restorers. It may throw. */
export function registerCheck(check: Check): void {
  checks.push(check);
}

/**
 * Registers a restorer that puts `target[key]` back to `original`: the property descriptor captured before the change,
 * or, when `original` is undefined, no property at all (the property did not exist before).
 */
export function restoreProperty(target: object, key: PropertyKey, original: PropertyDescriptor | undefined): void {
  registerRestorer(() => {
    if (original) {
      Object.defineProperty(target, key, original);
    } else {
      delete (target as Record<PropertyKey, unknown>)[key];
    }
  });
}

/**
 * Registers `reset` to run after EVERY test of the importing suite from now on, after the restorers (it is not drained
 * like `registerRestorer`). For state that outlives a test by design, such as a module-level singleton store.
 */
export function onEveryTeardown(reset: Restorer): void {
  everyTeardown.push(reset);
}

/** Registers a restorer that puts `localStorage[key]` back: its previous value, or no entry when there was none. */
export function restoreLocalStorageItem(key: string): void {
  const previous = localStorage.getItem(key);
  registerRestorer(() => {
    if (previous === null) {
      localStorage.removeItem(key);
    } else {
      localStorage.setItem(key, previous);
    }
  });
}

/**
 * Runs and empties both lists; throws the first error after everything has run.
 * Exported so that a helper test can show that a throwing check still lets the restorers run.
 */
export function runTeardown(): void {
  const errors: unknown[] = [];
  for (const check of checks.splice(0)) {
    try {
      check();
    } catch (error) {
      errors.push(error);
    }
  }
  for (const restore of [...restorers.splice(0).reverse(), ...everyTeardown]) {
    try {
      restore();
    } catch (error) {
      errors.push(error);
    }
  }
  if (errors.length > 0) {
    throw errors[0];
  }
}

afterEach(runTeardown);
