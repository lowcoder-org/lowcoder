import { i18nObjs, initTranslator, language, languageList, startUiLanguage, trans, transToNode } from "i18n";
import { getDayJSLocale } from "i18n/dayjsLocale";
import { languagesMetadata } from "i18n/languagesMeta";
import { getStoredUiLanguage, SUPPORTED_UI_LANGUAGES } from "util/uiLanguageStorage";
import { registerRestorer } from "test/teardown.test.helpers";

const GERMAN = "de";
const CHINESE = "zh";
const ENGLISH = "en";
const UNKNOWN_LANGUAGE = "xx";
const KEY_WITH_VARIABLE = "orgSettings.newOrg";
const MISSING_KEY = "no.such.key";

/** Every test that changes the process-wide translator puts the one of the page start back afterwards. */
function switchLanguage(lang?: string) {
  registerRestorer(() => initTranslator(startUiLanguage));
  initTranslator(lang);
}

describe("initTranslator", () => {
  test("the page starts with the stored language, English when none is stored", () => {
    console.log("[i18n] start language", startUiLanguage, "active", language);
    expect(startUiLanguage).toBe(getStoredUiLanguage());
    expect(language).toBe(startUiLanguage ?? ENGLISH);
  });

  test("selects the language it is given and translates with it", () => {
    switchLanguage(GERMAN);
    expect(language).toBe(GERMAN);
    const german = trans("productName");
    switchLanguage(ENGLISH);
    expect(language).toBe(ENGLISH);
    expect(trans("productName")).not.toBe("");
    console.log("[i18n] productName de/en", german, trans("productName"));
    expect(trans(KEY_WITH_VARIABLE)).not.toBe(KEY_WITH_VARIABLE);
  });

  test("two languages give two different texts for a translated key", () => {
    switchLanguage(GERMAN);
    const german = trans("orgSettings.newOrg");
    switchLanguage(ENGLISH);
    const english = trans("orgSettings.newOrg");
    console.log("[i18n] orgSettings.newOrg de/en", german, english);
    expect(german).not.toBe(english);
  });

  test("an unknown language falls back to English", () => {
    switchLanguage(ENGLISH);
    const english = trans("orgSettings.newOrg");
    switchLanguage(UNKNOWN_LANGUAGE);
    expect(language).toBe(ENGLISH);
    expect(trans("orgSettings.newOrg")).toBe(english);
  });

  test("no language selects English", () => {
    switchLanguage(undefined);
    expect(language).toBe(ENGLISH);
  });

  test("a key that exists nowhere is shown as a marked key instead of throwing", () => {
    switchLanguage(ENGLISH);
    expect(trans(MISSING_KEY)).toBe(`oups! ${MISSING_KEY}`);
  });

  test("transToNode returns the message as a node", () => {
    switchLanguage(ENGLISH);
    expect(transToNode("orgSettings.newOrg")).toBe(trans("orgSettings.newOrg"));
  });
});

describe("language lists", () => {
  test("languageList has one entry per language of languagesMetadata, with its name and flag", () => {
    expect(languageList.map((l) => l.languageCode)).toEqual(Object.keys(languagesMetadata));
    languageList.forEach((entry) => {
      expect(entry.languageName).toBe(languagesMetadata[entry.languageCode].languageName);
      expect(entry.flag).toBe(languagesMetadata[entry.languageCode].flag);
    });
  });

  test("the languages the UI offers are exactly the ones the storage accepts", () => {
    expect([...SUPPORTED_UI_LANGUAGES].sort()).toEqual(Object.keys(languagesMetadata).sort());
  });

  test("the sample objects of the page language are loaded (English without an object file of its own)", () => {
    expect(language).toBe(startUiLanguage ?? ENGLISH);
    expect((i18nObjs.jsonForm.defaultSchema as { title: string }).title).toBe("User Information");
  });
});

describe("getDayJSLocale", () => {
  test("Chinese uses the simplified Chinese dayjs locale", () => {
    switchLanguage(CHINESE);
    expect(getDayJSLocale()).toBe("zh-cn");
  });

  test.each([ENGLISH, GERMAN])("%s uses the British English dayjs locale", (lang) => {
    switchLanguage(lang);
    expect(getDayJSLocale()).toBe("en-gb");
  });
});
