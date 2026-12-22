import { hookCompCategory, isHookComp, singletonHookComp } from "./hookCompTypes";

/** Every hook type the registry knows, and the category / singleton flag each must report. */
const UI_HOOKS = ["modal", "drawer", "meeting", "chatController", "toast"];
const HIDDEN_HOOKS = ["lodashJsLib", "dayJsLib", "momentJsLib", "utils", "message"];
const PLAIN_HOOKS = ["title", "windowSize", "currentTime", "localStorage", "currentUser", "screenInfo", "urlParams", "theme"];
const NON_SINGLETON_HOOKS = ["modal", "drawer", "meeting", "chatController", "toast"];
const NOT_A_HOOK = ["button", "", "Modal", "toString"];

describe("isHookComp", () => {
  test.each([...UI_HOOKS, ...HIDDEN_HOOKS, ...PLAIN_HOOKS])("%s is a hook component", (type) => {
    expect(isHookComp(type)).toBe(true);
  });

  test.each(NOT_A_HOOK)("%j is not a hook component", (type) => {
    expect(isHookComp(type)).toBe(false);
  });
});

describe("hookCompCategory", () => {
  test.each(UI_HOOKS)("%s is listed as ui", (type) => {
    expect(hookCompCategory(type)).toBe("ui");
  });

  test.each(HIDDEN_HOOKS)("%s is hidden", (type) => {
    expect(hookCompCategory(type)).toBe("hide");
  });

  test.each(PLAIN_HOOKS)("%s has no config and falls back to the hook category", (type) => {
    expect(hookCompCategory(type)).toBe("hook");
  });

  test.each(NOT_A_HOOK)("%j has no category", (type) => {
    expect(hookCompCategory(type)).toBe("");
  });
});

describe("singletonHookComp", () => {
  test.each(NON_SINGLETON_HOOKS)("%s may exist more than once", (type) => {
    expect(singletonHookComp(type)).toBe(false);
  });

  test.each([...HIDDEN_HOOKS, ...PLAIN_HOOKS])("%s defaults to a singleton", (type) => {
    expect(singletonHookComp(type)).toBe(true);
  });

  test.each(NOT_A_HOOK)("%j is not a singleton (it is no hook)", (type) => {
    expect(singletonHookComp(type)).toBe(false);
  });
});
