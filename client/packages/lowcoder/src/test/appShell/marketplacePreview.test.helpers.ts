import { APP_DSL } from "test/appShell/appView.test.helpers";
import { registerRestorer, restoreProperty } from "test/teardown.test.helpers";
import { prepareRootElement } from "test/appShell/app.test.helpers";

// Helpers of the marketplace capture entry tests (phase 29). The entry renders when it is imported, so each scenario has its
// own test file (its own module registry): this module sets the page and the capture payload up, the file then requires the entry.

export const PAYLOAD_URL = "/__marketplace_capture_payload__";
export const CAPTURE_APP_ID = "mp-app";
export const CAPTURE_ERROR_ATTRIBUTE = "data-marketplace-capture-error";
export const CAPTURE_READY_ATTRIBUTE = "data-marketplace-capture-ready";
export const ORG_SETTINGS = { themeId: "theme-mp" };

export const CAPTURE_VIEW = {
  applicationInfoView: { applicationId: CAPTURE_APP_ID, applicationType: 1 },
  applicationDSL: APP_DSL,
  moduleDSL: {},
  orgCommonSettings: ORG_SETTINGS,
};

export type CaptureAnswer = { ok: boolean; body?: unknown } | Error;

/** Puts the page's `#root` in place and makes the global `fetch` answer the capture payload with `answer`. */
export function prepareCapturePage(answer: CaptureAnswer) {
  // the page's #root; the roots the entry creates in it are unmounted before it goes
  const root = prepareRootElement();
  const originalFetch = Object.getOwnPropertyDescriptor(globalThis, "fetch");
  const fetchMock = jest.fn(async () => {
    if (answer instanceof Error) {
      throw answer;
    }
    return { ok: answer.ok, json: async () => answer.body } as Response;
  });
  Object.defineProperty(globalThis, "fetch", { configurable: true, writable: true, value: fetchMock });
  restoreProperty(globalThis, "fetch", originalFetch);
  const headBefore = new Set(Array.from(document.head.children));
  registerRestorer(() =>
    Array.from(document.head.children)
      .filter((node) => !headBefore.has(node) && node.tagName === "STYLE" && node.textContent?.includes("Ubuntu"))
      .forEach((node) => node.remove())
  );
  return { root, fetchMock };
}
