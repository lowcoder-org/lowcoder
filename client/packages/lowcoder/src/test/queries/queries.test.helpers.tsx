import { TextDecoder, TextEncoder } from "util";
import { evalAndReduce } from "comps/utils";
import { paramsMillisecondsControl } from "comps/controls/paramsControl";
import { clearGlobalSettings, setGlobalSettings } from "comps/utils/globalSettings";
import { QueryApi } from "api/queryApi";
import { registerRestorer, restoreProperty } from "test/teardown.test.helpers";

// Phase-local helpers of the query tests (client coverage phase 18). Everything here puts back what it changes through the
// shared teardown. Limits: the fakes model only the parts of `EventSource`, `WebSocket` and `fetch` the query code reads.

/** Sets `globalThis[name]` for the current test and puts the previous descriptor back (or removes the property). */
export function stubGlobal(name: string, value: unknown) {
  restoreProperty(globalThis, name, Object.getOwnPropertyDescriptor(globalThis, name));
  Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
}

/** jsdom has no TextDecoder / TextEncoder, which every browser the application runs in has. */
export function stubTextCodec() {
  stubGlobal("TextDecoder", TextDecoder);
  stubGlobal("TextEncoder", TextEncoder);
}

/** Global settings (`comps/utils/globalSettings`) for the current test; emptied afterwards, as they are before any test. */
export function withGlobalSettings(settings: Parameters<typeof setGlobalSettings>[0]) {
  setGlobalSettings(settings);
  registerRestorer(clearGlobalSettings);
}

/** `QueryApi` keeps one cancel token per query id in a static map; each test starts and ends with it empty. */
export function resetQueryApiTokens() {
  QueryApi.queryExecuteCancelTokenSource = {};
  registerRestorer(() => {
    QueryApi.queryExecuteCancelTokenSource = {};
  });
}

/** The `timeout` property the query functions are given: the real params control of the query component. */
export function timeoutControl(value: string | number, params: { left?: number; right?: number; defaultValue?: number } = {}) {
  const Timeout = paramsMillisecondsControl({ left: 0, right: 3200 * 1000, defaultValue: 10 * 1000, ...params });
  return evalAndReduce(new Timeout({ value: value as any, dispatch: () => undefined }));
}

/** A `console` method silenced for the current test, restored afterwards. */
export function silenceConsole(method: "log" | "warn" | "error" | "info" | "debug" = "log") {
  const spy = jest.spyOn(console, method).mockImplementation(() => undefined);
  registerRestorer(() => spy.mockRestore());
  return spy;
}

/** Lets pending promise callbacks run (a macrotask turn), without a fixed delay of the code under test. */
export const nextTick = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/** `Date.now()` fixed at `ms` for the current test. */
export function freezeNow(ms: number) {
  const spy = jest.spyOn(Date, "now").mockReturnValue(ms);
  registerRestorer(() => spy.mockRestore());
}

/** The whole of `localStorage` as it is now, put back after the test (entries the test wrote are removed, those it removed return). */
export function restoreAllLocalStorage() {
  const before = Object.entries(localStorage as unknown as Record<string, string>).map(([key]) => [key, localStorage.getItem(key)] as const);
  registerRestorer(() => {
    localStorage.clear();
    before.forEach(([key, value]) => localStorage.setItem(key, value as string));
  });
}
