import { changeChildAction, CompAction } from "lowcoder-core";
import { JSONObject } from "util/jsonTypes";
import { restoreProperty } from "test/teardown.test.helpers";

// Local helpers of the select-input comp tests (kept out of the shared `src/test/` files).
//
// Recording an event: a comp's `onEvent` child runs the handler the DSL names. The handler built here is a real `runScript`
// action whose script calls a function on `window`; the function records the event name and, optionally, a snapshot taken
// at that moment (e.g. the comp's exposed value). Limit: only events the DSL subscribes to are recorded.

/** The window property a recorded handler calls; one per test file keeps files from sharing it. */
export type EventRecorder<T = unknown> = {
  /** The `onEvent` DSL value that subscribes to `names` and runs the recording script. */
  dsl: (...names: string[]) => JSONObject[];
  /** The recorded `[eventName, snapshot]` pairs, in order. */
  calls: Array<[string, T | undefined]>;
  /** The names of the recorded events, in order. */
  names: () => string[];
};

/**
 * Installs `window[globalName]` for the current test (removed again by the shared teardown) and returns the recorder.
 * `snapshot` runs at each event and its result is stored next to the name.
 */
export function createEventRecorder<T = unknown>(globalName: string, snapshot?: () => T): EventRecorder<T> {
  const calls: Array<[string, T | undefined]> = [];
  restoreProperty(window, globalName, Object.getOwnPropertyDescriptor(window, globalName));
  Object.defineProperty(window, globalName, {
    configurable: true,
    writable: true,
    value: (name: string) => calls.push([name, snapshot?.()]),
  });
  return {
    dsl: (...names) =>
      names.map((name) => ({
        name,
        handler: {
          compType: "runScript",
          comp: { script: `window.${globalName}(${JSON.stringify(name)})` },
          condition: "",
          slowdown: "debounce",
          delay: "",
        },
      })),
    calls,
    names: () => calls.map(([name]) => name),
  };
}

/** A manual option list in the DSL shape of `optionsControl`. */
export function manualOptions(options: JSONObject[]): JSONObject {
  return { optionType: "manual", manual: { manual: options } };
}

/**
 * A freshly mounted comp reports the exposing values of its first evaluation: a default value that is linked to the value
 * (`withLinkedDefaultValue`) reaches them one evaluation later. Two harmless dispatches (the `disabled` expression set to
 * two spellings of false; a dispatch that changes nothing evaluates nothing) run that evaluation, as the first user
 * interaction or query result does in an app. Not for a test that sets `disabled` itself.
 */
export function primeExposing(target: { dispatch: (action: CompAction) => void }) {
  target.dispatch(changeChildAction("disabled", "{{false}}", false));
  target.dispatch(changeChildAction("disabled", "false", false));
}
