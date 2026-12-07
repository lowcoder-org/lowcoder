import log from "loglevel";

/**
 * The UI language the browser keeps, also through a sign-out (#887): an anonymous visitor uses it, a signed-in user
 * uses the account's language, which the browser then keeps.
 *
 * This module imports nothing from `i18n/` or `localStorageUtil`, which both import it: that keeps the imports free of
 * a cycle.
 */
export const UI_LANGUAGE_KEY = "lowcoder_uiLanguage";

/** The keys of `languagesMetadata`; a test fails when the two differ. */
export const SUPPORTED_UI_LANGUAGES = ["en", "zh", "de", "pt", "it", "es", "ru"] as const;

export function isSupportedUiLanguage(language: string): boolean {
  return (SUPPORTED_UI_LANGUAGES as readonly string[]).includes(language);
}

/** The stored language; `undefined` when none is stored, it is not supported, or the browser refuses the read. */
export function getStoredUiLanguage(): string | undefined {
  try {
    const stored = localStorage.getItem(UI_LANGUAGE_KEY);
    return stored !== null && isSupportedUiLanguage(stored) ? stored : undefined;
  } catch (error) {
    if (!(error instanceof DOMException)) {
      throw error;
    }
    log.warn(`reading ${UI_LANGUAGE_KEY} failed`, error);
    return undefined;
  }
}

/** Stores a language and answers whether it is now the stored one. */
export function storeUiLanguage(language: string): boolean {
  try {
    localStorage.setItem(UI_LANGUAGE_KEY, language);
  } catch (error) {
    if (!(error instanceof DOMException)) {
      throw error;
    }
    log.warn(`writing ${UI_LANGUAGE_KEY} failed`, error);
  }
  return getStoredUiLanguage() === language;
}

export function reloadPage(): void {
  window.location.reload();
}
