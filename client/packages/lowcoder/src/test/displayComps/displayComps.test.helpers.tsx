import copy from "copy-to-clipboard";
import { act, fireEvent, screen } from "@testing-library/react";
import { CompConstructor, customAction } from "lowcoder-core";
import { EMPTY_APP_DSL, mountAppRoot, renderCompView } from "test/compHarness.test.helpers";
import { restoreProperty } from "test/teardown.test.helpers";
import { JSONValue } from "util/jsonTypes";

// Phase 4 (display comps) local helpers, kept out of the shared `src/test/` files per P0c §4.
//
// Recording an event: a comp's `onEvent` child runs the handler that the DSL names. The `copyToClipboard` action is a thin
// wrapper over the `copy-to-clipboard` module (`comps/controls/actionSelector/copyToClipboardAction.tsx`), a browser
// boundary that a suite mocks with `jest.mock("copy-to-clipboard")`. Each handler copies the NAME of its event, so the
// recorded calls are the ordered list of events the view fired. Limit: only events that the DSL subscribes to are recorded.

/** One `onEvent` entry: when `name` fires, `copied` (the event's name by default) is copied, so it shows in `firedEvents()`. */
export function recordedEvent(name: string, copied: string = name) {
  return { name, handler: { compType: "copyToClipboard", comp: { value: copied } } };
}

/** The `onEvent` DSL value that subscribes to every named event and copies the event's name when it fires. */
export function recordedEvents(...names: string[]) {
  return names.map((name) => recordedEvent(name));
}

/** The names of the events fired so far, in order, read from the mocked `copy-to-clipboard` module. */
export function firedEvents(): string[] {
  return (copy as unknown as jest.Mock).mock.calls.map((args) => args[0] as string);
}

/** True when some element of the document shows exactly `text`. */
export function hasText(text: string): boolean {
  return screen.queryAllByText(text).length > 0;
}

/** The action a comp's exposed method runs on (`withMethodExposing`'s "execute" custom action), as `comp1.method()` dispatches it. */
export function executeMethodAction(methodName: string, params: unknown[] = []) {
  return customAction({ type: "execute", methodName, params }, false);
}

/**
 * Renders a comp's view through the real instance hook inside the editor state of an app root (for views that read
 * `EditorContext`, such as the avatar's name lookup or the tour's component map). `app` is the mounted root.
 */
export async function renderCompViewInEditor<T extends CompConstructor>(
  Comp: T,
  value: JSONValue,
  appDsl: JSONValue = EMPTY_APP_DSL,
  options: { readOnly?: boolean } = {}
) {
  const app = await mountAppRoot(appDsl);
  const rendered = await renderCompView(Comp, value, { ...options, editor: { state: app.editorState(), store: app.store } });
  return { app, rendered };
}

/**
 * antd's avatar draws an `<img src="">` for an empty source and falls back to its children only when the browser reports the
 * image as broken; jsdom loads nothing and never reports it. This reports every empty-source image as broken, as a browser does.
 */
export function failEmptyAvatarImages() {
  act(() => {
    document.querySelectorAll("img[src='']").forEach((image) => {
      fireEvent.error(image);
    });
  });
}

/** A ResizeObserver that can report a width AND a height (the shared size stub reports the width only). */
export function stubResizeObserverWithSize() {
  const observers: Array<{ callback: ResizeObserverCallback; targets: Set<Element> }> = [];
  restoreProperty(window, "ResizeObserver", Object.getOwnPropertyDescriptor(window, "ResizeObserver"));
  class SizedObserver {
    private record = { callback: null as unknown as ResizeObserverCallback, targets: new Set<Element>() };
    constructor(callback: ResizeObserverCallback) {
      this.record.callback = callback;
      observers.push(this.record);
    }
    observe(target: Element) {
      this.record.targets.add(target);
    }
    unobserve(target: Element) {
      this.record.targets.delete(target);
    }
    disconnect() {
      this.record.targets.clear();
    }
  }
  Object.defineProperty(window, "ResizeObserver", { configurable: true, writable: true, value: SizedObserver });
  return (size: { width: number; height: number }) =>
    act(() => {
      observers.forEach((record) =>
        record.targets.forEach((target) =>
          record.callback([{ target, contentRect: { ...size, x: 0, y: 0, top: 0, left: 0, right: size.width, bottom: size.height } } as ResizeObserverEntry], record as any)
        )
      );
    });
}

