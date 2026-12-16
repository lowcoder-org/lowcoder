import { message } from "antd";
import { EditorState } from "comps/editorState";
import { registerComp, uiCompRegistry } from "comps/uiCompRegistry";
import { MountedAppRoot, mountAppRoot } from "test/compHarness.test.helpers";
import { clearMockWindow, clearStyleEval } from "lowcoder-core";
import { clearGlobalSettings } from "comps/utils/globalSettings";
import { onEveryTeardown, registerCheck, registerRestorer, restoreProperty } from "test/teardown.test.helpers";
import { ActionExecuteParams } from "./types";

// Fixtures of the preload / automator phase (P7). They live in this phase's own directory (P0c §4); the `.test.helpers`
// name keeps them out of the coverage report. Everything runs against a real `RootComp` and `EditorState`
// (`test/compHarness.test.helpers`); nothing here fakes an editor.

// What the preload runtime leaves behind in the page and in module state, put back after EVERY test of a suite that imports
// this file: the sandboxed window, the style nodes `evalStyle` writes, the global settings of the organisation and the
// scripts the host-run mode appends. Nodes that existed when the test started are left alone.
const HOST_NODES = 'script, style[id^="style-for-"]';
let nodesAtTestStart = new Set<Element>();
beforeEach(() => {
  nodesAtTestStart = new Set(Array.from(document.querySelectorAll(HOST_NODES)));
});
onEveryTeardown(() => {
  clearMockWindow();
  // limit: the core keeps the eval styles of every id in one registry, so ALL of them are dropped, not only this test's
  clearStyleEval();
  clearGlobalSettings();
  // only what this test added goes; nodes that were there at its start (suite setup, an earlier test's keep) stay
  document.querySelectorAll(HOST_NODES).forEach((node) => {
    if (!nodesAtTestStart.has(node)) node.remove();
  });
});

/** Puts `window[name]` back (its previous descriptor, or no property) after the test; call it BEFORE code sets the global. */
export function restoreHostGlobal(name: string) {
  restoreProperty(window, name, Object.getOwnPropertyDescriptor(window, name));
}

/** Fake timers (and fake `Date`) for the rest of the test; the real ones come back through the shared teardown. */
export function useFakeTimersUntilTeardown() {
  jest.useFakeTimers();
  registerRestorer(() => jest.useRealTimers());
}

/**
 * Per-test timeout for the few tests that drive antd forms and menus through user-event (hundreds of ms alone, several
 * seconds on a loaded runner with coverage). It is passed to those tests one by one; no suite gets a longer default.
 */
export const SLOW_UI_TEST_MS = 20_000;

export const ROOT_TEXT_ID = "t1";
export const ROOT_TEXT_NAME = "text1";
export const ROOT_TEXT_VALUE = "hello";
export const SECOND_TEXT_ID = "t2";
export const SECOND_TEXT_NAME = "text2";
export const CONTAINER_ID = "c1";
export const CONTAINER_NAME = "container1";
export const INNER_ID = "i1";
export const INNER_NAME = "inner1";
export const BUTTON_ID = "b1";
export const BUTTON_NAME = "button1";
export const ROOT_TEXT_LAYOUT = { i: ROOT_TEXT_ID, x: 0, y: 0, w: 6, h: 5, pos: 0 };
export const SECOND_TEXT_LAYOUT = { i: SECOND_TEXT_ID, x: 6, y: 0, w: 6, h: 5, pos: 1 };
export const CONTAINER_LAYOUT = { i: CONTAINER_ID, x: 0, y: 5, w: 12, h: 20, pos: 2 };
export const INNER_LAYOUT = { i: INNER_ID, x: 0, y: 0, w: 6, h: 5, pos: 0 };
export const BUTTON_LAYOUT = { i: BUTTON_ID, x: 12, y: 0, w: 4, h: 5, pos: 3 };
export const APPLICATION_ID = "abc123";
export const PRELOAD_ID = `app-${APPLICATION_ID}`;

/** An app page: two texts, a button, and a container holding one text in its body. */
export const APP_DSL = {
  ui: {
    items: {
      [ROOT_TEXT_ID]: { compType: "text", name: ROOT_TEXT_NAME, comp: { text: ROOT_TEXT_VALUE } },
      [SECOND_TEXT_ID]: { compType: "text", name: SECOND_TEXT_NAME, comp: { text: "second" } },
      [BUTTON_ID]: { compType: "button", name: BUTTON_NAME, comp: { text: "Go" } },
      [CONTAINER_ID]: {
        compType: "container",
        name: CONTAINER_NAME,
        comp: {
          container: {
            body: {
              "0": {
                view: {
                  layout: { [INNER_ID]: INNER_LAYOUT },
                  items: { [INNER_ID]: { compType: "text", name: INNER_NAME, comp: { text: "inner" } } },
                },
              },
            },
          },
        },
      },
    },
    layout: {
      [ROOT_TEXT_ID]: ROOT_TEXT_LAYOUT,
      [SECOND_TEXT_ID]: SECOND_TEXT_LAYOUT,
      [CONTAINER_ID]: CONTAINER_LAYOUT,
      [BUTTON_ID]: BUTTON_LAYOUT,
    },
  },
  hooks: [],
};

export const EMPTY_PAGE_DSL = { ui: { items: {}, layout: {} }, hooks: [] };

/**
 * Mounts the app and makes the container comp a container for `nestComponentAction`, as the production registry does
 * (`comps/index.tsx:570`; the test registry of `comps/index-test` leaves `isContainer` out). The registry is put back by
 * the shared teardown (`loadTestComps` snapshots it).
 */
export async function mountEditor(dsl: unknown = APP_DSL): Promise<MountedAppRoot> {
  const app = await mountAppRoot(dsl as any);
  registerComp("container", { ...uiCompRegistry.container, isContainer: true } as any);
  return app;
}

/** A new `EditorState` over the root after `RootComp.preload(PRELOAD_ID)`: the root now knows its application id. */
export async function preloadedEditorState(app: MountedAppRoot): Promise<EditorState> {
  const preloaded = await app.root().preload(PRELOAD_ID);
  return new EditorState(preloaded, () => {}, false, app.store);
}

export type MessageSpies = Record<"success" | "error" | "info" | "warning" | "loading" | "destroy", jest.SpyInstance>;

/** Spies every antd `message` method the actions call, silenced, and puts them back after the test. */
export function spyOnMessages(): MessageSpies {
  const spies = {} as MessageSpies;
  (["success", "error", "info", "warning", "loading", "destroy"] as const).forEach((method) => {
    const spy = jest.spyOn(message, method as any).mockImplementation((() => undefined) as any);
    registerRestorer(() => spy.mockRestore());
    spies[method] = spy;
  });
  return spies;
}

/** Silences `console.<method>` and records the calls; the original is put back after the test. */
export function spyOnConsole(...methods: Array<"error" | "log" | "warn" | "group" | "groupEnd">) {
  return methods.map((method) => {
    const spy = jest.spyOn(console, method).mockImplementation(() => undefined);
    registerRestorer(() => spy.mockRestore());
    return spy;
  });
}

/** The `execute` params of an action, with every optional field present and null by default. */
export function executeParams(editorState: unknown, overrides: Partial<ActionExecuteParams> = {}): ActionExecuteParams {
  return {
    actionKey: "test-action",
    actionValue: "",
    actionPayload: {},
    selectedComponent: null,
    selectedEditorComponent: null,
    selectedNestComponent: null,
    selectedDynamicLayoutIndex: null,
    selectedTheme: null,
    selectedCustomShortcutAction: null,
    editorState,
    onError: jest.fn(),
    ...overrides,
  };
}

/** The layout map of the page's own grid container. */
export function pageLayout(app: MountedAppRoot): Record<string, any> {
  return app.root().children.ui.getComp()!.realSimpleContainer()!.children.layout.getView() as any;
}

/** Every UI comp of the page, nested ones included, by name. */
export function uiCompNames(app: MountedAppRoot): string[] {
  return app.editorState().uiCompInfoList().map((info) => info.name);
}

/** The page's own items by key. */
export function pageItems(app: MountedAppRoot): Record<string, any> {
  return app.root().children.ui.getComp()!.realSimpleContainer()!.children.items.children as any;
}

/**
 * Replaces the global `fetch` (the transport of `fetchJSLibrary`) with a stub that answers by exact URL with a text body, or
 * rejects for a URL mapped to an `Error`. `fetch` is not an axios/`api` call, so the P0c `stubApi`/`stubAxios` cannot see it;
 * this stub keeps their contract instead: a URL that is not routed rejects, is recorded, and FAILS THE TEST at teardown even
 * when the production code swallows the rejection. The original is put back after the test.
 */
export function stubFetchText(routes: Record<string, string | Error>) {
  const requested: string[] = [];
  const unrouted: string[] = [];
  const original = Object.getOwnPropertyDescriptor(globalThis, "fetch");
  const stub = async (input: RequestInfo | URL) => {
    const url = String(input);
    requested.push(url);
    if (!Object.prototype.hasOwnProperty.call(routes, url)) {
      unrouted.push(url);
      throw new Error(`[fetch stub] no route for ${url}`);
    }
    const answer = routes[url];
    if (answer instanceof Error) {
      throw answer;
    }
    return { text: async () => answer } as Response;
  };
  Object.defineProperty(globalThis, "fetch", { configurable: true, writable: true, value: stub });
  registerCheck(() => {
    if (unrouted.length) {
      throw new Error(`[fetch stub] unexpected request(s): ${unrouted.join(", ")}`);
    }
  });
  registerRestorer(() => {
    if (original) {
      Object.defineProperty(globalThis, "fetch", original);
    } else {
      delete (globalThis as any).fetch;
    }
  });
  return { requested: () => [...requested] };
}
