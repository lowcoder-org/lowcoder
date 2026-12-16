import { act } from "@testing-library/react";
import { registerRestorer, restoreProperty } from "./teardown.test.helpers";

// Stubs for the browser boundaries a component test needs (P0c §3, P0b §6). Each one registers its own restorer with the
// shared teardown, so the next test starts with the original boundary. They stub only the browser, never the unit.

export const DEFAULT_ELEMENT_WIDTH_PX = 640;

/** `window.matchMedia` answering `matches` for every query (jsdom has none). */
export function stubMatchMedia(matches: boolean) {
  restoreProperty(window, "matchMedia", Object.getOwnPropertyDescriptor(window, "matchMedia"));
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    writable: true,
    value: (query: string) => ({
      matches,
      media: query,
      onchange: null,
      addListener() {},
      removeListener() {},
      addEventListener() {},
      removeEventListener() {},
      dispatchEvent: () => false,
    }),
  });
}

type ObserverRecord = { callback: ResizeObserverCallback; targets: Set<Element>; observer: ResizeObserver };

function resizeEntry(target: Element, width: number): ResizeObserverEntry {
  const contentRect = { width, height: 0, top: 0, left: 0, right: width, bottom: 0, x: 0, y: 0, toJSON: () => ({}) };
  return { target, contentRect, borderBoxSize: [], contentBoxSize: [], devicePixelContentBoxSize: [] };
}

/**
 * Element sizes and the observers of them. jsdom measures nothing: `offsetWidth` and `clientWidth` are 0 and the shared
 * setup's `ResizeObserver` never calls back. After this call every element reports `width` (`offsetWidth` and
 * `clientWidth`), and a `ResizeObserver` created by the unit records what it observes and reports the element's width once
 * when observation starts, as a browser does. `resize(element, width)` gives
 * that element another width and calls the observers of it with an entry whose `contentRect.width` is the new width,
 * the field components such as the responsive layout read (`entry.contentRect.width`).
 */
export function stubElementSizes(width: number = DEFAULT_ELEMENT_WIDTH_PX) {
  const widths = new WeakMap<Element, number>();
  const observers = new Set<ObserverRecord>();
  const widthOf = (element: Element) => widths.get(element) ?? width;

  restoreProperty(HTMLElement.prototype, "offsetWidth", Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetWidth"));
  restoreProperty(Element.prototype, "clientWidth", Object.getOwnPropertyDescriptor(Element.prototype, "clientWidth"));
  restoreProperty(window, "ResizeObserver", Object.getOwnPropertyDescriptor(window, "ResizeObserver"));
  Object.defineProperty(HTMLElement.prototype, "offsetWidth", {
    configurable: true,
    get(this: HTMLElement) {
      return widthOf(this);
    },
  });
  Object.defineProperty(Element.prototype, "clientWidth", {
    configurable: true,
    get(this: Element) {
      return widthOf(this);
    },
  });
  class StubResizeObserver {
    private readonly record: ObserverRecord;
    constructor(callback: ResizeObserverCallback) {
      this.record = { callback, targets: new Set(), observer: this as unknown as ResizeObserver };
    }
    observe(target: Element) {
      if (this.record.targets.has(target)) {
        return; // observing an element twice does not report it twice, as in a browser
      }
      this.record.targets.add(target);
      observers.add(this.record);
      // a real observer reports the size once when observation starts; width-driven components (react-resize-detector,
      // used by the grid layout) render nothing until then
      const record = this.record;
      queueMicrotask(() => {
        if (record.targets.has(target)) {
          act(() => {
            record.callback([resizeEntry(target, widthOf(target))], record.observer);
          });
        }
      });
    }
    unobserve(target: Element) {
      this.record.targets.delete(target);
    }
    disconnect() {
      this.record.targets.clear();
      observers.delete(this.record);
    }
  }
  Object.defineProperty(window, "ResizeObserver", { configurable: true, writable: true, value: StubResizeObserver });

  return {
    /** Gives `element` the width and calls the observers that observe it, inside `act`. */
    resize(element: Element, newWidth: number) {
      widths.set(element, newWidth);
      act(() => {
        observers.forEach((record) => {
          if (record.targets.has(element)) {
            record.callback([resizeEntry(element, newWidth)], record.observer);
          }
        });
      });
    },
    /** How many elements are observed right now, across all observers. */
    observedCount: () => Array.from(observers).reduce((sum, record) => sum + record.targets.size, 0),
  };
}

/**
 * Observes `navigator.clipboard.writeText`, the Clipboard API path. Call it after `setupUser()` (user-event installs its
 * own clipboard in `setup()` and replaces a stub that is already there): it then wraps the active clipboard's
 * `writeText` and calls through, so `readText()` still returns what was written. Without user-event it installs a
 * minimal clipboard. It does not see `copy-to-clipboard` (use `stubExecCommandCopy` for that library).
 */
export function stubClipboard() {
  const active = navigator.clipboard;
  if (active) {
    if (jest.isMockFunction(active.writeText)) {
      throw new Error("stubClipboard: navigator.clipboard.writeText is already a jest mock; restore it before observing");
    }
    const spy = jest.spyOn(active, "writeText");
    registerRestorer(() => spy.mockRestore());
    return {
      writes: () => spy.mock.calls.map((call) => call[0]),
      readText: () => active.readText(),
    };
  }
  const writes: string[] = [];
  let content = "";
  restoreProperty(navigator, "clipboard", Object.getOwnPropertyDescriptor(navigator, "clipboard"));
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: {
      writeText: async (text: string) => {
        writes.push(text);
        content = text;
      },
      readText: async () => content,
    },
  });
  return { writes: () => [...writes], readText: async () => content };
}

/**
 * The `document.execCommand("copy")` path used by the `copy-to-clipboard` library (jsdom has no `execCommand`). Records
 * the selected text at each copy command and answers success; any other command answers `false`. The Clipboard API path is `stubClipboard`.
 */
export function stubExecCommandCopy() {
  const copied: string[] = [];
  restoreProperty(document, "execCommand", Object.getOwnPropertyDescriptor(document, "execCommand"));
  Object.defineProperty(document, "execCommand", {
    configurable: true,
    writable: true,
    value: (command: string) => {
      if (command !== "copy") {
        return false; // only the copy command is simulated; anything else is reported as unsupported, as jsdom would
      }
      copied.push(String(document.getSelection()));
      return true;
    },
  });
  return { copied: () => [...copied] };
}
