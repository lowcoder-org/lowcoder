import { act, screen } from "@testing-library/react";
import type { Store } from "redux";
import { CardComp } from "comps/comps/containerComp/cardComp";
import { ContainerComp as FloatTextContainerComp } from "comps/comps/containerComp/textContainerComp";
import { PageLayoutComp } from "comps/comps/containerComp/pageLayoutComp";
import { ColumnLayoutComp } from "comps/comps/columnLayout/columnLayout";
import { SplitLayoutComp } from "comps/comps/splitLayout";
import { registerComp, uiCompRegistry } from "comps/uiCompRegistry";
import { stubElementSizes, stubMatchMedia } from "test/browser.test.helpers";
import { mountAppRoot } from "test/compHarness.test.helpers";
import { registerRestorer, restoreProperty } from "test/teardown.test.helpers";

// Shared fixtures for the container phase (P6): DSL builders for containers with text children, the registration of the
// layout comps that the test registry (`comps/index-test`) does not hold, and one call that mounts and renders an app.
// It lives in this phase's own directory (P0c §4: a phase does not add files to `src/test/`); the `.test.helpers` name
// keeps it out of the coverage report.

export const FIXTURE_ELEMENT_WIDTH_PX = 800;

export type TextSpec = { id: string; name: string; text: string };

/** The `{ layout, items }` data of one simple container holding the given text comps, one per grid row. */
export function simpleContainerData(texts: TextSpec[]) {
  const layout: Record<string, unknown> = {};
  const items: Record<string, unknown> = {};
  texts.forEach((spec, index) => {
    layout[spec.id] = { i: spec.id, x: 0, y: index * 5, w: 6, h: 5 };
    items[spec.id] = { compType: "text", name: spec.name, comp: { text: spec.text } };
  });
  return { layout, items };
}

/** A grid item of any comp type at the given grid row. */
export function gridItem(id: string, compType: string, name: string, comp: unknown, row = 0) {
  return {
    layout: { i: id, x: 0, y: row * 20, w: 12, h: 20 },
    item: { compType, name, comp },
  };
}

/** The `{ ui: { layout, items }, hooks }` DSL of an app page holding the given grid items. */
export function appDsl(entries: ReturnType<typeof gridItem>[], hooks: unknown[] = []) {
  const layout: Record<string, unknown> = {};
  const items: Record<string, unknown> = {};
  entries.forEach((entry) => {
    layout[entry.layout.i] = entry.layout;
    items[entry.layout.i] = entry.item;
  });
  return { ui: { layout, items }, hooks };
}

/**
 * The comps of this phase that `comps/index-test` does not register (it is the registry of the comp tests). They are put
 * back out of the registry by the shared teardown, as the test set itself is (`loadTestComps`).
 */
export function registerLayoutComps() {
  const added = ["pageLayout", "columnLayout", "splitLayout", "card", "floatTextContainer"];
  const registry = uiCompRegistry as Record<string, unknown>;
  const previous = new Map(added.filter((key) => key in registry).map((key) => [key, registry[key]]));
  registerRestorer(() => {
    added.forEach((key) => {
      if (previous.has(key)) {
        registry[key] = previous.get(key);
      } else {
        delete registry[key];
      }
    });
  });
  const manifest = (name: string, comp: unknown) => ({
    name,
    enName: name,
    description: name,
    categories: ["layout"],
    keywords: name,
    isContainer: true,
    comp,
    withoutLoading: true,
    layoutInfo: { w: 24, h: 25 },
  });
  registerComp("pageLayout", manifest("Page Layout", PageLayoutComp) as any);
  registerComp("columnLayout", manifest("Column Layout", ColumnLayoutComp) as any);
  registerComp("splitLayout", manifest("Split Layout", SplitLayoutComp) as any);
  registerComp("card", manifest("Card", CardComp) as any);
  registerComp("floatTextContainer", manifest("Float Text", FloatTextContainerComp) as any);
}

/**
 * The size stub of `test/browser.test.helpers` reports a width and a height of 0. A grid ignores a size without a height
 * (`InnerGrid.onResize`), so this wraps the stub's observer to report `height` as well. Call it after `stubElementSizes`.
 */
export function reportElementHeight(height: number) {
  const Stubbed = window.ResizeObserver;
  restoreProperty(window, "ResizeObserver", Object.getOwnPropertyDescriptor(window, "ResizeObserver"));
  class ObserverWithHeight extends Stubbed {
    constructor(callback: ResizeObserverCallback) {
      super((entries, observer) =>
        callback(
          entries.map((entry) => ({ ...entry, contentRect: { ...entry.contentRect, height } })),
          observer
        )
      );
    }
  }
  Object.defineProperty(window, "ResizeObserver", { configurable: true, writable: true, value: ObserverWithHeight });
}

/**
 * Mounts an app root from the DSL (with the layout comps registered, every element reporting `FIXTURE_ELEMENT_WIDTH_PX`)
 * and renders its views. The text of every child is queryable on `screen`.
 */
export async function renderApp(dsl: unknown, options: { readOnly?: boolean; reduxStore?: Store; elementHeight?: number } = {}) {
  registerLayoutComps();
  stubMatchMedia(false); // antd's responsive observer (pagination, grid) needs it
  const sizes = stubElementSizes(FIXTURE_ELEMENT_WIDTH_PX);
  if (options.elementHeight !== undefined) {
    reportElementHeight(options.elementHeight);
  }
  const app = await mountAppRoot(dsl as any, options);
  const view = app.render({ reduxStore: options.reduxStore });
  return { app, view, sizes };
}

export async function findText(text: string) {
  return screen.findByText(text);
}

/**
 * The value of a CSS property that styled-components declared for `element` or its nearest ancestor that has it, read from
 * the style sheets as the CSS object model normalizes them (`prop: value;`). The style sheets keep the rules of every earlier
 * test in the file, so the lookup goes through the element's own classes. It exists because jsdom's element style drops
 * properties it does not know (grid).
 */
export function declaredStyle(element: Element, property: string): string | undefined {
  const rules = Array.from(document.styleSheets).flatMap((sheet) => Array.from(sheet.cssRules) as CSSStyleRule[]);
  const pattern = new RegExp(`(?:^|[{;\\s])${property}:\\s*([^;]*);`);
  for (let node: Element | null = element; node; node = node.parentElement) {
    for (const className of Array.from(node.classList)) {
      for (const rule of rules) {
        if (rule.selectorText !== `.${className}`) {
          continue;
        }
        const match = pattern.exec(rule.cssText);
        if (match) {
          return match[1].trim();
        }
      }
    }
  }
  return undefined;
}

/** Names of the editor-mode sections of a property view that the given texts identify (one unique label per group). */
export function presentTexts(texts: Record<string, string>) {
  const result: Record<string, boolean> = {};
  Object.entries(texts).forEach(([key, text]) => {
    result[key] = screen.queryAllByText(text).length > 0;
  });
  return result;
}

/**
 * Switches the timers (setTimeout, setInterval, Date) to a fake clock for the rest of the test and puts the real ones back
 * in teardown. The microtask queue stays real: `stubElementSizes` reports sizes through it. Call it after the render, then
 * move time with the returned `advance`.
 */
export function installFakeClock() {
  jest.useFakeTimers({ doNotFake: ["queueMicrotask", "nextTick", "setImmediate", "clearImmediate"] });
  registerRestorer(() => jest.useRealTimers());
  return async (ms: number) => {
    await act(async () => {
      jest.advanceTimersByTime(ms);
    });
  };
}
