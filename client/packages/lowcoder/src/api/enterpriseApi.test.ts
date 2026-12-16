import {
  createBranding,
  getAppUsageLogs,
  getAppUsageStatistics,
  getAuditLogs,
  getAuditLogStatistics,
  getBranding,
  getEnterpriseLicense,
  getEnvironmentsByIds,
  getMeta,
  updateBranding,
} from "api/enterpriseApi";
import { stubAxios } from "test/httpBoundary.test.helpers";

// enterpriseApi calls the default `axios` directly (not `Api`), so the boundary is the axios adapter (`stubAxios`).

const ANSWER = { rows: [1, 2] };
const LICENSE_URL = "/api/plugins/enterprise/license";
const AUDIT_URL = "/api/plugins/enterprise/audit-logs";
const AUDIT_STATISTICS_URL = "/api/plugins/enterprise/audit-logs/statistics?groupByParam=eventTypeId";
const APP_USAGE_URL = "/api/plugins/enterprise/app-usage-logs";
const BRANDING_URL = "/api/plugins/enterprise/branding";
const BRANDING_FIELDS = { mainBrandingColor: "#123456", font: "Inter" };

describe("enterpriseApi: licence, logs and statistics", () => {
  it("getEnterpriseLicense reads the licence and returns the response body", async () => {
    const api = stubAxios({ get: { [LICENSE_URL]: ANSWER } });
    await expect(getEnterpriseLicense()).resolves.toEqual(ANSWER);
    expect(api.calls()).toHaveLength(1);
  });

  it("getAuditLogs without filters reads the bare URL, without a question mark", async () => {
    const api = stubAxios({ get: { [AUDIT_URL]: ANSWER } });
    await expect(getAuditLogs()).resolves.toEqual(ANSWER);
    expect(api.calls().map((call) => call.url)).toEqual([AUDIT_URL]);
  });

  it("getAuditLogs encodes the filters as a query string", async () => {
    const url = `${AUDIT_URL}?page=2&search=a+b%26c&eventType=APP_CREATE`;
    const api = stubAxios({ get: { [url]: ANSWER } });
    await expect(getAuditLogs({ page: 2, search: "a b&c", eventType: "APP_CREATE" } as any)).resolves.toEqual(ANSWER);
    expect(api.calls().map((call) => call.url)).toEqual([url]);
  });

  it("getAuditLogStatistics always groups by event type and appends the filters after it", async () => {
    const bare = stubAxios({ get: { [AUDIT_STATISTICS_URL]: ANSWER } });
    await expect(getAuditLogStatistics()).resolves.toEqual(ANSWER);
    expect(bare.calls().map((call) => call.url)).toEqual([AUDIT_STATISTICS_URL]);
  });

  it("getAuditLogStatistics with filters appends them with an ampersand", async () => {
    const url = `${AUDIT_STATISTICS_URL}&from=2026-01-01&to=2026-02-01`;
    const api = stubAxios({ get: { [url]: ANSWER } });
    await expect(getAuditLogStatistics({ from: "2026-01-01", to: "2026-02-01" } as any)).resolves.toEqual(ANSWER);
    expect(api.calls().map((call) => call.url)).toEqual([url]);
  });

  it("getAppUsageLogs reads the bare URL without filters and a query string with them", async () => {
    const withFilters = `${APP_USAGE_URL}?appId=app-1`;
    const api = stubAxios({ get: { [APP_USAGE_URL]: "bare", [withFilters]: "filtered" } });
    await expect(getAppUsageLogs()).resolves.toBe("bare");
    await expect(getAppUsageLogs({ appId: "app-1" } as any)).resolves.toBe("filtered");
    expect(api.calls().map((call) => call.url)).toEqual([APP_USAGE_URL, withFilters]);
  });

  it("getAppUsageStatistics names the grouping in the URL", async () => {
    const url = `${APP_USAGE_URL}/statistics?groupByParam=appId`;
    const api = stubAxios({ get: { [url]: ANSWER } });
    await expect(getAppUsageStatistics("appId")).resolves.toEqual(ANSWER);
    expect(api.calls().map((call) => call.url)).toEqual([url]);
  });
});

describe("enterpriseApi: meta and environments", () => {
  it("getMeta posts the form data as JSON to the meta URL, an empty object by default", async () => {
    const api = stubAxios({ post: { "/api/meta/": ANSWER } });
    await expect(getMeta()).resolves.toEqual(ANSWER);
    await expect(getMeta({ host: "h" })).resolves.toEqual(ANSWER);
    expect(api.calls().map((call) => JSON.parse(call.body as string))).toEqual([{}, { host: "h" }]);
  });

  it("getEnvironmentsByIds posts the ids as a JSON list, an empty list by default", async () => {
    const url = "/api/plugins/enterprise/environments/byIds";
    const api = stubAxios({ post: { [url]: ANSWER } });
    await expect(getEnvironmentsByIds()).resolves.toEqual(ANSWER);
    await expect(getEnvironmentsByIds(["e1", "e2"])).resolves.toEqual(ANSWER);
    expect(api.calls().map((call) => JSON.parse(call.body as string))).toEqual([[], ["e1", "e2"]]);
  });
});

describe("enterpriseApi: branding", () => {
  it("getBranding names the organization in the query and parses the stored settings", async () => {
    const url = `${BRANDING_URL}?orgId=org-1`;
    const api = stubAxios({ get: { [url]: { id: "b-1", config_name: "n", config_set: JSON.stringify(BRANDING_FIELDS) } } });
    await expect(getBranding("org-1")).resolves.toEqual({ id: "b-1", config_name: "n", config_set: BRANDING_FIELDS });
    expect(api.calls().map((call) => call.url)).toEqual([url]);
  });

  it("getBranding without an organization asks with an empty organization id", async () => {
    const url = `${BRANDING_URL}?orgId=`;
    const api = stubAxios({ get: { [url]: { id: "b-0", config_set: "{}" } } });
    await expect(getBranding()).resolves.toEqual({ id: "b-0", config_set: {} });
    expect(api.calls().map((call) => call.url)).toEqual([url]);
  });

  it("getBranding without stored settings gives empty settings next to the other fields", async () => {
    stubAxios({ get: { [`${BRANDING_URL}?orgId=org-1`]: { id: "b-1", config_name: "n" } } });
    await expect(getBranding("org-1")).resolves.toEqual({ id: "b-1", config_name: "n", config_set: {} });
  });

  it("getBranding gives an empty object when the server answers with an error", async () => {
    stubAxios({ get: { [`${BRANDING_URL}?orgId=org-1`]: { error: "no branding", id: "ignored" } } });
    await expect(getBranding("org-1")).resolves.toEqual({});
  });

  it("getBranding rejects when the stored settings are not JSON", async () => {
    stubAxios({ get: { [`${BRANDING_URL}?orgId=org-1`]: { id: "b-1", config_set: "{not json" } } });
    await expect(getBranding("org-1")).rejects.toBeInstanceOf(SyntaxError);
  });

  it("createBranding without an id creates the branding with a POST", async () => {
    const api = stubAxios({ post: { [BRANDING_URL]: { id: "new" } } });
    const branding = { config_name: "n", config_set: BRANDING_FIELDS };
    await expect(createBranding(branding)).resolves.toEqual({ id: "new" });
    expect(api.calls()).toHaveLength(1);
    expect(JSON.parse(api.calls()[0].body as string)).toEqual(branding);
  });

  it("createBranding with an id updates that branding with a PUT that names it", async () => {
    const url = `${BRANDING_URL}?brandId=b-1`;
    const api = stubAxios({ put: { [url]: { id: "b-1" } } });
    const branding = { id: "b-1", config_name: "n" };
    await expect(createBranding(branding)).resolves.toEqual({ id: "b-1" });
    expect(api.calls().map((call) => `${call.method} ${call.url}`)).toEqual([`put ${url}`]);
    expect(JSON.parse(api.calls()[0].body as string)).toEqual(branding);
  });

  it("updateBranding puts the branding to the branding URL", async () => {
    const api = stubAxios({ put: { [BRANDING_URL]: { ok: true } } });
    await expect(updateBranding({ id: "b-1", config_name: "n" })).resolves.toEqual({ ok: true });
    expect(JSON.parse(api.calls()[0].body as string)).toEqual({ id: "b-1", config_name: "n" });
  });
});
