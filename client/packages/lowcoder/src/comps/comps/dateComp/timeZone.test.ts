import { timeZoneOptions } from "./timeZone";

const USER_CHOICE = "UserChoice";
const UTC_MINUS_12_ZONE = "Pacific/Baker";
const zoneOptions = timeZoneOptions.filter((option) => option.value !== USER_CHOICE);
const isKnownZone = (timeZone: string) => {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone });
    return true;
  } catch {
    return false;
  }
};

describe("timeZoneOptions", () => {
  it("starts with the UserChoice entry, which is the only one that is not a zone", () => {
    expect(timeZoneOptions[0].value).toBe(USER_CHOICE);
    expect(isKnownZone(USER_CHOICE)).toBe(false);
    expect(zoneOptions).toHaveLength(timeZoneOptions.length - 1);
  });

  it("has a unique value and a translated label for every option", () => {
    const values = timeZoneOptions.map((option) => option.value);
    expect(new Set(values).size).toBe(values.length);
    timeZoneOptions.forEach((option) => {
      expect(option.label).toBeTruthy();
      expect(String(option.label)).not.toContain("oups!");
    });
  });

  it.each(zoneOptions.filter((option) => option.value !== UTC_MINUS_12_ZONE).map((option) => [option.value]))(
    "%s is a zone Intl accepts",
    (value) => {
      expect(isKnownZone(value)).toBe(true);
    }
  );

  describe("the UTC-12:00 option", () => {
    // setup of COV-DEF-028: find the option by its label
    const option = timeZoneOptions.find((entry) => String(entry.label).includes("UTC-12:00"));
    const zoneValue = option?.value;

    it("exists, as the first zone entry", () => {
      expect(option).toBeDefined();
      expect(option).toBe(zoneOptions[0]);
    });

    // COV-DEF-028: the UTC-12:00 time-zone option is not an IANA zone (plans/coverage-defects.md)
    it.failing("COV-DEF-028 the UTC-12:00 option is a zone Intl accepts", () => {
      // cannot throw: a missing option is caught by the regular existence test above and makes this assertion false
      console.log("[timeZoneOptions] UTC-12:00 option", option);
      expect(zoneValue !== undefined && isKnownZone(zoneValue)).toBe(true);
    });
  });
});
