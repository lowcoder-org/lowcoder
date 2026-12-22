import { Fragment, ReactElement, createElement } from "react";

type RealI18nModule = typeof import("./index");

// the real Translator types its keys from the message shape; the fixtures here are plain objects
type LooseTranslator = {
  readonly language: string;
  trans(key: string, variables?: Record<string, unknown>): string;
  transToNode(key: string, variables?: Record<string, unknown>): unknown;
};
type I18nModule = Omit<RealI18nModule, "Translator"> & {
  Translator: new (fileData: object, filterLocales?: string, locales?: string[]) => LooseTranslator;
};

const STORAGE_KEY = "lowcoder_uiLanguage";

type Env = {
  stored?: string;
  languages?: string[];
  language?: string;
  userLanguage?: string;
  noNavigator?: boolean;
  noIntlLocale?: boolean;
};

const EN_DE_MESSAGES = {
  en: { greeting: "Hello {name}", nested: { deep: "deep en" }, only_en: "only in en", count: "{n, plural, one {# item} other {# items}}" },
  enGB: { greeting: "Good day {name}" },
  de: { greeting: "Hallo {name}", nested: { deep: "tief de" } },
  deAT: { greeting: "Servus {name}" },
  pt: { greeting: "Olá {name}" },
  fr: { greeting: "Bonjour {name}" },
};

// the runner's navigator object, kept so that it can be restored while the global binding is hidden
const testNavigator = navigator;
const navigatorDescriptors: Record<string, PropertyDescriptor | undefined> = {};
let globalNavigatorDescriptor: PropertyDescriptor | undefined;
let intlLocaleDescriptor: PropertyDescriptor | undefined;
let intlLocaleOverridden = false;
// the stored language the runner had before the test, put back afterwards
let savedStoredLanguage: string | null = null;

function overrideNavigatorProperty(name: string, value: unknown) {
  if (!(name in navigatorDescriptors)) {
    navigatorDescriptors[name] = Object.getOwnPropertyDescriptor(testNavigator, name);
  }
  Object.defineProperty(testNavigator, name, { configurable: true, get: () => value });
}

function restoreEnvironment() {
  if (globalNavigatorDescriptor) {
    Object.defineProperty(globalThis, "navigator", globalNavigatorDescriptor);
    globalNavigatorDescriptor = undefined;
  }
  for (const [name, descriptor] of Object.entries(navigatorDescriptors)) {
    if (descriptor) {
      Object.defineProperty(testNavigator, name, descriptor);
    } else {
      delete (testNavigator as any)[name];
    }
    delete navigatorDescriptors[name];
  }
  if (intlLocaleOverridden) {
    if (intlLocaleDescriptor) {
      Object.defineProperty(Intl, "Locale", intlLocaleDescriptor);
    } else {
      delete (Intl as any).Locale;
    }
    intlLocaleDescriptor = undefined;
    intlLocaleOverridden = false;
  }
  if (savedStoredLanguage === null) {
    localStorage.removeItem(STORAGE_KEY);
  } else {
    localStorage.setItem(STORAGE_KEY, savedStoredLanguage);
  }
}

/** the module reads storage and navigator when it loads, so every call gets a fresh copy */
function loadI18n(env: Env = {}): I18nModule {
  if (env.stored !== undefined) {
    localStorage.setItem(STORAGE_KEY, env.stored);
  }
  if (env.languages !== undefined) {
    overrideNavigatorProperty("languages", env.languages);
  }
  if (env.language !== undefined) {
    overrideNavigatorProperty("language", env.language);
  }
  if (env.userLanguage !== undefined) {
    overrideNavigatorProperty("userLanguage", env.userLanguage);
  }
  if (env.noNavigator) {
    globalNavigatorDescriptor = Object.getOwnPropertyDescriptor(globalThis, "navigator");
    Object.defineProperty(globalThis, "navigator", { configurable: true, value: undefined });
  }
  if (env.noIntlLocale) {
    intlLocaleDescriptor = Object.getOwnPropertyDescriptor(Intl, "Locale");
    intlLocaleOverridden = true;
    Object.defineProperty(Intl, "Locale", { configurable: true, value: undefined });
  }
  let mod!: RealI18nModule;
  jest.isolateModules(() => {
    mod = require("./index");
  });
  return mod as unknown as I18nModule;
}

let errorSpy: jest.SpyInstance;
let warnSpy: jest.SpyInstance;
beforeEach(() => {
  // start every test with empty storage, whatever the runner had stored
  savedStoredLanguage = localStorage.getItem(STORAGE_KEY);
  localStorage.removeItem(STORAGE_KEY);
  errorSpy = jest.spyOn(console, "error").mockImplementation(() => {});
  warnSpy = jest.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  restoreEnvironment();
  jest.restoreAllMocks();
});

describe("restoring the environment", () => {
  it("leaves navigator, the global navigator binding and storage as the test runner provides them", () => {
    const keysBefore = Object.keys(Object.getOwnPropertyDescriptors(testNavigator)).sort();
    const languageBefore = testNavigator.language;
    const globalBefore = globalThis.navigator;
    loadI18n({ stored: "de", languages: ["fr"], language: "fr", userLanguage: "fr", noNavigator: true, noIntlLocale: true });
    expect(globalThis.navigator).toBeUndefined();
    expect(Intl.Locale).toBeUndefined();
    restoreEnvironment();
    expect(globalThis.navigator).toBe(globalBefore);
    expect(globalThis.navigator).toBe(testNavigator);
    expect(Object.keys(Object.getOwnPropertyDescriptors(testNavigator)).sort()).toEqual(keysBefore);
    expect(testNavigator.language).toBe(languageBefore);
    expect(typeof Intl.Locale).toBe("function");
    expect(localStorage.getItem(STORAGE_KEY)).toBe(savedStoredLanguage);
  });

  it("puts back a language that was stored before the test", () => {
    const runnerSnapshot = savedStoredLanguage;
    try {
      // a fixture value that stands in for what the runner had stored
      localStorage.setItem(STORAGE_KEY, "previously-stored");
      savedStoredLanguage = "previously-stored";
      loadI18n({ stored: "de" });
      expect(localStorage.getItem(STORAGE_KEY)).toBe("de");
      restoreEnvironment();
      expect(localStorage.getItem(STORAGE_KEY)).toBe("previously-stored");
    } finally {
      // hand the runner's own snapshot back to the shared teardown
      savedStoredLanguage = runnerSnapshot;
    }
  });

  it("removes an Intl.Locale override instead of leaving an own undefined property when there was none", () => {
    const runtimeDescriptor = Object.getOwnPropertyDescriptor(Intl, "Locale");
    try {
      // make the runtime look like one without an own Locale property
      delete (Intl as any).Locale;
      expect(Object.getOwnPropertyDescriptor(Intl, "Locale")).toBeUndefined();
      loadI18n({ noIntlLocale: true });
      expect(Object.getOwnPropertyDescriptor(Intl, "Locale")).toBeDefined();
      restoreEnvironment();
      // the cleanup removed the override: no own property is left behind
      expect(Object.getOwnPropertyDescriptor(Intl, "Locale")).toBeUndefined();
    } finally {
      if (runtimeDescriptor) {
        Object.defineProperty(Intl, "Locale", runtimeDescriptor);
      }
    }
  });

  it("puts back an Intl.Locale that existed", () => {
    const original = Object.getOwnPropertyDescriptor(Intl, "Locale");
    loadI18n({ noIntlLocale: true });
    restoreEnvironment();
    expect(Object.getOwnPropertyDescriptor(Intl, "Locale")).toEqual(original);
  });
});

describe("language selection when the module loads", () => {
  it("uses the language stored by the user over the browser languages", () => {
    const { i18n } = loadI18n({ stored: "de", languages: ["fr-FR", "en-US"] });
    expect(i18n.locales).toEqual(["de"]);
    expect(i18n.locale).toBe("de");
    expect(i18n.language).toBe("de");
    expect(i18n.region).toBeUndefined();
  });

  it("a stored language with a region is split into language and region", () => {
    const { i18n } = loadI18n({ stored: "pt-BR" });
    expect(i18n.locale).toBe("pt-BR");
    expect(i18n.language).toBe("pt");
    expect(i18n.region).toBe("BR");
  });

  it("uses the browser languages in order when nothing is stored", () => {
    const { i18n } = loadI18n({ languages: ["fr-CA", "en-GB"] });
    expect(i18n.locales).toEqual(["fr-CA", "en-GB"]);
    expect(i18n.locale).toBe("fr-CA");
    expect(i18n.language).toBe("fr");
    expect(i18n.region).toBe("CA");
  });

  it("an empty stored value counts as nothing stored", () => {
    const { i18n } = loadI18n({ stored: "", languages: ["de-DE"] });
    expect(i18n.locales).toEqual(["de-DE"]);
  });

  it("without browser languages takes the single browser language", () => {
    const { i18n } = loadI18n({ languages: [], language: "es-MX" });
    expect(i18n.locales).toEqual(["es-MX"]);
    expect(i18n.language).toBe("es");
    expect(i18n.region).toBe("MX");
  });

  it("falls back to the legacy userLanguage when the browser reports no language", () => {
    const { i18n } = loadI18n({ languages: [], language: "", userLanguage: "it-IT" });
    expect(i18n.locales).toEqual(["it-IT"]);
  });

  it("falls back to English when the browser reports nothing at all", () => {
    const { i18n } = loadI18n({ languages: [], language: "" });
    expect(i18n.locales).toEqual(["en"]);
    expect(i18n.locale).toBe("en");
    expect(i18n.language).toBe("en");
  });

  it("keeps the default English locale when there is no navigator", () => {
    const { i18n } = loadI18n({ noNavigator: true, stored: "de" });
    // the stored language is only honored where a navigator exists
    expect(i18n.locales).toEqual(["en"]);
    expect(i18n.language).toBe("en");
  });

  it("parses locales without Intl.Locale from the tag parts", () => {
    const { i18n } = loadI18n({ stored: "zh-Hans-CN", noIntlLocale: true });
    expect(i18n.locale).toBe("zh-Hans-CN");
    expect(i18n.language).toBe("zh");
    expect(i18n.region).toBe("CN");
  });

  it("without Intl.Locale a tag without a two letter region has no region", () => {
    const { i18n } = loadI18n({ stored: "DE", noIntlLocale: true });
    expect(i18n.language).toBe("de");
    expect(i18n.region).toBeUndefined();
  });

  it("skips an invalid locale tag, logging it, and uses the next one", () => {
    const { i18n } = loadI18n({ languages: ["not a valid tag!", "de-DE"] });
    expect(i18n.locale).toBe("de-DE");
    expect(errorSpy).toHaveBeenCalledTimes(1);
    expect(String(errorSpy.mock.calls[0][0])).toContain("Parse locale:not a valid tag! failed.");
  });

  it("skips blank locale tags without logging", () => {
    const { i18n } = loadI18n({ languages: ["  ", "de-DE"] });
    expect(i18n.locale).toBe("de-DE");
    expect(errorSpy).not.toHaveBeenCalled();
  });
});

describe("getValueByLocale", () => {
  it("returns the first defined value in the order of the preferred locales, English appended", () => {
    const { getValueByLocale } = loadI18n({ languages: ["fr-CA", "de-DE"] });
    const seen: string[] = [];
    const value = getValueByLocale("fallback", (info) => {
      seen.push(info.locale);
      return info.language === "de" ? "german" : undefined;
    });
    expect(value).toBe("german");
    expect(seen).toEqual(["fr-CA", "de-DE"]);
  });

  it("hands the language and region of each locale to the callback", () => {
    const { getValueByLocale } = loadI18n({ languages: ["pt-BR"] });
    const infos: unknown[] = [];
    getValueByLocale(0, (info) => {
      infos.push(info);
      return undefined;
    });
    expect(infos).toEqual([
      { locale: "pt-BR", language: "pt", region: "BR" },
      { locale: "en", language: "en", region: undefined },
    ]);
  });

  it("does not append English when the user's locales already list it", () => {
    const { getValueByLocale } = loadI18n({ languages: ["en", "de"] });
    const seen: string[] = [];
    getValueByLocale(0, (info) => {
      seen.push(info.locale);
      return undefined;
    });
    expect(seen).toEqual(["en", "de"]);
  });

  it("returns the default when no locale yields a value", () => {
    const { getValueByLocale } = loadI18n({ languages: ["de"] });
    expect(getValueByLocale("fallback", () => undefined)).toBe("fallback");
  });

  it("a falsy but defined value counts as found", () => {
    const { getValueByLocale } = loadI18n({ languages: ["de"] });
    expect(getValueByLocale<number>(5, () => 0)).toBe(0);
    expect(getValueByLocale<string>("x", () => "")).toBe("");
  });
});

describe("Translator", () => {
  describe("choosing the messages", () => {
    it("takes the messages of the first preferred language that exists, and reports it", () => {
      const { Translator } = loadI18n({ languages: ["fr-FR", "de"] });
      const t = new Translator(EN_DE_MESSAGES);
      expect(t.language).toBe("fr");
      expect(t.trans("greeting", { name: "Ann" })).toBe("Bonjour Ann");
    });

    it("prefers a region specific dictionary over the plain language one", () => {
      const { Translator } = loadI18n({ languages: ["de-AT"] });
      expect(new Translator(EN_DE_MESSAGES).trans("greeting", { name: "Ann" })).toBe("Servus Ann");
      const { Translator: Other } = loadI18n({ languages: ["en-GB"] });
      expect(new Other(EN_DE_MESSAGES).trans("greeting", { name: "Ann" })).toBe("Good day Ann");
    });

    it("uses the plain language dictionary when the region has none", () => {
      const { Translator } = loadI18n({ languages: ["de-CH"] });
      const t = new Translator(EN_DE_MESSAGES);
      expect(t.language).toBe("de");
      expect(t.trans("greeting", { name: "Ann" })).toBe("Hallo Ann");
    });

    it("falls back to English when no preferred language has a dictionary", () => {
      const { Translator } = loadI18n({ languages: ["ja-JP"] });
      const t = new Translator(EN_DE_MESSAGES);
      expect(t.language).toBe("en");
      expect(t.trans("greeting", { name: "Ann" })).toBe("Hello Ann");
    });

    it("uses the stored language", () => {
      const { Translator } = loadI18n({ stored: "pt", languages: ["de"] });
      expect(new Translator(EN_DE_MESSAGES).trans("greeting", { name: "Ann" })).toBe("Olá Ann");
    });

    it("prefers the explicit target locales over the browser languages", () => {
      const { Translator } = loadI18n({ languages: ["de"] });
      const t = new Translator(EN_DE_MESSAGES, undefined, ["pt"]);
      expect(t.language).toBe("pt");
      expect(t.trans("greeting", { name: "Ann" })).toBe("Olá Ann");
    });

    it("an empty target list changes nothing", () => {
      const { Translator } = loadI18n({ languages: ["de"] });
      expect(new Translator(EN_DE_MESSAGES, undefined, []).language).toBe("de");
    });

    it("restricts the choice to the filter list when one is given", () => {
      const { Translator } = loadI18n({ languages: ["fr", "de"] });
      const t = new Translator(EN_DE_MESSAGES, "de,en");
      expect(t.language).toBe("de");
      expect(t.trans("greeting", { name: "Ann" })).toBe("Hallo Ann");
    });

    it("falls to a language of the filter list when no preferred language is in it", () => {
      const { Translator } = loadI18n({ languages: ["fr"] });
      const t = new Translator(EN_DE_MESSAGES, "en");
      expect(t.language).toBe("en");
      expect(t.trans("greeting", { name: "Ann" })).toBe("Hello Ann");
    });

    it("ignores filter entries that the dictionaries do not contain", () => {
      const { Translator } = loadI18n({ languages: ["ja"] });
      const t = new Translator(EN_DE_MESSAGES, "ja,zh,de");
      expect(t.language).toBe("de");
    });

    it("logs and serves English when the filter list leaves nothing to choose from", () => {
      const { Translator } = loadI18n({ languages: ["ja"] });
      const t = new Translator({ en: { greeting: "Hello" } }, "xx");
      expect(t.language).toBe("en");
      expect(t.trans("greeting")).toBe("Hello");
      expect(errorSpy).toHaveBeenCalledTimes(1);
      expect(String(errorSpy.mock.calls[0][0])).toContain("Not found");
    });
  });

  describe("translating", () => {
    const load = (languages: string[]) => {
      const { Translator } = loadI18n({ languages });
      return new Translator(EN_DE_MESSAGES);
    };

    it("substitutes variables in the message", () => {
      expect(load(["en"]).trans("greeting", { name: "Zoë" })).toBe("Hello Zoë");
    });

    it("resolves dotted keys into nested messages", () => {
      expect(load(["de"]).trans("nested.deep")).toBe("tief de");
      expect(load(["en"]).trans("nested.deep")).toBe("deep en");
    });

    it("formats plurals with the plural rules of the active locale (English)", () => {
      const t = load(["en"]);
      expect(t.trans("count", { n: 1 })).toBe("1 item");
      expect(t.trans("count", { n: 3 })).toBe("3 items");
    });

    it("formats plurals and numbers with the rules of a non-English locale", () => {
      const RU = {
        en: { files: "{n, plural, one {# file} other {# files}}" },
        ru: { files: "{n, plural, one {# файл} few {# файла} many {# файлов} other {# файла}}", size: "{n, number}" },
      };
      const { Translator } = loadI18n({ languages: ["ru"] });
      const t = new Translator(RU);
      expect(t.language).toBe("ru");
      // English rules would put all of 3 and 5 into "other"
      expect(t.trans("files", { n: 1 })).toBe("1 файл");
      expect(t.trans("files", { n: 3 })).toBe("3 файла");
      expect(t.trans("files", { n: 5 })).toBe("5 файлов");
      // grouping and decimal separators follow the locale, not English
      expect(t.trans("size", { n: 1234.5 }).replace(/\s/g, " ")).toBe("1 234,5");
    });

    it("shows a marker, warns, and does not throw for a missing key", () => {
      const t = load(["de"]);
      expect(t.trans("only_en" as any)).toBe("oups! only_en");
      expect(warnSpy).toHaveBeenCalledWith("Translation missing for key: only_en");
      expect(t.trans("no.such.key" as any)).toBe("oups! no.such.key");
    });

    it("trans and transToNode keep working when detached from the instance", () => {
      const { trans, transToNode } = load(["en"]);
      expect(trans("greeting", { name: "A" })).toBe("Hello A");
      expect(transToNode("greeting", { name: "B" })).toBe("Hello B");
    });

    it("transToNode returns plain text for plain variables", () => {
      expect(load(["en"]).transToNode("greeting", { name: "A" })).toBe("Hello A");
    });

    it("transToNode returns keyed fragments around a React element variable", () => {
      const bold = createElement("b", null, "Ann");
      const node = load(["en"]).transToNode("greeting", { name: bold }) as ReactElement[];
      expect(Array.isArray(node)).toBe(true);
      expect(node).toHaveLength(2);
      expect(node.every((n) => n.type === Fragment)).toBe(true);
      expect(node.map((n) => n.key)).toEqual(["0", "1"]);
      expect(node[0].props.children).toBe("Hello ");
      expect(node[1].props.children).toBe(bold);
    });
  });
});

describe("getI18nObjects", () => {
  const OBJECTS = {
    enObj: { label: "English object" },
    deObj: { label: "Deutsches Objekt" },
    en: { greeting: "unused" },
  };

  it("returns the object dictionary of the preferred language", () => {
    const { getI18nObjects } = loadI18n({ languages: ["de"] });
    expect(getI18nObjects<{ label: string }>(OBJECTS)).toEqual({ label: "Deutsches Objekt" });
  });

  it("falls back to the English object dictionary", () => {
    const { getI18nObjects } = loadI18n({ languages: ["ja"] });
    expect(getI18nObjects<{ label: string }>(OBJECTS)).toEqual({ label: "English object" });
  });

  it("honors the filter list", () => {
    const { getI18nObjects } = loadI18n({ languages: ["de"] });
    expect(getI18nObjects<{ label: string }>(OBJECTS, "en")).toEqual({ label: "English object" });
  });

  it("returns the plain English dictionary and logs when no object dictionary matches", () => {
    const { getI18nObjects } = loadI18n({ languages: ["de"] });
    expect(getI18nObjects<any>({ en: { plain: true } })).toEqual({ plain: true });
    expect(errorSpy).toHaveBeenCalledTimes(1);
  });
});
