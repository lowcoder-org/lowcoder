import { changeChildAction, CompAction, CompConstructor, customAction } from "lowcoder-core";
import { mountComp } from "test/compHarness.test.helpers";
import type { JSONValue } from "util/jsonTypes";
import type { ExecuteAction } from "comps/controls/actionSelector/executeCompTypes";
import { registerRestorer, restoreProperty } from "test/teardown.test.helpers";

// Event recording for the input comps (group gB). A comp's `onEvent` child runs the handler the DSL names; here the handler
// is a real `runScript` whose script calls a recorder on `window`, so the recorded names are the events the view really
// fired through the production event-handler path (as `jsonSchemaFormComp.test.tsx` does). Only events that the DSL
// subscribes to are recorded.

const RECORDER = "__gBInputEventRecorder";

/** The `onEvent` DSL value that subscribes to each named event and records the event's name when it runs. */
export function scriptedEvents(...names: string[]) {
  return names.map((name) => ({
    name,
    handler: {
      compType: "runScript",
      comp: { script: `window.${RECORDER}(${JSON.stringify(name)})` },
      condition: "",
      slowdown: "debounce",
      delay: "",
    },
  }));
}

/** Installs the recorder on `window` for the current test (restored afterwards) and returns the live list of names. */
export function installEventRecorder(): string[] {
  const fired: string[] = [];
  restoreProperty(window, RECORDER, Object.getOwnPropertyDescriptor(window, RECORDER));
  (window as any)[RECORDER] = (name: string) => fired.push(name);
  registerRestorer(() => {
    fired.length = 0;
  });
  return fired;
}

/** Runs an exposed method on the comp as an `executeComp` action does (a `setValue`, `clearValue`, `focus`...). */
export function callMethod(dispatch: (action: CompAction) => void, methodName: string, ...params: unknown[]) {
  dispatch(customAction<ExecuteAction>({ type: "execute", methodName, params: params as ExecuteAction["params"] }, false));
}

/**
 * Mounts a comp without a view and lets its value child follow the default value. A mounted container links them only
 * after its first real action (observed: `flush()` alone leaves the value at its initial state, any `changeChildAction`
 * links it), so one action that changes nothing (the placeholder, set to its own default) is dispatched, as a rendering
 * view does.
 */
export async function mountLinked<T extends CompConstructor>(Comp: T, value: Record<string, unknown>) {
  const mounted = await mountComp(Comp, value as JSONValue);
  mounted.dispatch(changeChildAction("placeholder", (mounted.comp() as any).children.placeholder.toJsonValue(), false));
  return mounted;
}
