import { getI18nObjects, Translator } from "lowcoder-core";
import * as localeData from "./locales";
import { I18nObjects } from "./locales/types";
import { languagesMetadata } from "./languagesMeta";
import { ReactNode } from "react";
import { getStoredUiLanguage } from "../util/uiLanguageStorage";

type transType = (key: any, variables?: any) => string;
type transToNodeType = (key: any, variables?: any) => ReactNode;

let trans: transType;
let transToNode: transToNodeType;
let language = 'en';

export const initTranslator = (lang?: string) => {
  const translator =  new Translator<typeof localeData.en>(
      localeData,
      REACT_APP_LANGUAGES,
      [lang || 'en']
  );

  language = translator.language;
  transToNode = translator.transToNode;
  trans = translator.trans;
}

export const i18nObjs = getI18nObjects<I18nObjects>(localeData, REACT_APP_LANGUAGES);

export const languageList = Object.keys(languagesMetadata).map(code => ({
  languageCode: code,
  languageName: languagesMetadata[code].languageName,
  flag: languagesMetadata[code].flag
}));

/**
 * The language the page started with, from the browser's storage, so that the first paint already uses it. Texts that
 * are computed when a module loads keep it until the page is loaded again.
 */
export const startUiLanguage = getStoredUiLanguage();
initTranslator(startUiLanguage);

export { language, trans, transToNode };
