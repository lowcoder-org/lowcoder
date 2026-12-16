import copy from "copy-to-clipboard";

// Phase 3 (table comp) local helper: recording the events a comp fires.
//
// A comp's `onEvent` child runs the handler the DSL names. The `copyToClipboard` action wraps the `copy-to-clipboard`
// module, a browser boundary that the suite mocks with `jest.mock("copy-to-clipboard")`. Each handler copies the NAME of
// its event, so the recorded calls are the ordered list of events the view fired. Limit: only the events the DSL
// subscribes to are recorded, and a suite that uses this must mock the module itself (jest hoists the mock per file).

/** The `onEvent` DSL value subscribing to every named event; each handler copies the event's name when it fires. */
export function recordedEvents(...names: string[]) {
  return names.map((name) => ({ name, handler: { compType: "copyToClipboard", comp: { value: name } } }));
}

/** The names of the events fired so far, in order. */
export function firedEvents(): string[] {
  return (copy as unknown as jest.Mock).mock.calls.map((args) => args[0] as string);
}
