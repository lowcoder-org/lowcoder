import { AxiosError } from "axios";
import { trans } from "i18n";
import { en } from "i18n/locales/en";
import { axiosError, failure, rejection, stubAxios } from "test/httpBoundary.test.helpers";
import { checkEnvironmentLicense, formatAPICalls, getAPICallsStatusColor } from "./license.service";

const API_URL = "https://api.example.com";
const LICENSE_URL = `${API_URL}/api/plugins/enterprise/license`;
const API_KEY = "key-1";
const LICENSE_TIMEOUT_MS = 1500;
const COLOR_UNKNOWN = "#d9d9d9";
const COLOR_HIGH = "#ff7875";
const COLOR_MODERATE = "#ffc53d";
const COLOR_NORMAL = "#40a9ff";
const COLOR_LOW = "#73d13d";

const licenseBody = (overrides: object = {}) => ({
  eeActive: true,
  remainingAPICalls: 250,
  eeLicenses: [
    { uuid: "u1", customerId: "c1", customerName: "A", apiCallsLimit: 600 },
    { uuid: "u2", customerId: "c2", customerName: "B", apiCallsLimit: 400 },
  ],
  ...overrides,
});

describe("checkEnvironmentLicense", () => {
  test("without an API service URL it answers invalid with the translated reason and sends no request", async () => {
    const http = stubAxios({});

    const result = await checkEnvironmentLicense("");

    console.log("[license.service] no url result", JSON.stringify(result));
    expect(result).toEqual({ isValid: false, error: trans("environments.services_license_apiServiceUrlRequired") });
    expect(http.calls()).toEqual([]);
  });

  test("sends the bearer key and the short timeout, and sums the limits to a usage percentage", async () => {
    const http = stubAxios({ get: { [LICENSE_URL]: licenseBody() } });

    const result = await checkEnvironmentLicense(API_URL, API_KEY);

    const [request] = http.callsTo("get", LICENSE_URL);
    expect(request.config?.headers).toMatchObject({ Authorization: `Bearer ${API_KEY}` });
    expect(request.config?.timeout).toBe(LICENSE_TIMEOUT_MS);
    console.log("[license.service] details", JSON.stringify(result.details));
    // limit 600 + 400 = 1000, remaining 250 -> 75 % used
    expect(result).toEqual({
      isValid: true,
      details: {
        eeActive: true,
        remainingAPICalls: 250,
        eeLicenses: licenseBody().eeLicenses,
        totalAPICallsLimit: 1000,
        apiCallsUsage: 75,
      },
    });
  });

  test("without an API key no Authorization header is sent", async () => {
    const http = stubAxios({ get: { [LICENSE_URL]: licenseBody() } });

    await checkEnvironmentLicense(API_URL);

    const [request] = http.callsTo("get", LICENSE_URL);
    expect(request.config?.headers).not.toHaveProperty("Authorization");
  });

  test("an inactive enterprise edition is invalid even with calls left", async () => {
    stubAxios({ get: { [LICENSE_URL]: licenseBody({ eeActive: false }) } });

    const result = await checkEnvironmentLicense(API_URL, API_KEY);

    expect(result.isValid).toBe(false);
    expect(result.details?.eeActive).toBe(false);
  });

  test("an active edition with no calls remaining is invalid", async () => {
    stubAxios({ get: { [LICENSE_URL]: licenseBody({ remainingAPICalls: 0 }) } });

    const result = await checkEnvironmentLicense(API_URL, API_KEY);

    expect(result.isValid).toBe(false);
    expect(result.details?.apiCallsUsage).toBe(100);
  });

  test("a response without licenses reports a zero limit and zero usage instead of dividing by zero", async () => {
    stubAxios({ get: { [LICENSE_URL]: { eeActive: true, remainingAPICalls: 5 } } });

    const result = await checkEnvironmentLicense(API_URL, API_KEY);

    expect(result.details).toEqual({
      eeActive: true,
      remainingAPICalls: 5,
      eeLicenses: [],
      totalAPICallsLimit: 0,
      apiCallsUsage: 0,
    });
    expect(result.isValid).toBe(true);
  });

  test("a license without apiCallsLimit counts as zero toward the total", async () => {
    stubAxios({
      get: { [LICENSE_URL]: licenseBody({ eeLicenses: [{ uuid: "u", customerId: "c", customerName: "n" }, { uuid: "v", customerId: "c", customerName: "n", apiCallsLimit: 200 }], remainingAPICalls: 100 }) },
    });

    const result = await checkEnvironmentLicense(API_URL, API_KEY);

    expect(result.details?.totalAPICallsLimit).toBe(200);
    expect(result.details?.apiCallsUsage).toBe(50);
  });

  // COV-DEF-226: remainingAPICalls is defaulted to 0 in the details but not in the usage calculation (plans/coverage-defects.md)
  describe("a response that leaves out remainingAPICalls", () => {
    const RESPONSE = { eeActive: true, eeLicenses: [{ uuid: "u", customerId: "c", customerName: "n", apiCallsLimit: 100 }] };

    beforeEach(() => {
      stubAxios({ get: { [LICENSE_URL]: RESPONSE } });
    });

    test("reports zero remaining calls and is invalid (precondition, holds before and after a fix)", async () => {
      const result = await checkEnvironmentLicense(API_URL, API_KEY);

      expect(result.isValid).toBe(false);
      expect(result.details?.remainingAPICalls).toBe(0);
      expect(result.details?.totalAPICallsLimit).toBe(100);
    });

    it.failing("COV-DEF-226 the usage percentage is a number (all calls used) instead of NaN", async () => {
      const result = await checkEnvironmentLicense(API_URL, API_KEY);

      expect(Number.isNaN(result.details?.apiCallsUsage)).toBe(false);
      expect(result.details?.apiCallsUsage).toBe(100);
    });
  });

  describe("failures resolve to an invalid result with a translated reason", () => {
    const timeout = new AxiosError("timeout of 1500ms exceeded", AxiosError.ECONNABORTED);

    test.each([
      ["a timeout (ECONNABORTED)", rejection(timeout), "environments.services_license_licenseCheckTookTooLong"],
      ["HTTP 404", failure(axiosError(404)), "environments.services_license_licenseServiceNotAvailable"],
      ["HTTP 401", failure(axiosError(401)), "environments.services_license_authenticationRequired"],
      ["HTTP 500", failure(axiosError(500)), "environments.services_license_licenseServiceTemporarilyUnavailable"],
      ["HTTP 503", failure(axiosError(503)), "environments.services_license_licenseServiceTemporarilyUnavailable"],
      ["HTTP 403 (no special message)", failure(axiosError(403)), "environments.services_license_licenseInformationUnavailable"],
      ["a network error without a response", rejection(new AxiosError("Network Error", AxiosError.ERR_NETWORK)), "environments.services_license_licenseInformationUnavailable"],
      ["a non-axios error", rejection(new Error("boom")), "environments.services_license_licenseInformationUnavailable"],
    ])("%s", async (_name, answer, key) => {
      stubAxios({ get: { [LICENSE_URL]: answer } });

      const result = await checkEnvironmentLicense(API_URL, API_KEY);

      console.log("[license.service] failure result", JSON.stringify(result));
      expect(result).toEqual({ isValid: false, error: trans(key) });
    });

    test("a response that has no body to read is a failure too", async () => {
      stubAxios({ get: { [LICENSE_URL]: null } });

      const result = await checkEnvironmentLicense(API_URL, API_KEY);

      expect(result).toEqual({ isValid: false, error: trans("environments.services_license_licenseInformationUnavailable") });
    });
  });
});

// COV-DEF-227: the translation of services_license_remainingAPICalls uses {{name}} placeholders, which the message parser
// rejects, so formatAPICalls always throws (plans/coverage-defects.md)
describe("formatAPICalls", () => {
  // the numbers are grouped by the host locale (the formatter calls toLocaleString without a locale)
  const grouped = (value: number) => value.toLocaleString();

  test("the message key exists in the English locale and its placeholders are the four the formatter fills (precondition, holds before and after a fix)", () => {
    const template = en.environments.services_license_remainingAPICalls as string;

    expect(template).toEqual(expect.stringContaining("remaining"));
    for (const name of ["remaining", "used", "total", "percentage"]) {
      expect(template).toContain(name);
    }
  });

  it.failing("COV-DEF-227 formats remaining, used, total and the percentage instead of throwing", () => {
    const text = formatAPICalls(2500, 10000);

    expect(text).toContain(grouped(2500));
    expect(text).toContain(grouped(7500));
    expect(text).toContain(grouped(10000));
    expect(text).toMatch(/(^|[^\d])75%/);
  });

  it.failing("COV-DEF-227 a zero total is formatted with 0 % instead of throwing", () => {
    const text = formatAPICalls(0, 0);

    // an exact percentage token: "100%" must not satisfy it
    expect(text).toMatch(/(^|[^\d])0%/);
    expect(text).not.toContain("NaN");
  });
});

describe("getAPICallsStatusColor", () => {
  test.each([
    ["no limit is unknown", 0, 0, COLOR_UNKNOWN],
    ["exactly 90 % used is high", 10, 100, COLOR_HIGH],
    ["89 % used is moderate", 11, 100, COLOR_MODERATE],
    ["exactly 75 % used is moderate", 25, 100, COLOR_MODERATE],
    ["74 % used is normal", 26, 100, COLOR_NORMAL],
    ["exactly 50 % used is normal", 50, 100, COLOR_NORMAL],
    ["49 % used is low", 51, 100, COLOR_LOW],
    ["nothing used is low", 100, 100, COLOR_LOW],
    ["everything used is high", 0, 100, COLOR_HIGH],
  ])("%s", (_name, remaining, total, expected) => {
    expect(getAPICallsStatusColor(remaining, total)).toBe(expected);
  });
});
