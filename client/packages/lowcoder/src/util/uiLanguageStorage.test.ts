import log from "loglevel";
import { languagesMetadata } from "i18n/languagesMeta";
import { clearLocalStorageKeeping, PRESERVED_PREFERENCE_KEYS } from "./localStorageUtil";
import {
  getStoredUiLanguage,
  reloadPage,
  storeUiLanguage,
  SUPPORTED_UI_LANGUAGES,
  UI_LANGUAGE_KEY,
} from "./uiLanguageStorage";

/** The UI language the browser keeps, also through a sign-out (#887). */
const UNRELATED_KEY = "unrelated_session_key";

beforeEach(() => localStorage.clear());

describe("getStoredUiLanguage", () => {
  test("returns a stored language", () => {
    localStorage.setItem(UI_LANGUAGE_KEY, "zh");
    const stored = getStoredUiLanguage();
    console.log("[uiLanguageStorage] stored zh, read", stored);
    expect(stored).toBe("zh");
  });

  test("answers undefined for no value", () => {
    expect(getStoredUiLanguage()).toBeUndefined();
  });

  test.each(["abc", "xx", "<x>", ""])("answers undefined for the value %j", (value) => {
    localStorage.setItem(UI_LANGUAGE_KEY, value);
    const stored = getStoredUiLanguage();
    console.log("[uiLanguageStorage] stored", value, "read", stored);
    expect(stored).toBeUndefined();
  });

  test("answers undefined with a warning when the browser refuses the read", () => {
    const warn = jest.spyOn(log, "warn").mockImplementation(() => undefined);
    const refusing = jest.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new DOMException("blocked", "SecurityError");
    });

    expect(getStoredUiLanguage()).toBeUndefined();
    refusing.mockRestore();
    expect(warn).toHaveBeenCalledTimes(1);
  });
});

describe("storeUiLanguage", () => {
  test("stores the language and says that it did", () => {
    const stored = storeUiLanguage("de");
    console.log("[uiLanguageStorage] store de:", stored, localStorage.getItem(UI_LANGUAGE_KEY));
    expect(stored).toBe(true);
    expect(localStorage.getItem(UI_LANGUAGE_KEY)).toBe("de");
  });

  test("answers false with a warning when the browser refuses the write", () => {
    const warn = jest.spyOn(log, "warn").mockImplementation(() => undefined);
    const refusing = jest.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });

    const stored = storeUiLanguage("de");
    refusing.mockRestore();
    console.log("[uiLanguageStorage] refused write answers", stored);
    expect(stored).toBe(false);
    expect(warn).toHaveBeenCalledTimes(1);
  });
});

describe("reloadPage", () => {
  test("reloads the document", () => {
    const originalLocation = window.location;
    const reload = jest.fn();
    delete (window as any).location;
    (window as any).location = { reload };

    reloadPage();

    (window as any).location = originalLocation;
    expect(reload).toHaveBeenCalledTimes(1);
  });
});

test("the supported languages are those of the language metadata", () => {
  const supported = [...SUPPORTED_UI_LANGUAGES].sort();
  const described = Object.keys(languagesMetadata).sort();
  console.log("[uiLanguageStorage] supported", supported, "metadata", described);
  expect(supported).toEqual(described);
});

test("the clear of a sign-out keeps the language and removes the session keys", () => {
  localStorage.setItem(UI_LANGUAGE_KEY, "zh");
  localStorage.setItem(UNRELATED_KEY, "session");

  clearLocalStorageKeeping(PRESERVED_PREFERENCE_KEYS);

  console.log("[uiLanguageStorage] after the clear", Object.keys(localStorage));
  expect(getStoredUiLanguage()).toBe("zh");
  expect(localStorage.getItem(UNRELATED_KEY)).toBeNull();
});
