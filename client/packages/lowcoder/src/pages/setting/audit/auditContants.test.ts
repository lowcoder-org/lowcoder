import { eventTypes, geoLocation } from "./auditContants";

// The event type table the audit dashboard filters and colours by.

describe("[auditContants] eventTypes", () => {
  it("lists every event type once", () => {
    const values = eventTypes.map((type) => type.value);
    expect(new Set(values).size).toBe(values.length);
    expect(values).toEqual(expect.arrayContaining(["USER_LOGIN", "APPLICATION_CREATE", "QUERY_EXECUTION", "API_CALL_EVENT"]));
  });

  it("gives every event type a hex colour and a translated label", () => {
    eventTypes.forEach((type) => {
      expect(type.color).toMatch(/^#[0-9a-f]{6}$/i);
      // a missing translation comes back as "oups! <key>" (lowcoder-core i18n Translator)
      expect(type.label).not.toContain("oups!");
      expect(type.label).not.toContain(`enterprise.${type.value}`);
      expect(type.label.trim()).not.toBe("");
    });
  });

  it("keeps the placeholder geolocation record (Karachi)", () => {
    expect(geoLocation.location.latitude).toBeCloseTo(24.8591, 4);
    expect(geoLocation.location.longitude).toBeCloseTo(66.9983, 4);
  });
});
