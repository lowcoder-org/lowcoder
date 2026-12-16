import { act, fireEvent } from "@testing-library/react";
import { CompAction, customAction } from "lowcoder-core";
import { evalAndReduce } from "comps/utils";
import type { ExecuteAction } from "comps/controls/actionSelector/executeCompTypes";
import { createEditorStore } from "comps/editorStore";
import { getPromiseAfterDispatch } from "util/promiseUtils";
import { registerRestorer, restoreProperty } from "test/teardown.test.helpers";

// Helpers shared by the date/time comp tests (group gA).

const RECORDER = "__gADateEventRecorder";
/** An app width at or below the mobile limit of `checkIsMobile` (500). */
export const MOBILE_APP_WIDTH = 400;
/** The system time every date-dependent test runs at (a mid-month day, so neighbouring months exist on both sides). */
export const FIXED_NOW = new Date(2024, 5, 15, 12, 0, 0);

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

/** Runs an exposed method like a script does and resolves with the method's result (rejects with its error). */
export function callMethod(dispatch: (action: CompAction) => void, methodName: string, ...params: unknown[]) {
  return getPromiseAfterDispatch(
    dispatch,
    customAction<ExecuteAction>({ type: "execute", methodName, params: params as ExecuteAction["params"] }, false),
    { autoHandleAfterReduce: true }
  );
}

/** Runs a method without waiting for a result (for methods that do not return one). */
export function fireMethod(dispatch: (action: CompAction) => void, methodName: string, ...params: unknown[]) {
  dispatch(customAction<ExecuteAction>({ type: "execute", methodName, params: params as ExecuteAction["params"] }, false));
}

/** An editor option for `renderCompView` whose app settings give the max width (what `useIsMobile` reads). */
export function editorWithMaxWidth(maxWidth: number) {
  const settings = { maxWidth };
  const state = { getAppSettings: () => settings, getAppSettingsComp: () => ({ getView: () => settings }) };
  return { state: state as any, store: createEditorStore() };
}

/** A fixed clock for the test, put back to the real one afterwards. */
export function useFixedClock(now: Date = FIXED_NOW) {
  jest.useFakeTimers({ now });
  registerRestorer(() => {
    jest.useRealTimers();
  });
}

/** The exposed values of a comp after one more evaluation (a mounted container links the default value into `value` one pass late). */
export function exposedValues(comp: unknown): Record<string, any> {
  return (evalAndReduce(comp as any) as any).exposingValues;
}

/** Makes the app of a property-view harness mobile-sized (the user-defined max width of the app settings). */
export function setAppMaxWidth(app: { root: () => any; flush: () => void }, maxWidth: number) {
  const settings = app.root().children.settings.children.maxWidth.children;
  act(() => {
    settings.dropdown.dispatchChangeValueAction("__USER_DEFINE");
    settings.input.dispatchChangeValueAction(maxWidth);
    app.flush();
  });
}

/**
 * antd-mobile reads CSS variables of its stylesheet (`--item-height`), which jest does not load, and reports each failed
 * read through `console.error`. This drops only those reports for the current test; every other error still goes through.
 */
export function quietAntdMobileCssWarning() {
  const original = console.error;
  const spy = jest.spyOn(console, "error").mockImplementation((...args: unknown[]) => {
    if (typeof args[0] === "string" && args[0].includes("[antd-mobile: Global]")) {
      return;
    }
    original(...args);
  });
  registerRestorer(() => spy.mockRestore());
}

let popupsOfEarlierTests = new Set<Element>();

/**
 * antd-mobile's `prompt` renders a popup into `document.body`, outside the tree that testing-library unmounts, and in jsdom a
 * closed popup is hidden but never removed from the document. Call this in `beforeEach`: the popups that exist at that
 * point are remembered, so `openPopups()` / `newestPopup()` only ever see popups this test opened; after the test every
 * popup it left open is closed with a click on its mask (`closeOnMaskClick`), as a user would.
 *
 * Limit: the teardown cannot verify removal. antd-mobile never removes a closed popup in jsdom, so the click only starts
 * the close; the hidden popup stays in the document and is merely excluded from later tests by the snapshot.
 */
export function trackMobilePopupsPerTest() {
  popupsOfEarlierTests = new Set(document.querySelectorAll(".adm-popup"));
  registerRestorer(() => {
    openPopups().forEach((popup) => {
      const button = popup.querySelector<HTMLElement>(".adm-mask-aria-button");
      if (button) {
        fireEvent.click(button);
      }
    });
  });
}

/** The popups this test opened (see `trackMobilePopupsPerTest`). */
export function openPopups(): HTMLElement[] {
  return Array.from(document.querySelectorAll<HTMLElement>(".adm-popup")).filter((popup) => !popupsOfEarlierTests.has(popup));
}

/** The newest popup; throws when none is open. */
export function newestPopup(): HTMLElement {
  const popups = openPopups();
  if (popups.length === 0) {
    throw new Error("newestPopup: no antd-mobile popup is open");
  }
  return popups[popups.length - 1];
}
