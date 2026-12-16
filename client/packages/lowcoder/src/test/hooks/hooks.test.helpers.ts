// Helpers shared by the tests of `comps/hooks` (plans/client-coverage-p25-hooks-plan.md). Local to this phase: the P0c
// helpers in `src/test/` are frozen while phases run.

/** The per-test timeout of a cold antd render (modal, drawer): the full suite runs under heavy load. */
export const COLD_RENDER_TIMEOUT_MS = 20000;

type MethodHolder = {
  getMethodConfigInfo: () => { method: { name: string }; execute: (comp: any, params: unknown[]) => unknown }[];
};

/** The names of the methods a comp exposes, in declaration order. */
export function methodNamesOf(comp: MethodHolder): string[] {
  return comp.getMethodConfigInfo().map((info) => info.method.name);
}

/**
 * Runs the exposed method `name` of `comp` the way the script runner does (`executeMethod` calls `execute(comp, params)`)
 * and returns what `execute` returned. Throws when the comp has no such method, so a renamed method fails the test
 * instead of silently doing nothing.
 */
export function runMethod(comp: MethodHolder, name: string, ...params: unknown[]): unknown {
  const info = comp.getMethodConfigInfo().find((candidate) => candidate.method.name === name);
  if (!info) {
    throw new Error(`the comp has no method "${name}" (it has ${methodNamesOf(comp).join(", ")})`);
  }
  return info.execute(comp, params);
}

// ---- a DSL with overlay hooks ----------------------------------------------------------------------------------------------

export const DRAWER_NAME = "drawer1";
export const MODAL_NAME = "modal1";
export const DRAWER_CHILD_NAME = "drawerButton";
export const MODAL_CHILD_NAME = "modalButton";
export const PAGE_BUTTON_NAME = "pageButton";

const gridItem = (key: string, name: string, text: string) => ({
  items: { [key]: { compType: "button", name, comp: { text } } },
  layout: { [key]: { i: key, x: 0, y: 0, w: 6, h: 5 } },
});

/**
 * An app with a button on the page and two overlay hooks that each hold a button of their own. `visible` is the value the
 * `visible` control of both overlays starts with (the DSL stores it as a code string).
 */
export function overlayHooksDsl(visible: boolean = false) {
  return {
    ui: {
      items: { p1: { compType: "button", name: PAGE_BUTTON_NAME, comp: { text: "page" } } },
      layout: { p1: { i: "p1", x: 0, y: 0, w: 6, h: 5 } },
    },
    hooks: [
      {
        compType: "drawer",
        name: DRAWER_NAME,
        comp: { visible: String(visible), container: gridItem("d1", DRAWER_CHILD_NAME, "in drawer") },
      },
      {
        compType: "modal",
        name: MODAL_NAME,
        comp: { visible: String(visible), container: gridItem("m1", MODAL_CHILD_NAME, "in modal") },
      },
    ],
  };
}

/** The hook (a `HookComp`) of the root with this name. */
export function hookNamed(root: any, name: string): any {
  const hook = Object.values(root.children.hooks.children).find((candidate: any) => candidate.children.name.getView() === name);
  if (!hook) {
    throw new Error(`no hook named ${name}`);
  }
  return hook;
}

/** Whether the overlay hook with this name is visible (its exposed `visible` state). */
export function isOverlayVisible(root: any, name: string): boolean {
  return hookNamed(root, name).children.comp.children.visible.getView().value;
}

// ---- rendering one hook of an app --------------------------------------------------------------------------------------

/** The default hooks of an application by type: what `HookListComp` adds to a DSL that lacks them. */
export const DEFAULT_HOOK_NAMES = {
  urlParams: "url",
  screenInfo: "screenInfo",
  theme: "theme",
  localStorage: "localStorage",
  utils: "utils",
  message: "message",
  toast: "toast",
  currentUser: "currentUser",
} as const;

// ---- reading what styled-components generated --------------------------------------------------------------------------

/**
 * The declarations of the rule styled-components generated for `element` itself (the rule whose whole selector is one of the
 * element's generated classes), without the nested rules of its template (`svg`, `:hover`, children).
 */
export function ownCssOf(element: Element): string {
  const tokens = Array.from(element.classList).filter((token) => !/^(ant-|css-)/.test(token));
  return Array.from(document.styleSheets)
    .flatMap((sheet) => Array.from(sheet.cssRules))
    .filter((rule) => tokens.some((token) => rule.cssText.split("{")[0].trim() === `.${token}`))
    .map((rule) => rule.cssText.replace(/\s+/g, " "))
    .join("\n");
}

/**
 * The CSS rules styled-components generated for `element`, as text: the rules of the document's style sheets whose selector
 * names one of the element's classes other than antd's (the generated class is part of every rule of its template, nested
 * rules included).
 * Limit: a global style (`createGlobalStyle`) leaves no rule in jsdom's sheets, so this reads component styles only.
 */
export function cssRulesOf(element: Element): string {
  // antd's own classes (`ant-*` and its generated `css-*` hash) have rules of their own that are not what a test asks for
  const tokens = Array.from(element.classList).filter((token) => !/^(ant-|css-)/.test(token));
  return Array.from(document.styleSheets)
    .flatMap((sheet) => Array.from(sheet.cssRules))
    .filter((rule) => {
      const selector = rule.cssText.split("{")[0];
      return tokens.some((token) => new RegExp(`\\.${token.replace(/[^\w-]/g, "\\$&")}(?![\\w-])`).test(selector));
    })
    .map((rule) => rule.cssText.replace(/\s+/g, " "))
    .join("\n");
}
