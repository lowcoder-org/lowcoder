import { calculateFlowCode } from "api/apiUtils";
import { defineSecureRequestSuite } from "api/secureRequest.suite.test.helpers";
import { loadSecureFlowModule, SecureFlowHarness } from "api/secureFlow.test.helpers";
import { restoreProperty } from "test/teardown.test.helpers";

type SubscriptionModule = typeof import("api/subscriptionApi");

defineSecureRequestSuite({
  title: "SubscriptionApi.secureRequest",
  modulePath: "api/subscriptionApi",
  firstTimeoutMs: 6000,
  retryTimeoutMs: 10000,
  acceptsTimeout: true,
  errorLog: "warn",
  retryFailureLog: "warn",
  logsCancellation: false,
  retryTimerDefectId: "COV-DEF-427",
});

const CUSTOMER = { id: "cus_1", name: "Acme", email: "a@b.c" };
const CREATE_TIMEOUT_MS = 15000;
const DEFAULT_TIMEOUT_MS = 6000;

describe("subscriptionApi functions", () => {
  let harness: SecureFlowHarness<SubscriptionModule>;
  let consoleError: jest.SpyInstance;

  beforeEach(() => {
    consoleError = jest.spyOn(console, "error").mockImplementation(() => {});
    jest.spyOn(console, "warn").mockImplementation(() => {});
    harness = loadSecureFlowModule<SubscriptionModule>("api/subscriptionApi");
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  /** The flow request that the last call sent: path, payload and the shared headers. */
  const sentBody = (call = 0) => harness.requests[call].config.data;

  it("signs every request with the flow token and a JSON content type", async () => {
    harness.answer({ data: { data: [] } });
    await harness.api.getProducts();
    expect(sentBody().headers).toEqual({ "Lowcoder-Token": calculateFlowCode(), "Content-Type": "application/json" });
    expect(sentBody().method).toBe("post");
  });

  describe("searchCustomer", () => {
    it("sends the customer to the search-customer webhook and returns the one match", async () => {
      harness.answer({ data: { data: [CUSTOMER] } });
      await expect(harness.api.searchCustomer({ customerEmail: "a@b.c" } as any)).resolves.toEqual(CUSTOMER);
      expect(sentBody()).toMatchObject({ path: "webhook/secure/search-customer", data: { customerEmail: "a@b.c" } });
    });

    it.each([
      ["no match", { data: { data: [] } }],
      ["two matches", { data: { data: [CUSTOMER, { ...CUSTOMER, id: "cus_2" }] } }],
      ["no data list", { data: {} }],
      ["no body", { data: undefined }],
      ["no response", undefined],
    ])("returns null for %s", async (_name, response) => {
      harness.answer(response);
      await expect(harness.api.searchCustomer({} as any)).resolves.toBeNull();
    });

    it("logs and rethrows a failure", async () => {
      const failure = new Error("boom");
      harness.fail(failure);
      await expect(harness.api.searchCustomer({} as any)).rejects.toBe(failure);
      expect(consoleError).toHaveBeenCalledWith("Error searching customer:", failure);
    });
  });

  describe("searchSubscriptions", () => {
    it("sends the customer id and returns the subscriptions", async () => {
      harness.answer({ data: { data: [{ id: "sub_1" }] } });
      await expect(harness.api.searchSubscriptions("cus_1")).resolves.toEqual([{ id: "sub_1" }]);
      expect(sentBody()).toMatchObject({ path: "webhook/secure/search-subscriptions", data: { customerId: "cus_1" } });
    });

    it.each([["no data list", { data: {} }], ["no response", undefined]])("returns an empty list for %s", async (_name, response) => {
      harness.answer(response);
      await expect(harness.api.searchSubscriptions("cus_1")).resolves.toEqual([]);
    });

    it("logs and rethrows a failure", async () => {
      const failure = new Error("boom");
      harness.fail(failure);
      await expect(harness.api.searchSubscriptions("cus_1")).rejects.toBe(failure);
      expect(consoleError).toHaveBeenCalledWith("Error searching subscriptions:", failure);
    });
  });

  describe("searchCustomersSubscriptions", () => {
    it("sends the customer to the search-customersubscriptions webhook", async () => {
      harness.answer({ data: [] });
      await harness.api.searchCustomersSubscriptions({ customerEmail: "a@b.c" } as any);
      expect(sentBody()).toMatchObject({ path: "webhook/secure/search-customersubscriptions", data: { customerEmail: "a@b.c" } });
    });

    it("merges the subscriptions of all successful entries and keeps the first of those that share an id", async () => {
      harness.answer({
        data: [
          { success: "false", data: [{ id: "sub_failed" }] },
          { data: [{ id: "sub_a", from: "first" }, { id: "sub_b" }] },
          { success: true, data: [{ id: "sub_a", from: "second" }, { id: "sub_c" }] },
          { data: [] },
        ],
      });
      const merged = await harness.api.searchCustomersSubscriptions({} as any);
      console.log("[subscriptionApi] merged", JSON.stringify(merged));
      expect(merged).toEqual([{ id: "sub_a", from: "first" }, { id: "sub_b" }, { id: "sub_c" }]);
    });

    it("drops an entry only when its success is the TEXT \"false\"", async () => {
      harness.answer({ data: [{ success: false, data: [{ id: "sub_boolean_false" }] }, { success: "false", data: [{ id: "sub_text_false" }] }] });
      await expect(harness.api.searchCustomersSubscriptions({} as any)).resolves.toEqual([{ id: "sub_boolean_false" }]);
    });

    it("gives an empty list when every entry failed", async () => {
      harness.answer({ data: [{ success: "false", data: [{ id: "x" }] }] });
      await expect(harness.api.searchCustomersSubscriptions({} as any)).resolves.toEqual([]);
    });

    it.each([["no body", { data: undefined }], ["no response", undefined], ["a null body", { data: null }]])(
      "gives an empty list for %s",
      async (_name, response) => {
        harness.answer(response);
        await expect(harness.api.searchCustomersSubscriptions({} as any)).resolves.toEqual([]);
      }
    );

    it("logs and rethrows a failure", async () => {
      const failure = new Error("boom");
      harness.fail(failure);
      await expect(harness.api.searchCustomersSubscriptions({} as any)).rejects.toBe(failure);
      expect(consoleError).toHaveBeenCalledWith("Error searching customer:", failure);
    });
  });

  describe("functions that return the answer's data", () => {
    it("createCustomer posts the new customer and returns the created one", async () => {
      harness.answer({ data: CUSTOMER });
      await expect(harness.api.createCustomer({ name: "Acme" } as any)).resolves.toEqual(CUSTOMER);
      expect(sentBody()).toMatchObject({ path: "webhook/secure/create-customer", data: { name: "Acme" } });
    });

    it("cleanupCustomer posts the customer and returns the answer's data", async () => {
      harness.answer({ data: { removed: true } });
      await expect(harness.api.cleanupCustomer({ customerEmail: "a@b.c" } as any)).resolves.toEqual({ removed: true });
      expect(sentBody()).toMatchObject({ path: "webhook/secure/cleanup-customer", data: { customerEmail: "a@b.c" } });
    });

    it("getProduct sends the product id and returns the product", async () => {
      harness.answer({ data: { id: "prod_1" } });
      await expect(harness.api.getProduct("prod_1")).resolves.toEqual({ id: "prod_1" });
      expect(sentBody()).toMatchObject({ path: "webhook/secure/get-product", data: { productId: "prod_1" } });
    });

    it("getProducts sends an empty request and returns the product list", async () => {
      harness.answer({ data: { data: [{ id: "prod_1" }, { id: "prod_2" }] } });
      await expect(harness.api.getProducts()).resolves.toEqual([{ id: "prod_1" }, { id: "prod_2" }]);
      expect(sentBody()).toMatchObject({ path: "webhook/secure/get-products", data: {} });
    });

    it("getSubscriptionDetails sends the subscription id and returns the details", async () => {
      harness.answer({ data: { id: "sub_1", status: "active" } });
      await expect(harness.api.getSubscriptionDetails("sub_1")).resolves.toEqual({ id: "sub_1", status: "active" });
      expect(sentBody()).toMatchObject({ path: "webhook/secure/get-subscription-details", data: { subscriptionId: "sub_1" } });
    });

    it("getCustomerPortalSession sends the customer id and returns the session", async () => {
      harness.answer({ data: { url: "https://billing.example/s" } });
      await expect(harness.api.getCustomerPortalSession("cus_1")).resolves.toEqual({ url: "https://billing.example/s" });
      expect(sentBody()).toMatchObject({ path: "webhook/secure/create-customer-portal-session", data: { customerId: "cus_1" } });
    });

    it("getInvoices sends the subscription id and returns the invoice list, an empty one when there is none", async () => {
      harness.answer({ data: { data: [{ id: "in_1" }] } });
      await expect(harness.api.getInvoices("sub_1")).resolves.toEqual([{ id: "in_1" }]);
      expect(sentBody()).toMatchObject({ path: "webhook/secure/get-subscription-invoices", data: { subscriptionId: "sub_1" } });
      harness.answer({ data: {} });
      await expect(harness.api.getInvoices("sub_1")).resolves.toEqual([]);
    });
  });

  describe("timeouts of the long operations", () => {
    beforeEach(() => jest.useFakeTimers());
    afterEach(() => {
      jest.clearAllTimers();
      jest.useRealTimers();
    });

    it.each([
      ["createCustomer", (api: SubscriptionModule) => api.createCustomer({} as any), CREATE_TIMEOUT_MS],
      ["cleanupCustomer", (api: SubscriptionModule) => api.cleanupCustomer({} as any), CREATE_TIMEOUT_MS],
      ["getProduct", (api: SubscriptionModule) => api.getProduct("p"), DEFAULT_TIMEOUT_MS],
    ])("%s waits %i ms before it cancels", async (_name, call, timeoutMs) => {
      const pending = call(harness.api);
      pending.catch(() => {});
      await jest.advanceTimersByTimeAsync(timeoutMs - 1);
      expect(harness.requests[0].config.cancelToken!.reason).toBeUndefined();
      await jest.advanceTimersByTimeAsync(1);
      expect(harness.requests[0].config.cancelToken!.reason?.message).toBe("Request timed out.");
    });
  });

  describe("createCheckoutLink", () => {
    function setLocation(location: Partial<Location>) {
      restoreProperty(window, "location", Object.getOwnPropertyDescriptor(window, "location"));
      Object.defineProperty(window, "location", { configurable: true, value: location });
    }

    it("sends customer, price, quantity and discount with this page's address and returns the link's id and URL only", async () => {
      setLocation({ protocol: "https:", hostname: "selfhosted.example", port: "8443" });
      harness.answer({ data: { id: "cs_1", url: "https://checkout.example/cs_1", extra: "dropped" } });
      await expect(harness.api.createCheckoutLink(CUSTOMER as any, "price_1", 3, 10)).resolves.toEqual({ id: "cs_1", url: "https://checkout.example/cs_1" });
      expect(sentBody()).toMatchObject({
        path: "webhook/secure/create-checkout-link",
        data: { customerId: "cus_1", priceId: "price_1", quantity: 3, discount: 10, baseUrl: "https://selfhosted.example:8443" },
      });
    });

    it("leaves the port out of the base URL when the page has none", async () => {
      setLocation({ protocol: "http:", hostname: "localhost", port: "" });
      harness.answer({ data: { id: "cs_1", url: "u" } });
      await harness.api.createCheckoutLink(CUSTOMER as any, "price_1", 1);
      expect(sentBody().data).toMatchObject({ baseUrl: "http://localhost", discount: undefined });
    });

    it.each([["no body", { data: undefined }], ["no response", undefined]])("returns null for %s", async (_name, response) => {
      harness.answer(response);
      await expect(harness.api.createCheckoutLink(CUSTOMER as any, "price_1", 1)).resolves.toBeNull();
    });

    it("logs and rethrows a failure", async () => {
      const failure = new Error("boom");
      harness.fail(failure);
      await expect(harness.api.createCheckoutLink(CUSTOMER as any, "price_1", 1)).rejects.toBe(failure);
      expect(consoleError).toHaveBeenCalledWith("Error creating checkout link:", failure);
    });
  });

  describe("failures are logged with the name of the operation and rethrown", () => {
    it.each([
      ["createCustomer", (api: SubscriptionModule) => api.createCustomer({} as any), "Error creating customer:"],
      ["cleanupCustomer", (api: SubscriptionModule) => api.cleanupCustomer({} as any), "Error creating customer:"],
      ["getProduct", (api: SubscriptionModule) => api.getProduct("p"), "Error fetching product:"],
      ["getProducts", (api: SubscriptionModule) => api.getProducts(), "Error fetching product:"],
      ["getSubscriptionDetails", (api: SubscriptionModule) => api.getSubscriptionDetails("s"), "Error fetching subscription details:"],
      ["getInvoices", (api: SubscriptionModule) => api.getInvoices("s"), "Error fetching invoices:"],
      ["getCustomerPortalSession", (api: SubscriptionModule) => api.getCustomerPortalSession("c"), "Error fetching invoices:"],
    ])("%s", async (_name, call, logged) => {
      const failure = new Error("boom");
      harness.fail(failure);
      await expect(call(harness.api)).rejects.toBe(failure);
      expect(consoleError).toHaveBeenCalledWith(logged, failure);
    });
  });
});
