import { defaultTheme } from "constants/themeConstants";
import { initTranslator, startUiLanguage } from "i18n";
import { registerRestorer } from "test/teardown.test.helpers";
import CommonSettingApi, { getThemeDetailName, isThemeColorKey, ThemeDetail } from "api/commonSettingApi";
import { stubApi } from "test/httpBoundary.test.helpers";
import { CONTRACT_ANSWER, expectContract } from "api/apiContract.test.helpers";

const ORG_ID = "org-1";

describe("CommonSettingApi", () => {
  it("fetchCommonSetting reads the common settings of the organization, without query or body", async () => {
    await expectContract({
      name: "fetchCommonSetting",
      call: () => CommonSettingApi.fetchCommonSetting({ orgId: ORG_ID, onSuccess: jest.fn() }),
      method: "get",
      url: `/organizations/${ORG_ID}/common-settings`,
    });
  });

  it("setCommonSetting puts only the key and value, not the organization, the public-app flag or the callback", async () => {
    await expectContract({
      name: "setCommonSetting",
      call: () =>
        CommonSettingApi.setCommonSetting({
          orgId: ORG_ID,
          isPublicApp: true,
          data: { key: "defaultTheme", value: "theme-1" },
          onSuccess: jest.fn(),
        }),
      method: "put",
      url: `/organizations/${ORG_ID}/common-settings`,
      body: { key: "defaultTheme", value: "theme-1" },
    });
  });

  it("setCommonSetting returns the server's answer and does not call the success callback itself", async () => {
    const onSuccess = jest.fn();
    stubApi({ put: { [`/organizations/${ORG_ID}/common-settings`]: CONTRACT_ANSWER } });
    const response = await CommonSettingApi.setCommonSetting({ orgId: ORG_ID, data: { key: "k", value: 1 }, onSuccess });
    expect(response.data).toBe(CONTRACT_ANSWER);
    expect(onSuccess).not.toHaveBeenCalled();
  });
});

/** key of the theme detail -> its English label (written down from the theme editor, not read back from the translator). */
const LABELS: Array<[keyof ThemeDetail, string]> = [
  ["primary", "Brand Color"],
  ["textDark", "Dark Text Color"],
  ["textLight", "Light Text Color"],
  ["canvas", "Canvas Color"],
  ["primarySurface", "Container Color"],
  ["radius", "Border Radius"],
  ["border", "Border Color"],
  ["borderWidth", "Border Width"],
  ["borderStyle", "Border Style"],
  ["fontFamily", "Font Family"],
  ["margin", "Margin"],
  ["direction", "Direction"],
  ["padding", "Padding"],
  ["gridColumns", "Grid Columns"],
  ["textSize", "Text Size"],
];
/** keys that are not shown with a label of their own. */
const UNLABELLED: Array<keyof ThemeDetail> = ["borderRadius", "borderColor", "chart", "opacity", "boxShadow", "components", "gridRowHeight"];

/**
 * What the editor contract says. The style controls take a theme key as a style value and resolve it from the theme
 * (comps/controls/styleControl.tsx:734 `themeWithDefault[props[name]]`, codeControl.tsx:456). The keys the controls name as the
 * theme source (`depTheme` in comps/controls/styleControlConstants.tsx) are exactly these three; the other tokens come from the
 * default theme of the editor (constants/themeConstants.ts `defaultTheme`), each token being either a style token or not.
 */
const DEP_THEME_KEYS_OF_THE_EDITOR = ["canvas", "primary", "primarySurface"];
const DEFAULT_THEME_STYLE_TOKENS = [
  "primary", "textDark", "textLight", "canvas", "primarySurface", "border", "radius", "borderWidth", "borderStyle",
  "margin", "padding", "lineHeight", "gridColumns", "textSize",
];
const DEFAULT_THEME_OTHER_TOKENS = [
  "gridRowHeight", "gridRowCount", "animation", "animationDelay", "animationDuration", "opacity", "boxShadow", "boxShadowColor",
  "animationIterationCount", "showComponentLoadingIndicators", "showDataLoadingIndicators", "dataLoadingIndicatpr",
  "gridBgImageSize", "gridBgImagePosition", "gridBgImageRepeat", "gridBgImageOrigin",
];
/** ThemeDetail fields that are style tokens but are not in the default theme: the deprecated pair (see the type's comments) and two the theme editor offers. */
const OTHER_STYLE_TOKENS = ["borderRadius", "borderColor", "fontFamily", "direction"];
const NOT_THEME_KEYS = ["chart", "components", "unknownKey", ""];

describe("getThemeDetailName", () => {
  // the labels are English: pin the app's own translator to English for this suite and put the page's language back after
  beforeEach(() => {
    initTranslator("en");
    registerRestorer(() => initTranslator(startUiLanguage));
  });

  it.each(LABELS)("%s is labelled %p", (key, label) => {
    console.log("[commonSettingApi] label", key, "->", JSON.stringify(getThemeDetailName(key)));
    expect(getThemeDetailName(key)).toBe(label);
  });

  // COV-DEF-426: the label of `lineHeight` is an untranslated placeholder (plans/coverage-defects.md)
  // getThemeDetailName reads "themeDetail.lineHeight" (api/commonSettingApi.ts:110), which no locale defines: the English
  // locale only has "style.lineHeight" ("Line Height", i18n/locales/en.ts:966), and the other 15 labels resolve.
  it.failing("COV-DEF-426 lineHeight is labelled with a real translation, not the missing-key placeholder", () => {
    const label = getThemeDetailName("lineHeight");
    console.log("[commonSettingApi] label lineHeight ->", JSON.stringify(label));
    expect(label).toBe("Line Height");
  });

  it("gives every labelled key its own label", () => {
    const labels = LABELS.map(([key]) => getThemeDetailName(key));
    expect(new Set(labels).size).toBe(labels.length);
  });

  it.each(UNLABELLED)("%s has no label of its own and gives an empty text", (key) => {
    expect(getThemeDetailName(key)).toBe("");
  });
});

describe("isThemeColorKey", () => {
  it("recognizes every key the editor's style controls name as theme source", () => {
    expect(DEP_THEME_KEYS_OF_THE_EDITOR.map(isThemeColorKey)).toEqual([true, true, true]);
  });

  it("classifies every token of the editor's default theme, so that a new token forces a decision here", () => {
    const tokens = Object.keys(defaultTheme).filter((key) => key !== "components").sort();
    expect(tokens).toEqual([...DEFAULT_THEME_STYLE_TOKENS, ...DEFAULT_THEME_OTHER_TOKENS].sort());
  });

  it.each(DEFAULT_THEME_STYLE_TOKENS)("%s, a style token of the default theme, is a theme key", (key) => {
    expect(isThemeColorKey(key)).toBe(true);
  });

  it.each(DEFAULT_THEME_OTHER_TOKENS)("%s, a default-theme token that is not a style value, is not a theme key", (key) => {
    expect(isThemeColorKey(key)).toBe(false);
  });

  it.each(OTHER_STYLE_TOKENS)("%s, a style token outside the default theme, is a theme key", (key) => {
    expect(isThemeColorKey(key)).toBe(true);
  });

  it.each(NOT_THEME_KEYS)("%p is not a theme key", (key) => {
    expect(isThemeColorKey(key)).toBe(false);
  });
});
