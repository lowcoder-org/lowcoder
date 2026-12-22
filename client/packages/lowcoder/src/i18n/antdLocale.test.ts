import { getAntdLocale } from "i18n/antdLocale";
import { withBrowserLanguages } from "test/appShell/appShell.test.helpers";

// antd's own locale objects carry the IETF tag of the language they translate; the expectations are those tags.
const EXPLICIT_LANGUAGE_CASES: Array<[string, string]> = [
  ["zh", "zh-cn"],
  ["es", "es"],
  ["pt", "pt"],
  ["fr", "fr"],
  ["it", "it"],
  ["de", "de"],
  ["ru", "ru"],
  ["pl", "pl"],
  ["cs", "cs"],
  ["uk", "uk"],
  ["bg", "bg"],
  ["sr", "sr"],
  ["hr", "hr"],
  ["sk", "sk"],
  ["sl", "sl"],
  ["mk", "mk"],
  ["ar", "ar"],
  ["th", "th"],
  ["vi", "vi"],
  ["ms", "ms-my"],
  ["id", "id"],
  ["hi", "hi"],
  ["ta", "ta"],
  ["kn", "kn"],
  ["ml", "ml"],
];
const ENGLISH = "en";
// the two French locales of antd share the tag "fr"; their tour button texts differ
const FRENCH_CANADA_TOUR_NEXT = "Suivant";
const FRENCH_FRANCE_TOUR_NEXT = "Étape suivante";

describe("getAntdLocale with an explicit language", () => {
  test.each(EXPLICIT_LANGUAGE_CASES)("%s selects the antd locale %s", (language, tag) => {
    const locale = getAntdLocale(language);
    console.log("[antdLocale]", language, "->", locale.locale);
    expect(locale.locale).toBe(tag);
  });

  test("an unknown language falls back to English", () => {
    expect(getAntdLocale("xx").locale).toBe(ENGLISH);
  });

  test("an explicit language wins over the region of the browser", () => {
    const explicit = (languages: string[], language: string) =>
      withBrowserLanguages(languages, () => {
        const { getAntdLocale: isolated } = require("i18n/antdLocale") as typeof import("i18n/antdLocale");
        return isolated(language);
      });

    expect(explicit(["zh-TW"], "zh").locale).toBe("zh-cn");
    expect(explicit(["zh-HK"], "zh").locale).toBe("zh-cn");
    expect(explicit(["fr-CA"], "fr").Tour?.Next).toBe(FRENCH_FRANCE_TOUR_NEXT);
  });
});

describe("getAntdLocale without a language follows the browser's preferred languages", () => {
  const BROWSER_CASES: Array<[string, string[], string]> = [
    ["Hong Kong Chinese", ["zh-HK"], "zh-hk"],
    ["Taiwan Chinese", ["zh-TW"], "zh-tw"],
    ["mainland Chinese", ["zh-CN"], "zh-cn"],
    ["Chinese without a region", ["zh"], "zh-cn"],
    ["Egyptian Arabic", ["ar-EG"], "ar"],
    ["Saudi Arabic", ["ar-SA"], "ar"],
    ["German of Austria", ["de-AT"], "de"],
    ["Brazilian Portuguese", ["pt-BR"], "pt"],
    ["Spanish of Mexico", ["es-MX"], "es"],
    ["a language antd does not list first, then German", ["xx", "de"], "en"],
  ];

  test.each(BROWSER_CASES)("%s", (_name, languages, tag) => {
    const locale = withBrowserLanguages(languages, () => {
      // the preferred languages are read when lowcoder-core loads, so both modules load in the same fresh registry
      const { getAntdLocale: isolated } = require("i18n/antdLocale") as typeof import("i18n/antdLocale");
      return isolated();
    });
    console.log("[antdLocale] browser", JSON.stringify(languages), "->", locale.locale);
    expect(locale.locale).toBe(tag);
  });
});

describe("French locales of the browser", () => {
  const tourNext = (languages: string[]) =>
    withBrowserLanguages(languages, () => {
      const { getAntdLocale: isolated } = require("i18n/antdLocale") as typeof import("i18n/antdLocale");
      return isolated().Tour?.Next;
    });

  test("Canadian French selects the Canadian locale", () => {
    expect(tourNext(["fr-CA"])).toBe(FRENCH_CANADA_TOUR_NEXT);
  });

  test("French of France and any other French region select the French locale", () => {
    expect(tourNext(["fr-FR"])).toBe(FRENCH_FRANCE_TOUR_NEXT);
    expect(tourNext(["fr-BE"])).toBe(FRENCH_FRANCE_TOUR_NEXT);
  });

  test("an explicit French language never selects the Canadian locale", () => {
    expect(getAntdLocale("fr").Tour?.Next).toBe(FRENCH_FRANCE_TOUR_NEXT);
  });
});
