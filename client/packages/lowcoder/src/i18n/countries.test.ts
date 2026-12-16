import { countries } from "i18n/countries";

describe("countries table", () => {
  test("every entry has the codes, the phone code and the languages the country pickers read", () => {
    expect(countries.length).toBeGreaterThan(190);
    countries.forEach((country) => {
      expect(country["country-name"]).toBeTruthy();
      expect(country.iso2).toMatch(/^[A-Z]{2}$/);
      expect(country.iso3).toMatch(/^[A-Z]{3}$/);
      expect(country["phone-code"]).toMatch(/^\d+(-\d+)?(, \d+(-\d+)?)*$/);
      expect(Array.isArray(country["language-codes"])).toBe(true);
    });
  });

  test("the two and three letter codes are unique", () => {
    expect(new Set(countries.map((c) => c.iso2)).size).toBe(countries.length);
    expect(new Set(countries.map((c) => c.iso3)).size).toBe(countries.length);
  });

  test("a known country has its known data", () => {
    expect(countries.find((c) => c.iso2 === "DE")).toMatchObject({
      "country-name": "Germany",
      iso3: "DEU",
      "phone-code": "49",
      "top-level-domain": "de",
    });
  });
});
