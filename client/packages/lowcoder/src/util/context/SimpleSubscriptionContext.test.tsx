import { act, renderHook } from "@testing-library/react";
import { ReactNode } from "react";
import { Provider } from "react-redux";
import { ReduxActionTypes } from "constants/reduxActionConstants";
import { createTestStore, PreloadedState } from "test/pageHarness.test.helpers";
import { SimpleSubscriptionContextProvider, useSimpleSubscriptionContext } from "util/context/SimpleSubscriptionContext";
import * as subscriptionApi from "api/subscriptionApi";

jest.mock("api/subscriptionApi", () => ({
  searchCustomer: jest.fn(),
  createCustomer: jest.fn(),
  getProducts: jest.fn(),
  createCheckoutLink: jest.fn(),
}));

const api = subscriptionApi as jest.Mocked<typeof subscriptionApi>;

const DEPLOYMENT_ID = "deploy-1";
const ORG_ID = "org-1";
const OTHER_ORG_ID = "org-2";
const USER_ID = "user-1";
const EMAIL = "ann@example.com";
const DOMAIN = "http://localhost";
const PRODUCTS = [{ id: "prod_1" }, { id: "prod_2" }];

const customer = (id: string, orgId = ORG_ID) =>
  ({ id, metadata: { lowcoder_hostId: DEPLOYMENT_ID, lowcoder_orgId: orgId, lowcoder_userId: USER_ID } }) as any;

function userState(overrides: Record<string, unknown> = {}) {
  return {
    id: USER_ID,
    username: "ann",
    isAnonymous: false,
    currentOrgId: ORG_ID,
    orgs: [{ id: ORG_ID, name: "Acme" }, { id: OTHER_ORG_ID, name: "Other" }],
    orgRoleMap: new Map([[ORG_ID, "admin"], [OTHER_ORG_ID, "member"]]),
    ...overrides,
  };
}

function setup(options: { user?: Record<string, unknown>; deploymentId?: string } = {}) {
  const preloadedState = {
    ui: {
      users: { user: userState(options.user), currentUser: { email: EMAIL } },
      config: { deploymentId: options.deploymentId ?? DEPLOYMENT_ID },
    },
  } as unknown as PreloadedState;
  const { store } = createTestStore({ preloadedState });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <Provider store={store}>
      <SimpleSubscriptionContextProvider>{children}</SimpleSubscriptionContextProvider>
    </Provider>
  );
  const hook = renderHook(() => useSimpleSubscriptionContext(), { wrapper });
  const switchUser = (user: Record<string, unknown>) =>
    act(() => {
      store.dispatch({ type: ReduxActionTypes.FETCH_USER_DETAILS_SUCCESS, payload: { ...userState(), ...user } });
    });
  return { store, switchUser, ...hook };
}

const settle = () => act(async () => undefined);

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

beforeEach(() => {
  api.getProducts.mockResolvedValue(PRODUCTS);
  api.searchCustomer.mockResolvedValue(customer("cus_existing"));
  api.createCustomer.mockResolvedValue(customer("cus_new"));
  jest.spyOn(console, "error").mockImplementation(() => undefined);
});

describe("default context (no provider)", () => {
  it("is empty, a member, and not loaded", () => {
    const { result } = renderHook(() => useSimpleSubscriptionContext());
    expect(result.current).toMatchObject({
      products: [],
      productsLoaded: false,
      subscriptionProducts: [],
      customer: undefined,
      isCreatingCustomer: false,
      isCustomerInitializationComplete: false,
      customerDataError: false,
      subscriptionDataLoaded: false,
      admin: "member",
      subscriptions: [],
    });
  });
});

describe("products", () => {
  it("loads the product list once for a signed-in user and marks it loaded", async () => {
    const { result } = setup();
    expect(result.current.productsLoaded).toBe(false);
    await settle();
    expect(api.getProducts).toHaveBeenCalledTimes(1);
    expect(result.current.subscriptionProducts).toEqual(PRODUCTS);
    expect(result.current.productsLoaded).toBe(true);
    expect(result.current.subscriptionProductsLoading).toBe(false);
  });

  it("does not load products for an anonymous visitor", async () => {
    const { result } = setup({ user: { isAnonymous: true } });
    await settle();
    expect(api.getProducts).not.toHaveBeenCalled();
    expect(result.current.productsLoaded).toBe(false);
  });

  it("reports loaded with an empty list when the request fails, and logs it", async () => {
    const error = new Error("stripe down");
    api.getProducts.mockRejectedValue(error);
    const { result } = setup();
    await settle();
    expect(result.current.productsLoaded).toBe(true);
    expect(result.current.subscriptionProducts).toEqual([]);
    expect(console.error).toHaveBeenCalledWith("Failed to fetch products:", error);
  });

  it("does not fetch again when the user changes after the products loaded", async () => {
    const { switchUser } = setup();
    await settle();
    switchUser({ currentOrgId: OTHER_ORG_ID });
    await settle();
    expect(api.getProducts).toHaveBeenCalledTimes(1);
  });
});

describe("workspace role", () => {
  it("is admin for the current workspace when the role map says so", async () => {
    const { result } = setup();
    await settle();
    expect(result.current.admin).toBe("admin");
  });

  it("is member for another role and for a workspace without an entry", async () => {
    const { result, switchUser } = setup();
    await settle();
    switchUser({ currentOrgId: OTHER_ORG_ID });
    await settle();
    expect(result.current.admin).toBe("member");
    switchUser({ currentOrgId: "unknown-org" });
    await settle();
    expect(result.current.admin).toBe("member");
  });
});

describe("customer", () => {
  it("uses the customer the search finds and does not create one", async () => {
    const { result } = setup();
    await settle();
    expect(api.searchCustomer).toHaveBeenCalledWith({ hostId: DEPLOYMENT_ID, orgId: ORG_ID, userId: USER_ID });
    expect(api.createCustomer).not.toHaveBeenCalled();
    expect(result.current.customer?.id).toBe("cus_existing");
    expect(result.current.isCreatingCustomer).toBe(false);
    expect(result.current.isCustomerInitializationComplete).toBe(true);
    expect(result.current.customerDataError).toBe(false);
  });

  it("shows the customer as being prepared until the lookup is done", async () => {
    const pending = deferred<any>();
    api.searchCustomer.mockReturnValue(pending.promise);
    const { result } = setup();
    await settle();
    expect(result.current.isCreatingCustomer).toBe(true);
    expect(result.current.isCustomerInitializationComplete).toBe(false);
    expect(result.current.customer).toBeUndefined();
    pending.resolve(customer("cus_late"));
    await settle();
    expect(result.current.isCreatingCustomer).toBe(false);
    expect(result.current.isCustomerInitializationComplete).toBe(true);
  });

  it("creates a customer from the user and workspace when none exists", async () => {
    api.searchCustomer.mockResolvedValue(null as any);
    const { result } = setup();
    await settle();
    expect(api.createCustomer).toHaveBeenCalledWith({
      hostname: DOMAIN,
      hostId: DEPLOYMENT_ID,
      email: EMAIL,
      orgId: ORG_ID,
      userId: USER_ID,
      userName: "ann",
      type: "admin",
      companyName: "Acme",
    });
    expect(result.current.customer?.id).toBe("cus_new");
  });

  it("creates a member customer for a non-admin and falls back to 'Unknown' without an organization name", async () => {
    api.searchCustomer.mockResolvedValue(null as any);
    setup({ user: { currentOrgId: "ghost-org", orgRoleMap: new Map([["ghost-org", "member"]]) } });
    await settle();
    expect(api.createCustomer).toHaveBeenCalledWith(expect.objectContaining({ type: "member", companyName: "Unknown", orgId: "ghost-org" }));
  });

  it("flags an error, logs nothing extra, and leaves no customer when the lookup fails", async () => {
    api.searchCustomer.mockRejectedValue(new Error("search failed"));
    const { result } = setup();
    await settle();
    expect(result.current.customerDataError).toBe(true);
    expect(result.current.customer).toBeUndefined();
    expect(result.current.isCreatingCustomer).toBe(false);
    expect(result.current.isCustomerInitializationComplete).toBe(false);
  });

  it("flags an error when creating the customer fails", async () => {
    api.searchCustomer.mockResolvedValue(null as any);
    api.createCustomer.mockRejectedValue(new Error("create failed"));
    const { result } = setup();
    await settle();
    expect(result.current.customerDataError).toBe(true);
    expect(result.current.customer).toBeUndefined();
  });

  it.each([
    ["no deployment id", { deploymentId: "" }, {}],
    ["no organization", {}, { currentOrgId: "" }],
    ["no user id", {}, { id: "" }],
    ["an anonymous user", {}, { isAnonymous: true }],
  ])("does not look a customer up with %s", async (_label, options, user) => {
    const { result } = setup({ ...options, user });
    await settle();
    expect(api.searchCustomer).not.toHaveBeenCalled();
    expect(result.current.customer).toBeUndefined();
    expect(result.current.isCreatingCustomer).toBe(false);
  });

  it("looks the customer up again for another workspace and drops the old one meanwhile", async () => {
    const { result, switchUser } = setup();
    await settle();
    expect(result.current.customer?.id).toBe("cus_existing");
    const pending = deferred<any>();
    api.searchCustomer.mockReturnValue(pending.promise);
    switchUser({ currentOrgId: OTHER_ORG_ID });
    await settle();
    expect(api.searchCustomer).toHaveBeenLastCalledWith({ hostId: DEPLOYMENT_ID, orgId: OTHER_ORG_ID, userId: USER_ID });
    expect(result.current.customer).toBeUndefined();
    pending.resolve(customer("cus_other", OTHER_ORG_ID));
    await settle();
    expect(result.current.customer?.id).toBe("cus_other");
  });

  it("ignores the answer of a lookup for a workspace the user has left", async () => {
    const first = deferred<any>();
    api.searchCustomer.mockReturnValueOnce(first.promise).mockResolvedValue(customer("cus_other", OTHER_ORG_ID));
    const { result, switchUser } = setup();
    await settle();
    switchUser({ currentOrgId: OTHER_ORG_ID });
    await settle();
    expect(result.current.customer?.id).toBe("cus_other");
    first.resolve(customer("cus_stale"));
    await settle();
    expect(result.current.customer?.id).toBe("cus_other"); // the stale answer did not overwrite it
    expect(result.current.isCreatingCustomer).toBe(false);
  });

  it("ignores a failure of a lookup for a workspace the user has left", async () => {
    const first = deferred<any>();
    api.searchCustomer.mockReturnValueOnce(first.promise).mockResolvedValue(customer("cus_other", OTHER_ORG_ID));
    const { result, switchUser } = setup();
    await settle();
    switchUser({ currentOrgId: OTHER_ORG_ID });
    await settle();
    first.reject(new Error("too late"));
    await settle();
    expect(result.current.customerDataError).toBe(false);
    expect(result.current.customer?.id).toBe("cus_other");
  });

  it("does not create a customer when the lookup was cancelled before it answered with none", async () => {
    const first = deferred<any>();
    api.searchCustomer.mockReturnValueOnce(first.promise).mockResolvedValue(customer("cus_other", OTHER_ORG_ID));
    const { switchUser } = setup();
    await settle();
    switchUser({ currentOrgId: OTHER_ORG_ID });
    await settle();
    first.resolve(null);
    await settle();
    expect(api.createCustomer).not.toHaveBeenCalled();
  });

  it("clears the error flag when the workspace changes", async () => {
    api.searchCustomer.mockRejectedValueOnce(new Error("first fails"));
    const { result, switchUser } = setup();
    await settle();
    expect(result.current.customerDataError).toBe(true);
    switchUser({ currentOrgId: OTHER_ORG_ID });
    await settle();
    expect(result.current.customerDataError).toBe(false);
    expect(result.current.customer?.id).toBe("cus_existing");
  });
});

describe("pass-through of the subscription state", () => {
  it("exposes the subscriptions and the loading flags of the store", async () => {
    const { result, store } = setup();
    await settle();
    expect(result.current.subscriptionDataLoaded).toBe(false);
    expect(result.current.subscriptions).toEqual([]);
    act(() => {
      store.dispatch({ type: ReduxActionTypes.FETCH_SUBSCRIPTIONS_SUCCESS, payload: [{ id: "sub_1" }] });
    });
    expect(result.current.subscriptionDataLoaded).toBe(true);
    expect(result.current.subscriptions).toEqual([{ id: "sub_1" }]);
  });
});
