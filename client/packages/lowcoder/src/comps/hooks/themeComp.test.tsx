// the helper comes first: it replaces the production store module with the test store before anything else imports it
import { mountAppRoot } from "test/compHarness.test.helpers";
import { act } from "@testing-library/react";
import { reduxStore } from "redux/store/store";
import { ReduxActionTypes } from "constants/reduxActionConstants";
import { clearGlobalSettings, setGlobalSettings } from "comps/utils/globalSettings";
import { registerRestorer, restoreLocalStorageItem } from "test/teardown.test.helpers";
import { runMethod } from "test/hooks/hooks.test.helpers";

const LOCAL_THEME_KEY = "theme_id";
const THEME_HOOK = "theme";
const LIGHT = { id: "t-light", name: "Light", updateTime: 1, theme: {} };
const DARK = { id: "t-dark", name: "Dark", updateTime: 2, theme: {} };
const BRAND = { id: "t-brand", name: "Brand", updateTime: 3, theme: {} };
const NO_THEME = { id: "", name: "", allThemes: [] };

const summary = (theme: { id: string; name: string }) => ({ id: theme.id, name: theme.name });

type App = Awaited<ReturnType<typeof mountAppRoot>>;

/** The app with the default hooks, whose `theme` hook is rendered; `appThemeId` is the theme the app is set to use. */
async function mountThemeApp(appThemeId?: string) {
  restoreLocalStorageItem(LOCAL_THEME_KEY);
  localStorage.removeItem(LOCAL_THEME_KEY);
  registerRestorer(clearGlobalSettings);
  const dsl: any = { ui: { items: {}, layout: {} }, hooks: [] };
  if (appThemeId) {
    dsl.settings = { themeId: appThemeId };
  }
  const app = await mountAppRoot(dsl);
  const themeHook = () => (app.root().children.hooks as any).nameAndExposingInfo()[THEME_HOOK];
  const render = async () => {
    const view = app.render({
      views: (root: any) => {
        const hook = Object.values(root.children.hooks.children).find((h: any) => h.children.name.getView() === THEME_HOOK) as any;
        return <>{hook.getView()}</>;
      },
    });
    await act(async () => {});
    return view;
  };
  return { app, themeHook, exposed: () => themeHook().propertyValue, render };
}

/** Puts these themes into the organisation settings of the store, as a fetch of the settings does. */
async function storeThemes(themes: unknown[]) {
  await act(async () => {
    reduxStore.dispatch({ type: ReduxActionTypes.FETCH_COMMON_SETTING_SUCCESS, payload: { data: { themeList: themes } } } as any);
  });
}

const callSwitchTo = async (app: App, ...params: unknown[]) => {
  const hook = (app.root().children.hooks as any).nameAndExposingInfo()[THEME_HOOK];
  await act(async () => {
    hook.methods.switchTo.func(...params);
  });
};

describe("theme hook: what it exposes", () => {
  test("exposes no theme and no theme list when none is configured", async () => {
    const { exposed, render } = await mountThemeApp();

    await render();

    expect(exposed()).toEqual(NO_THEME);
  });

  test("exposes the theme of the app and the list of all themes by id and name", async () => {
    const { exposed, render } = await mountThemeApp(DARK.id);
    await storeThemes([LIGHT, DARK]);

    await render();

    expect(exposed()).toEqual({ ...summary(DARK), allThemes: [summary(LIGHT), summary(DARK)] });
  });

  test("exposes the list but no current theme when the app's theme is not in it", async () => {
    const { exposed, render } = await mountThemeApp("t-unknown");
    await storeThemes([LIGHT, DARK]);

    await render();

    expect(exposed()).toEqual({ id: "", name: "", allThemes: [summary(LIGHT), summary(DARK)] });
  });

  test("the theme of the browser wins over the theme of the app", async () => {
    const { exposed, render } = await mountThemeApp(DARK.id);
    await storeThemes([LIGHT, DARK]);
    localStorage.setItem(LOCAL_THEME_KEY, LIGHT.id);

    await render();

    expect(exposed().id).toBe(LIGHT.id);
  });

  test("with the app on the default theme the default theme of the organisation applies", async () => {
    const { exposed, render } = await mountThemeApp();
    setGlobalSettings({ orgCommonSettings: { defaultTheme: BRAND.id } as any });
    await storeThemes([LIGHT, BRAND]);

    await render();

    expect(exposed().id).toBe(BRAND.id);
  });

  test("exposes a theme whose name is its id and keeps it stable", async () => {
    const SAME = { id: "plain", name: "plain", updateTime: 4, theme: {} };
    const { exposed, render } = await mountThemeApp(SAME.id);
    await storeThemes([SAME]);

    await render();

    expect(exposed()).toEqual({ id: "plain", name: "plain", allThemes: [{ id: "plain", name: "plain" }] });
  });

  test("falls back to the themes of the global settings while the store holds none", async () => {
    const { exposed, render } = await mountThemeApp(DARK.id);
    setGlobalSettings({ orgCommonSettings: { themeList: [LIGHT, DARK] } as any });

    await render();

    expect(exposed()).toEqual({ ...summary(DARK), allThemes: [summary(LIGHT), summary(DARK)] });
  });

  test("follows a change of the theme list in the store", async () => {
    const { exposed, render } = await mountThemeApp(DARK.id);
    await storeThemes([LIGHT]);
    await render();
    expect(exposed()).toEqual({ id: "", name: "", allThemes: [summary(LIGHT)] });

    await storeThemes([LIGHT, DARK]);

    expect(exposed()).toEqual({ ...summary(DARK), allThemes: [summary(LIGHT), summary(DARK)] });
  });
});

describe("theme hook: switchTo", () => {
  test("is the only method it exposes, with one string parameter", async () => {
    const { themeHook } = await mountThemeApp();

    expect(Object.keys(themeHook().methods)).toEqual(["switchTo"]);
    expect(themeHook().methods.switchTo.params).toEqual([{ name: "themeId", type: "string" }]);
  });

  test("stores the theme of the browser and exposes that theme from then on", async () => {
    const { app, exposed, render } = await mountThemeApp(DARK.id);
    await storeThemes([LIGHT, DARK]);
    await render();
    expect(exposed().id).toBe(DARK.id);

    await callSwitchTo(app, LIGHT.id);

    expect(localStorage.getItem(LOCAL_THEME_KEY)).toBe(LIGHT.id);
    expect(exposed()).toEqual({ ...summary(LIGHT), allThemes: [summary(LIGHT), summary(DARK)] });
  });

  test("an empty theme id drops the choice of the browser and returns to the theme of the app", async () => {
    const { app, exposed, render } = await mountThemeApp(DARK.id);
    await storeThemes([LIGHT, DARK]);
    await render();
    await callSwitchTo(app, LIGHT.id);
    expect(exposed().id).toBe(LIGHT.id);

    await callSwitchTo(app, "");

    expect(localStorage.getItem(LOCAL_THEME_KEY)).toBe("");
    expect(exposed().id).toBe(DARK.id);
  });

  test.each([
    ["an id that is not in the list", ["t-unknown"]],
    ["a number", [3]],
    ["no parameter", []],
    ["null", [null]],
  ])("ignores %s", async (_label, params) => {
    const { app, exposed, render } = await mountThemeApp(DARK.id);
    await storeThemes([LIGHT, DARK]);
    await render();

    await callSwitchTo(app, ...params);

    expect(localStorage.getItem(LOCAL_THEME_KEY)).toBeNull();
    expect(exposed().id).toBe(DARK.id);
  });

  test("the method of the comp itself stores the id when the list is known", async () => {
    const { app, exposed, render } = await mountThemeApp();
    await storeThemes([LIGHT]);
    await render();
    const hook = (app.root().children.hooks as any).children;
    const themeComp = (Object.values(hook).find((h: any) => h.children.name.getView() === THEME_HOOK) as any).children.comp;

    act(() => {
      runMethod(themeComp, "switchTo", LIGHT.id);
    });

    expect(localStorage.getItem(LOCAL_THEME_KEY)).toBe(LIGHT.id);
    expect(exposed().allThemes).toEqual([summary(LIGHT)]);
  });
});
