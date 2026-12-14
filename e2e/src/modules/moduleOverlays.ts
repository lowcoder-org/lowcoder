import {
  appDsl,
  button,
  containerOf,
  eventHandler,
  executeComp,
  moduleApp,
  stackItems,
  text,
  type DslItem,
} from "../dsl/builders";
import { recordedBaseHooks, recordedHook } from "../dsl/recorded";

/**
 * The overlay components that are DSL `hooks` (not on the grid): the editor lists them under "in-App Modals", opens one while
 * it is selected, and a button opens one with `executeComp(name, openMethod)`.
 */
export const OVERLAYS = {
  drawer: { compType: "drawer", name: "drawer1", openMethod: "openDrawer" },
  modal: { compType: "modal", name: "modal1", openMethod: "openModal" },
} as const;

export type Overlay = (typeof OVERLAYS)[keyof typeof OVERLAYS];

/** The text an overlay holds in its own container, and the test ids of that text and of the button that opens the overlay. */
export const OVERLAY_TEXT = "inside-overlay";
export const OVERLAY_TEXT_ID = "e2e-overlay-text";
export const OVERLAY_OPEN_BUTTON_ID = "e2e-overlay-open";
/** The text component the page of the module or app shows (so the page is not empty), its name and test id. */
export const PAGE_TEXT_ID = "e2e-page-text";
export const PAGE_TEXT_NAME = "text1";

/** The hook entry of `overlay` on its recorded default, holding the text `OVERLAY_TEXT`. */
function overlayHook(overlay: Overlay): object {
  const recorded = recordedHook(overlay.compType);
  const container = containerOf([text({ id: "ot", name: "overlayText", text: OVERLAY_TEXT, testId: OVERLAY_TEXT_ID })]);
  return { compType: overlay.compType, name: overlay.name, comp: { ...recorded.comp, container } };
}

/** The button that opens `overlay`, in the app or the module that holds it. */
function openButton(overlay: Overlay): DslItem {
  return button({
    id: "ob",
    name: "bOpen",
    text: "Open",
    testId: OVERLAY_OPEN_BUTTON_ID,
    onEvent: [eventHandler("click", executeComp(overlay.name, overlay.openMethod))],
  });
}

/** The module's own page: one text, and the button that opens its overlay when `withOpenButton`. */
function modulePageItems(overlay: Overlay, withOpenButton: boolean): DslItem[] {
  const pageText = text({ id: "mt", name: PAGE_TEXT_NAME, text: "module page", testId: PAGE_TEXT_ID });
  return withOpenButton ? [pageText, openButton(overlay)] : [pageText];
}

/** The DSL of a module (pass it to `createModule`) with `overlay` among its hooks. */
export function moduleWithOverlay(overlay: Overlay, options: { withOpenButton?: boolean } = {}): object {
  return {
    ...moduleApp({ items: modulePageItems(overlay, options.withOpenButton ?? false) }),
    hooks: [...recordedBaseHooks(), overlayHook(overlay)],
  };
}

/** The DSL of an app (pass it to `createApp`) with `overlay` among its hooks and the text `PAGE_TEXT_NAME` on its page. */
export function appWithOverlay(overlay: Overlay): object {
  return appDsl(stackItems([text({ id: "mt", name: PAGE_TEXT_NAME, text: "app page", testId: PAGE_TEXT_ID })]), {
    hooks: [overlayHook(overlay) as ReturnType<typeof recordedHook>],
  });
}
