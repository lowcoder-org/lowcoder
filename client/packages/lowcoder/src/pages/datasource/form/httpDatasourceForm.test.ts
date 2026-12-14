import { initTranslator } from "i18n";
import { AUTH_TYPE_VALUES, authTypeOptions } from "./httpDatasourceForm";

const LABELS: Record<string, string[]> = {
  en: ["None", "Basic", "Digest", "OAuth 2.0 (Inherit from login)"],
  zh: ["无", "基本认证", "摘要认证", "OAuth 2.0（继承登录）"],
};

describe("authTypeOptions", () => {
  afterAll(() => initTranslator("en"));

  test.each(Object.keys(LABELS))("has the labels of the UI language %s", (language) => {
    initTranslator(language);
    const labels = authTypeOptions().map((option) => option.label);
    console.log(language, labels);
    expect(labels).toEqual(LABELS[language]);
  });

  test("keeps the stored values and their order in every language", () => {
    for (const language of Object.keys(LABELS)) {
      initTranslator(language);
      expect(authTypeOptions().map((option) => option.value)).toEqual([...AUTH_TYPE_VALUES]);
    }
    expect([...AUTH_TYPE_VALUES]).toEqual(["NO_AUTH", "BASIC_AUTH", "DIGEST_AUTH", "OAUTH2_INHERIT_FROM_LOGIN"]);
  });
});
