import copy from "copy-to-clipboard";
import { act, render } from "@testing-library/react";
import { default as App } from "antd/es/app";
import GlobalInstances from "lowcoder-design/src/components/GlobalInstances";
import { ReactElement, ReactNode, useEffect, useState } from "react";
import { Provider } from "react-redux";
import { MemoryRouter, Route } from "react-router-dom";
import { CompConstructor } from "lowcoder-core";
import history from "util/history";
import { createTestStore } from "test/pageHarness.test.helpers";
import { registerRestorer } from "test/teardown.test.helpers";
import { EMPTY_APP_DSL, mountAppRoot, mountComp } from "test/compHarness.test.helpers";
import { JSONValue } from "util/jsonTypes";
import { ExternalEditorContext } from "util/context/ExternalEditorContext";
import { EditorContext } from "comps/editorState";
import { ALL_APPLICATIONS_URL, APP_EDITOR_URL } from "constants/routesURL";
import { AppTypeEnum } from "constants/applicationConstants";
import { ThemeContext } from "comps/utils/themeContext";
import { defaultTheme } from "constants/themeConstants";

// Phase 12 (modules, navigation and app layouts) local helpers, kept out of the shared `src/test/` files per P0c §4.

/** Replaces `history.push` (`util/history`, the navigation boundary of the layouts) by a recording no-op; undone after the test. */
export function spyHistoryPush() {
  const spy = jest.spyOn(history, "push").mockImplementation(() => {});
  registerRestorer(() => spy.mockRestore());
  return spy;
}

/** Replaces `window.open` by a recording no-op; undone after the test. */
export function spyWindowOpen() {
  const spy = jest.spyOn(window, "open").mockImplementation(() => null);
  registerRestorer(() => spy.mockRestore());
  return spy;
}

export type RouteParams = { applicationId?: string; viewMode?: string; appPageId?: string };


/**
 * Renders the view of a layout comp (`withViewFn` layouts read `useParams`) inside a router with the app route, a redux
 * store of the real reducers, the default app theme (style controls take their margins and paddings from it), the external
 * editor context and optionally an editor state. The comp is built by `mountComp`,
 * so a change dispatched on it is reduced by the real container, and the view is drawn again after every change of the comp.
 */
export async function renderLayoutView<T extends CompConstructor>(
  Comp: T,
  value: JSONValue,
  options: {
    route?: RouteParams;
    readOnly?: boolean;
    editorState?: any;
  } = {}
) {
  const mounted = await mountComp(Comp, value);
  const { applicationId = "app1", viewMode = "edit", appPageId } = options.route ?? {};
  const url = [ALL_APPLICATIONS_URL, applicationId, viewMode, appPageId].filter((part) => part !== undefined).join("/");
  const { store } = createTestStore();
  const tree = () => {
    const external = (
      <ExternalEditorContext.Provider
        value={{ readOnly: options.readOnly ?? false, applicationId, appType: AppTypeEnum.Application } as any}
      >
        <ThemeContext.Provider value={{ theme: defaultTheme }}>
          <EditorContext.Provider value={options.editorState}>{(mounted.comp() as any).getView()}</EditorContext.Provider>
        </ThemeContext.Provider>
      </ExternalEditorContext.Provider>
    );
    return (
      <Provider store={store}>
        <MemoryRouter initialEntries={[url]}>
          <Route path={APP_EDITOR_URL}>{external}</Route>
        </MemoryRouter>
      </Provider>
    );
  };
  // The real hook (`useCompInstance`) draws the view again when the comp changes; so does this one. The listener is added
  // BEFORE the first render: a layout that syncs a child in `useEffect` changes the comp while React is still flushing, and
  // that change must not be missed. The redraw is queued behind it. A view that the test unmounted is not drawn again.
  let mountedView = true;
  let view!: ReturnType<typeof render>;
  const rerender = () => view.rerender(tree() as ReactElement);
  const onChange = () =>
    queueMicrotask(() => {
      if (mountedView && view) {
        act(rerender);
      }
    });
  mounted.container.addChangeListener(onChange);
  registerRestorer(() => {
    mountedView = false;
    mounted.container.removeChangeListener(onChange);
  });
  view = render(tree() as ReactElement);
  const unmount = view.unmount;
  view.unmount = () => {
    mountedView = false;
    unmount();
  };
  return { ...mounted, view, store, rerender };
}

/**
 * Renders what `panel(comp)` returns for a comp inside the providers of a real editor (`mountAppRoot`'s wrapper: router,
 * redux singleton store, external editor context, editor store, property sections), and draws it again after every change
 * of the comp, as the property panel does. For comps whose editor is not `getPropertyView()` (for example `propertyView(param)`).
 */
export async function renderEditorPanel<T extends CompConstructor>(
  Comp: T,
  value: JSONValue,
  panel: (comp: InstanceType<T>) => ReactNode,
  options: { readOnly?: boolean } = {}
) {
  const app = await mountAppRoot(EMPTY_APP_DSL, options);
  const mounted = await mountComp(Comp, value, options);
  function Panel() {
    const [, setVersion] = useState(0);
    useEffect(() => {
      const refresh = () => setVersion((version) => version + 1);
      mounted.container.addChangeListener(refresh);
      return () => mounted.container.removeChangeListener(refresh);
    }, []);
    return <>{panel(mounted.comp())}</>;
  }
  const view = render(app.wrap(() => <Panel />));
  return { app, mounted, view };
}

/**
 * Records every value React assigns to the given inline style properties (`element.style[property] = value`), keyed by
 * property, in order, and undoes the recording after the test. jsdom's CSS parser drops a value it cannot parse (for example
 * a `calc()` with nested parentheses), so the element would not show what the component asked for: this reads the request.
 * The recording only sees writes made after this call.
 */
export function recordStyleWrites(properties: string[]) {
  const writes: Record<string, string[]> = Object.fromEntries(properties.map((property) => [property, []]));
  properties.forEach((property) => {
    const original = Object.getOwnPropertyDescriptor(CSSStyleDeclaration.prototype, property);
    if (!original?.set || !original.get) {
      throw new Error(`recordStyleWrites: ${property} is not an accessor property of CSSStyleDeclaration`);
    }
    Object.defineProperty(CSSStyleDeclaration.prototype, property, {
      ...original,
      set(this: CSSStyleDeclaration, value: string) {
        writes[property].push(value);
        original.set!.call(this, value);
      },
    });
    registerRestorer(() => Object.defineProperty(CSSStyleDeclaration.prototype, property, original));
  });
  return writes;
}

/**
 * Event handlers that record themselves: `copyToClipboard` is a thin wrapper over the `copy-to-clipboard` module (a browser
 * boundary a suite mocks with `jest.mock("copy-to-clipboard")`). Each handler copies the text it is given, so the calls of
 * the mock are the ordered list of events that fired. Limit: only events the DSL subscribes to are recorded.
 */
export function recordedEvent(name: string, copied: string = name) {
  return { name, handler: { compType: "copyToClipboard", comp: { value: copied } } };
}

/** The texts copied so far, in order, read from the mocked `copy-to-clipboard` module. */
export function firedEvents(): string[] {
  return (copy as unknown as jest.Mock).mock.calls.map((args) => args[0] as string);
}

/**
 * The CSS rules styled-components has put in the document: its style tags, and the rules inserted through the CSS object
 * model (which leave the tag's text empty). For asserting what a styled template resolved to.
 */
export function injectedCss(): string {
  const fromTags = Array.from(document.querySelectorAll("style")).map((tag) => tag.textContent ?? "");
  const fromRules = Array.from(document.styleSheets).flatMap((sheet) => Array.from(sheet.cssRules).map((rule) => rule.cssText));
  return [...fromTags, ...fromRules].join("\n");
}

/**
 * The CSS rules styled-components generated for `element`: the rules of the registry whose selector names one of the
 * element's classes (the generated class is part of every rule of its template, including the nested ones). Rules of
 * other components, and of earlier tests of the file (the style sheet outlives a test), are not included.
 */
export function cssFor(element: Element): string {
  const tokens = Array.from(element.classList);
  const rules = Array.from(document.styleSheets).flatMap((sheet) => Array.from(sheet.cssRules));
  return rules
    .filter((rule) => {
      const selector = rule.cssText.split("{")[0];
      return tokens.some((token) => new RegExp(`\\.${token.replace(/[^\w-]/g, "\\$&")}(?![\\w-])`).test(selector));
    })
    .map((rule) => rule.cssText.replace(/\s+/g, " "))
    .join("\n");
}

/**
 * The declarations of the rule among `cssFor(element)` whose selector is the element's generated class followed by
 * `selectorTail` (for example `.ant-menu-item-active .ant-menu-title-content`), as `{ property: value }`. Undefined when the
 * element has no such rule, so a rule that was left out cannot be mistaken for one that was written.
 */
export function declarationsOf(element: Element, selectorTail: string): Record<string, string> | undefined {
  const tokens = Array.from(element.classList);
  const rules = cssFor(element).split("\n");
  for (const rule of rules) {
    const [selector, body] = rule.split("{");
    const matches = tokens.some((token) => selector.trim() === `.${token} ${selectorTail}`);
    if (matches) {
      return Object.fromEntries(
        body
          .replace("}", "")
          .split(";")
          .map((declaration) => declaration.trim())
          .filter(Boolean)
          .map((declaration) => {
            const at = declaration.indexOf(":");
            return [declaration.slice(0, at).trim(), declaration.slice(at + 1).trim()];
          })
      );
    }
  }
  return undefined;
}

/**
 * Mounts what gives the app its global `message`, `modal` and `notification` APIs (`lowcoder-design`'s `GlobalInstances`
 * inside an antd `App`). Code that calls `messageInstance.success(...)` needs it: before it is mounted the instance is
 * undefined. The messages it shows are real DOM, so a test reads them from the document.
 */
export function mountGlobalInstances() {
  return render(
    <App>
      <GlobalInstances />
    </App>
  );
}
