import type { AxiosHeaders } from "axios";
import {
  EnterpriseLicenseRequestError,
  getEnterpriseBillingPortal,
  getEnterpriseLicenseFile,
  getLicenseRequestStatus,
  openStripePage,
  submitLicenseRequest,
  synchronizeEnterpriseLicenses,
} from "api/licenseRequestApi";
import { ERROR_CODES } from "constants/apiConstants";
import { axiosError, failure, rejection, stubApi } from "test/httpBoundary.test.helpers";
import { restoreProperty } from "test/teardown.test.helpers";

// licenseRequestApi: the license service client. The shared HTTP interceptor RESOLVES some HTTP failures (a status with a
// body, but not 401 or 502), so the client checks the status of what it gets. The retry decision of the callers is made on
// `retryable` and `retryAfterMs` of the error. The polling hook is covered by util/enterpriseLicenseSync.test.tsx.

const ORIGIN = "https://selfhosted.example";
const ORG_ID = "org-1";
const NOW = Date.UTC(2026, 5, 1, 12, 0, 0);
const TIMEOUT_MS = 120000;
const MESSAGE_SESSION = "Your session no longer has permission to manage these licenses. Sign in as the purchasing workspace admin.";
const MESSAGE_UNAVAILABLE = "The license service is temporarily unavailable. We will retry automatically; you can also refresh manually.";
const MESSAGE_CONFIGURATION = "Licenses could not be refreshed. Check your installation's licensing configuration and try again.";
const MESSAGE_CLOUD = "Enterprise licenses are available from your self-hosted Lowcoder installation.";
const STATUS_OK = { orders: [], licenses: [] };
const DEFAULT_RETRY_AFTER_MS = 0;

function setLocation(location: Partial<Location>) {
  restoreProperty(window, "location", Object.getOwnPropertyDescriptor(window, "location"));
  Object.defineProperty(window, "location", { configurable: true, value: location });
}

const answer = (data: object) => ({ data: { success: true, ...data } });

beforeEach(() => {
  setLocation({ hostname: "localhost", origin: ORIGIN });
});

describe("licenseRequestApi: the request of each function", () => {
  it("submitLicenseRequest posts the order to the checkout action with this page's origin and a 2 minute timeout", async () => {
    const order = {
      requestId: "r-1",
      orgId: ORG_ID,
      billingInterval: "year" as const,
      deploymentIds: ["d-1"],
      contactData: { companyName: "Acme", address: "a", registerNumber: "1", contactName: "n", contactEmail: "e", contactPhone: "p" },
    };
    const api = stubApi({ post: { "/enterprise-licenses/checkout": answer({ requestId: "r-1", checkoutUrl: "https://checkout.stripe.com/x" }) } });
    const result = await submitLicenseRequest(order);
    const [call] = api.calls();
    console.log("[licenseRequestApi] checkout request", JSON.stringify({ body: call.body, params: call.params, timeout: call.config?.timeout }));
    expect(result).toEqual({ success: true, requestId: "r-1", checkoutUrl: "https://checkout.stripe.com/x" });
    expect(call.body).toEqual({ ...order, returnOrigin: ORIGIN });
    expect(call.params).toBeUndefined();
    expect(call.config?.timeout).toBe(TIMEOUT_MS);
  });

  it("getLicenseRequestStatus asks for the status of the organization, without a refresh flag by default", async () => {
    const api = stubApi({ post: { "/enterprise-licenses/status": answer(STATUS_OK) } });
    await expect(getLicenseRequestStatus(ORG_ID)).resolves.toEqual({ success: true, ...STATUS_OK });
    expect(api.calls()[0].body).toEqual({ orgId: ORG_ID, returnOrigin: ORIGIN });
    expect(Object.keys(api.calls()[0].body as object)).not.toContain("refresh");
  });

  it("getLicenseRequestStatus adds the refresh flag when asked to refresh", async () => {
    const api = stubApi({ post: { "/enterprise-licenses/status": answer(STATUS_OK) } });
    await getLicenseRequestStatus(ORG_ID, true);
    expect(api.calls()[0].body).toEqual({ orgId: ORG_ID, refresh: true, returnOrigin: ORIGIN });
  });

  it("getLicenseRequestStatus with refresh=false sends no refresh flag", async () => {
    const api = stubApi({ post: { "/enterprise-licenses/status": answer(STATUS_OK) } });
    await getLicenseRequestStatus(ORG_ID, false);
    expect(Object.keys(api.calls()[0].body as object)).not.toContain("refresh");
  });

  it("synchronizeEnterpriseLicenses posts the organization to the sync action and returns the server's result", async () => {
    const synced = { orders: [{ requestId: "r-1", status: "active" }], licenses: [{ id: "lic-1", filename: "a.lic" }] };
    const api = stubApi({ post: { "/enterprise-licenses/sync": answer(synced) } });
    await expect(synchronizeEnterpriseLicenses(ORG_ID)).resolves.toEqual({ success: true, ...synced });
    expect(api.calls()[0].body).toEqual({ orgId: ORG_ID, returnOrigin: ORIGIN });
  });

  it("getEnterpriseLicenseFile posts organization and licence id to the download action and returns the file", async () => {
    const api = stubApi({ post: { "/enterprise-licenses/download": answer({ filename: "a.lic", license: "KEY" }) } });
    await expect(getEnterpriseLicenseFile(ORG_ID, "lic-1")).resolves.toEqual({ success: true, filename: "a.lic", license: "KEY" });
    expect(api.calls()[0].body).toEqual({ orgId: ORG_ID, licenseId: "lic-1", returnOrigin: ORIGIN });
  });

  it("getEnterpriseBillingPortal posts organization and request id to the portal action and returns the URL", async () => {
    const api = stubApi({ post: { "/enterprise-licenses/portal": answer({ url: "https://billing.stripe.com/p" }) } });
    await expect(getEnterpriseBillingPortal(ORG_ID, "r-1")).resolves.toEqual({ success: true, url: "https://billing.stripe.com/p" });
    expect(api.calls()[0].body).toEqual({ orgId: ORG_ID, requestId: "r-1", returnOrigin: ORIGIN });
  });

  it("the actions that carry no lists accept an answer without orders and licences", async () => {
    stubApi({ post: { "/enterprise-licenses/portal": answer({ url: "u" }) } });
    await expect(getEnterpriseBillingPortal(ORG_ID, "r-1")).resolves.toMatchObject({ url: "u" });
  });
});

describe("licenseRequestApi: the public Lowcoder cloud", () => {
  it.each(["app.lowcoder.cloud", "App.Lowcoder.Cloud.", "APP.LOWCODER.CLOUD"])("refuses %s before any request is sent", async (hostname) => {
    setLocation({ hostname, origin: `https://${hostname}` });
    const api = stubApi({});
    await expect(getLicenseRequestStatus(ORG_ID)).rejects.toThrow(MESSAGE_CLOUD);
    const error = await getLicenseRequestStatus(ORG_ID).catch((e) => e);
    expect(error).not.toBeInstanceOf(EnterpriseLicenseRequestError);
    expect(api.calls()).toEqual([]);
  });

  it("serves a host that only looks similar", async () => {
    setLocation({ hostname: "app.lowcoder.cloud.evil.example", origin: ORIGIN });
    stubApi({ post: { "/enterprise-licenses/status": answer(STATUS_OK) } });
    await expect(getLicenseRequestStatus(ORG_ID)).resolves.toMatchObject({ success: true });
  });
});

describe("licenseRequestApi: answers that are not a success", () => {
  const badAnswers: Array<[string, unknown]> = [
    ["no data at all", undefined],
    ["a body without data", {}],
    ["a null result", { data: null }],
    ["a result without success", { data: { orders: [], licenses: [] } }],
    ["success=false", { data: { success: false, orders: [], licenses: [] } }],
    ["success as the string \"true\"", { data: { success: "true", orders: [], licenses: [] } }],
  ];

  it.each(badAnswers)("%s is a retryable error with the outage text", async (_name, body) => {
    stubApi({ post: { "/enterprise-licenses/portal": body as any } });
    const error = await getEnterpriseBillingPortal(ORG_ID, "r-1").catch((e) => e);
    console.log("[licenseRequestApi] error", error?.name, error?.message, error?.retryable, error?.retryAfterMs);
    expect(error).toBeInstanceOf(EnterpriseLicenseRequestError);
    expect(error).toMatchObject({ name: "EnterpriseLicenseRequestError", message: MESSAGE_UNAVAILABLE, retryable: true, retryAfterMs: DEFAULT_RETRY_AFTER_MS });
  });

  const BROKEN_LISTS: Array<[string, object]> = [
    ["no orders", { licenses: [] }],
    ["no licences", { orders: [] }],
    ["orders that are null", { orders: null, licenses: [] }],
    ["licences that are text", { orders: [], licenses: "none" }],
  ];

  it.each(["status", "sync"].flatMap((action) => BROKEN_LISTS.map(([name, lists]) => [action, name, lists] as const)))(
    "%s needs both lists as arrays: %s is an error",
    async (action, _name, lists) => {
      stubApi({ post: { [`/enterprise-licenses/${action}`]: answer(lists) } });
      const call = action === "status" ? getLicenseRequestStatus(ORG_ID) : synchronizeEnterpriseLicenses(ORG_ID);
      await expect(call).rejects.toMatchObject({ retryable: true, message: MESSAGE_UNAVAILABLE });
    }
  );
});

describe("licenseRequestApi: HTTP failures that the interceptor resolves", () => {
  function resolvedFailure(status: number, headers: Record<string, string> = {}) {
    const error = axiosError(status);
    Object.entries(headers).forEach(([name, value]) => (error.response!.headers as AxiosHeaders).set(name, value));
    return failure(error);
  }

  it.each([
    [408, true],
    [429, true],
    [500, true],
    [503, true],
    [504, true],
    [400, false],
    [404, false],
    [409, false],
  ])("HTTP %i is retryable: %s", async (status, retryable) => {
    stubApi({ post: { "/enterprise-licenses/status": resolvedFailure(status) } });
    const error = await getLicenseRequestStatus(ORG_ID).catch((e) => e);
    console.log("[licenseRequestApi] status", status, "->", error?.message, error?.retryable);
    expect(error).toBeInstanceOf(EnterpriseLicenseRequestError);
    expect(error.retryable).toBe(retryable);
    expect(error.message).toBe(retryable ? MESSAGE_UNAVAILABLE : MESSAGE_CONFIGURATION);
  });

  it("HTTP 403 says that the session lacks permission and is not retried", async () => {
    stubApi({ post: { "/enterprise-licenses/status": resolvedFailure(403) } });
    await expect(getLicenseRequestStatus(ORG_ID)).rejects.toMatchObject({ message: MESSAGE_SESSION, retryable: false });
  });

  it("a status below 400 with a body without success is still an error, not a result", async () => {
    stubApi({ post: { "/enterprise-licenses/status": { data: { success: false } } } });
    await expect(getLicenseRequestStatus(ORG_ID)).rejects.toMatchObject({ retryable: true, message: MESSAGE_UNAVAILABLE });
  });

  it("a resolved 401 response says that the session lacks permission and is not retried", async () => {
    // on a page that needs no sign-in (/404) the real interceptor resolves a 401 instead of signing the user out
    setLocation({ hostname: "localhost", origin: ORIGIN, pathname: "/404" });
    stubApi({ post: { "/enterprise-licenses/status": failure(axiosError(401)) } });
    await expect(getLicenseRequestStatus(ORG_ID)).rejects.toMatchObject({ message: MESSAGE_SESSION, retryable: false });
  });

  describe("Retry-After", () => {
    beforeEach(() => {
      jest.useFakeTimers({ now: NOW });
    });
    afterEach(() => {
      jest.useRealTimers();
    });

    it("a number of seconds becomes milliseconds", async () => {
      stubApi({ post: { "/enterprise-licenses/status": resolvedFailure(429, { "retry-after": "120" }) } });
      await expect(getLicenseRequestStatus(ORG_ID)).rejects.toMatchObject({ retryable: true, retryAfterMs: 120000 });
    });

    it("an HTTP date is the time from now until that date", async () => {
      const thirtySecondsLater = new Date(NOW + 30000).toUTCString();
      stubApi({ post: { "/enterprise-licenses/status": resolvedFailure(503, { "retry-after": thirtySecondsLater }) } });
      await expect(getLicenseRequestStatus(ORG_ID)).rejects.toMatchObject({ retryAfterMs: 30000 });
    });

    it("a date in the past gives no wait", async () => {
      const past = new Date(NOW - 60000).toUTCString();
      stubApi({ post: { "/enterprise-licenses/status": resolvedFailure(503, { "retry-after": past }) } });
      await expect(getLicenseRequestStatus(ORG_ID)).rejects.toMatchObject({ retryAfterMs: 0 });
    });

    it("a negative number gives no wait", async () => {
      stubApi({ post: { "/enterprise-licenses/status": resolvedFailure(503, { "retry-after": "-5" }) } });
      await expect(getLicenseRequestStatus(ORG_ID)).rejects.toMatchObject({ retryAfterMs: 0 });
    });

    it("text that is neither a number nor a date gives no wait", async () => {
      stubApi({ post: { "/enterprise-licenses/status": resolvedFailure(503, { "retry-after": "soon" }) } });
      await expect(getLicenseRequestStatus(ORG_ID)).rejects.toMatchObject({ retryable: true, retryAfterMs: 0 });
    });

    it("a header of 0 gives no wait", async () => {
      stubApi({ post: { "/enterprise-licenses/status": resolvedFailure(503, { "retry-after": "0" }) } });
      await expect(getLicenseRequestStatus(ORG_ID)).rejects.toMatchObject({ retryAfterMs: 0 });
    });

    it("no header gives no wait", async () => {
      stubApi({ post: { "/enterprise-licenses/status": resolvedFailure(503) } });
      await expect(getLicenseRequestStatus(ORG_ID)).rejects.toMatchObject({ retryAfterMs: 0 });
    });
  });
});

describe("licenseRequestApi: failures that reject", () => {
  it("a 502, which the interceptor rejects, keeps its status and Retry-After", async () => {
    const error502 = axiosError(502);
    (error502.response!.headers as AxiosHeaders).set("retry-after", "7");
    stubApi({ post: { "/enterprise-licenses/status": failure(error502) } });
    await expect(getLicenseRequestStatus(ORG_ID)).rejects.toMatchObject({ retryable: true, retryAfterMs: 7000, message: MESSAGE_UNAVAILABLE });
  });

  it("the interceptor's not-authorised rejection says that the session lacks permission and is not retried", async () => {
    stubApi({ post: { "/enterprise-licenses/status": rejection({ code: ERROR_CODES.REQUEST_NOT_AUTHORISED, show: false }) } });
    await expect(getLicenseRequestStatus(ORG_ID)).rejects.toMatchObject({ message: MESSAGE_SESSION, retryable: false });
  });

  it("a network failure without a response is retryable with no wait", async () => {
    stubApi({ post: { "/enterprise-licenses/status": rejection(new Error("Network Error")) } });
    await expect(getLicenseRequestStatus(ORG_ID)).rejects.toMatchObject({ retryable: true, retryAfterMs: 0, message: MESSAGE_UNAVAILABLE });
  });

  it.each([undefined, null, "boom", 42])("a thrown %p is a retryable error, not a crash", async (thrown) => {
    stubApi({ post: { "/enterprise-licenses/status": rejection(thrown) } });
    await expect(getLicenseRequestStatus(ORG_ID)).rejects.toMatchObject({ retryable: true, message: MESSAGE_UNAVAILABLE });
  });

  it("a rejection that carries a response with a client error is not retried", async () => {
    stubApi({ post: { "/enterprise-licenses/status": rejection({ response: { status: 422, headers: {} } }) } });
    await expect(getLicenseRequestStatus(ORG_ID)).rejects.toMatchObject({ retryable: false, message: MESSAGE_CONFIGURATION });
  });

  it("the error is an Error with a name that callers can test for", async () => {
    stubApi({ post: { "/enterprise-licenses/status": rejection(new Error("x")) } });
    const error = await getLicenseRequestStatus(ORG_ID).catch((e) => e);
    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe("EnterpriseLicenseRequestError");
  });

  it("an error built by hand defaults to retryable with no wait", () => {
    const error = new EnterpriseLicenseRequestError("m");
    expect(error).toMatchObject({ message: "m", retryable: true, retryAfterMs: 0 });
  });
});

describe("openStripePage", () => {
  const assign = jest.fn();
  beforeEach(() => {
    setLocation({ hostname: "localhost", origin: ORIGIN, assign });
  });

  it.each([
    ["checkout", "https://checkout.stripe.com/c/pay/cs_1"],
    ["portal", "https://billing.stripe.com/p/session/1"],
    ["checkout", "https://secure.lowcoder.cloud/checkout/1"],
    ["portal", "https://secure.lowcoder.cloud/portal/1"],
  ] as const)("%s opens %s", (kind, url) => {
    openStripePage(url, kind);
    expect(assign).toHaveBeenCalledTimes(1);
    expect(assign).toHaveBeenCalledWith(url);
  });

  it("navigates to the normalised address of the URL", () => {
    openStripePage("HTTPS://CHECKOUT.STRIPE.COM/c/pay/x y", "checkout");
    expect(assign).toHaveBeenCalledWith("https://checkout.stripe.com/c/pay/x%20y");
  });

  it.each([
    ["a plain http address", "http://checkout.stripe.com/c", "checkout"],
    ["user-info", "https://user@checkout.stripe.com/c", "checkout"],
    ["a password", "https://:secret@checkout.stripe.com/c", "checkout"],
    ["a port", "https://checkout.stripe.com:8443/c", "checkout"],
    ["a portal host for a checkout", "https://billing.stripe.com/p", "checkout"],
    ["a checkout host for a portal", "https://checkout.stripe.com/c", "portal"],
    ["a look-alike prefix", "https://checkout.stripe.com.evil.example/c", "checkout"],
    ["a look-alike suffix", "https://evil-checkout.stripe.com.example/c", "checkout"],
    ["a sub-domain", "https://x.checkout.stripe.com/c", "checkout"],
    ["another host", "https://example.com/c", "portal"],
    ["a javascript URL", "javascript:alert(1)", "checkout"],
    ["a data URL", "data:text/html,x", "portal"],
  ] as const)("refuses %s", (_name, url, kind) => {
    expect(() => openStripePage(url, kind)).toThrow("Invalid Stripe destination");
    expect(assign).not.toHaveBeenCalled();
  });

  it.each(["", "not a url", "/relative/path"])("refuses %p, which is not an absolute URL", (url) => {
    expect(() => openStripePage(url, "checkout")).toThrow();
    expect(assign).not.toHaveBeenCalled();
  });
});
