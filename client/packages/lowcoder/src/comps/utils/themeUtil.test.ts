import { changeValueAction, deferAction, multiChangeAction } from "lowcoder-core";
import { restoreLocalStorageItem } from "test/teardown.test.helpers";
import { clearGlobalSettings, setGlobalSettings } from "./globalSettings";
import { DEFAULT_THEMEID, getCurrentTheme, setInitialCompStyles } from "./themeUtil";

const THEME_STORAGE_KEY = "theme_id";
const themes = [
  { id: "light", name: "Light" },
  { id: "dark", name: "Dark" },
  { id: "org-default", name: "Org default" },
] as any[];

describe("getCurrentTheme", () => {
  beforeEach(() => {
    restoreLocalStorageItem(THEME_STORAGE_KEY);
    localStorage.removeItem(THEME_STORAGE_KEY);
    clearGlobalSettings();
  });

  afterAll(() => {
    clearGlobalSettings();
  });

  it("prefers the theme the user chose on this device", () => {
    localStorage.setItem(THEME_STORAGE_KEY, "dark");
    expect(getCurrentTheme(themes, "light")?.id).toBe("dark");
  });

  it("falls back to the theme of the app when the local choice is not in the list", () => {
    localStorage.setItem(THEME_STORAGE_KEY, "deleted-theme");
    expect(getCurrentTheme(themes, "light")?.id).toBe("light");
  });

  it("uses the theme of the app when the user chose none", () => {
    expect(getCurrentTheme(themes, "dark")?.id).toBe("dark");
  });

  it("an app on the default theme gets the default theme of the organization", () => {
    setGlobalSettings({ orgCommonSettings: { defaultTheme: "org-default" } as any });
    expect(getCurrentTheme(themes, DEFAULT_THEMEID)?.id).toBe("org-default");
  });

  it("is undefined when the app is on the default theme and the organization has none", () => {
    expect(getCurrentTheme(themes, DEFAULT_THEMEID)).toBeUndefined();
  });

  it("is undefined for a theme that is not in the list", () => {
    expect(getCurrentTheme(themes, "unknown")).toBeUndefined();
    expect(getCurrentTheme([], "light")).toBeUndefined();
  });
});

describe("setInitialCompStyles", () => {
  const SETTLE_DELAY_MS = 1000;

  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it("dispatches the merged styles in one deferred multi change after a second", () => {
    const dispatch = jest.fn();

    setInitialCompStyles({
      dispatch,
      compTheme: { style: { color: "red", margin: "1px" } },
      styleProps: { style: { color: "blue" }, labelStyle: { size: "2px" } },
      themeId: "dark",
    });

    jest.advanceTimersByTime(SETTLE_DELAY_MS - 1);
    expect(dispatch).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1);

    expect(dispatch).toHaveBeenCalledTimes(1);
    expect(dispatch).toHaveBeenCalledWith(
      deferAction(
        multiChangeAction({
          appliedThemeId: changeValueAction("dark", true),
          // the style of the comp wins over the style of the theme, key by key
          style: changeValueAction({ color: "blue", margin: "1px" }, true),
          labelStyle: changeValueAction({ size: "2px" }, true),
        })
      )
    );
  });

  it("applies an empty theme id and no theme when there are none", () => {
    const dispatch = jest.fn();

    setInitialCompStyles({ dispatch, styleProps: { style: { color: "blue" } } });
    jest.advanceTimersByTime(SETTLE_DELAY_MS);

    expect(dispatch).toHaveBeenCalledWith(
      deferAction(
        multiChangeAction({
          appliedThemeId: changeValueAction("", true),
          style: changeValueAction({ color: "blue" }, true),
        })
      )
    );
  });
});
