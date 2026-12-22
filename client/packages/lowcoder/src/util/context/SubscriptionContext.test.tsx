import { act, renderHook } from "@testing-library/react";
import { ReactNode } from "react";
import { Provider } from "react-redux";
import { InitSubscriptionProducts } from "constants/subscriptionConstants";
import { ReduxActionErrorTypes, ReduxActionTypes } from "constants/reduxActionConstants";
import { createTestStore, PreloadedState } from "test/pageHarness.test.helpers";
import { SimpleSubscriptionContextProvider } from "util/context/SimpleSubscriptionContext";
import { SubscriptionContextProvider, useSubscriptionContext } from "util/context/SubscriptionContext";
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
const USER_ID = "user-1";
const ADMIN_USER_COUNT = 7;
const SUPPORT = InitSubscriptionProducts[0];
const AIROBOT = InitSubscriptionProducts[1];
const OUTER_PRODUCTS = [{ id: "prod_1" }];

const stripeCustomer = (metadata: Partial<Record<string, string>> = {}) =>
  ({
    id: "cus_1",
    metadata: { lowcoder_hostId: DEPLOYMENT_ID, lowcoder_orgId: ORG_ID, lowcoder_userId: USER_ID, ...metadata },
  }) as any;

const activeSubscription = (product: string, overrides: Record<string, unknown> = {}) => ({
  id: `sub_${product}`,
  product,
  status: "active",
  hostId: DEPLOYMENT_ID,
  orgId: ORG_ID,
  ...overrides,
});

function setup(
  options: {
    role?: string;
    subscriptions?: unknown[] | null; // null: subscriptions never finished loading
    subscriptionsError?: string;
    userCount?: number | null; // null: stats never arrived
    customerMetadata?: Partial<Record<string, string>>;
    checkout?: "empty" | "reject" | "failSecond"; // what the checkout service answers instead of a link
  } = {}
) {
  const { role = "admin", subscriptions = [], subscriptionsError, userCount = ADMIN_USER_COUNT, customerMetadata } = options;
  const preloadedState = {
    ui: {
      users: {
        user: {
          id: USER_ID,
          username: "ann",
          isAnonymous: false,
          currentOrgId: ORG_ID,
          orgs: [{ id: ORG_ID, name: "Acme" }],
          orgRoleMap: new Map([[ORG_ID, role]]),
        },
        currentUser: { email: "ann@example.com" },
      },
      config: { deploymentId: DEPLOYMENT_ID },
    },
  } as unknown as PreloadedState;
  const { store } = createTestStore({ preloadedState });
  api.getProducts.mockResolvedValue(OUTER_PRODUCTS);
  api.searchCustomer.mockResolvedValue(stripeCustomer(customerMetadata));
  api.createCheckoutLink.mockImplementation(async (_customer, priceId, quantity) => ({
    id: `checkout_${priceId}`,
    url: `https://pay.example/${priceId}?qty=${quantity}`,
  }));
  if (options.checkout === "empty") {
    api.createCheckoutLink.mockResolvedValue(null);
  } else if (options.checkout === "failSecond") {
    api.createCheckoutLink
      .mockResolvedValueOnce({ id: "checkout_first", url: "https://pay.example/first" })
      .mockRejectedValueOnce(new Error("second refused"));
  } else if (options.checkout === "reject") {
    api.createCheckoutLink.mockRejectedValue(new Error("stripe refused"));
  }
  if (subscriptions !== null) {
    store.dispatch({ type: ReduxActionTypes.FETCH_SUBSCRIPTIONS_SUCCESS, payload: subscriptions });
  }
  if (subscriptionsError) {
    store.dispatch({ type: ReduxActionErrorTypes.FETCH_SUBSCRIPTIONS_ERROR, payload: subscriptionsError });
  }
  if (userCount !== null) {
    store.dispatch({
      type: ReduxActionTypes.FETCH_ORG_GROUPS_SUCCESS,
      payload: { orgGroups: [], orgUserStats: { totalAdminsAndDevelopers: userCount } },
    });
  }
  const wrapper = ({ children }: { children: ReactNode }) => (
    <Provider store={store}>
      <SimpleSubscriptionContextProvider>
        <SubscriptionContextProvider>{children}</SubscriptionContextProvider>
      </SimpleSubscriptionContextProvider>
    </Provider>
  );
  const hook = renderHook(() => useSubscriptionContext(), { wrapper });
  return { store, ...hook };
}

const settle = () => act(async () => undefined);

beforeEach(() => {
  jest.spyOn(console, "error").mockImplementation(() => undefined);
});

describe("default context (no provider)", () => {
  it("is empty and a member, with nothing loaded", () => {
    const { result } = renderHook(() => useSubscriptionContext());
    expect(result.current).toMatchObject({
      products: [],
      subscriptionProducts: [],
      customer: undefined,
      isCreatingCustomer: false,
      customerDataError: false,
      checkoutLinkDataError: false,
      subscriptionDataLoaded: false,
      checkoutLinkDataLoaded: false,
      subscriptionProductsLoading: false,
      subscriptions: [],
      admin: "member",
    });
  });
});

describe("values taken over from the outer context", () => {
  it("takes the customer and the product list the outer provider loaded", async () => {
    const { result } = setup();
    await settle();
    expect(result.current.customer?.id).toBe("cus_1");
    expect(result.current.subscriptionProducts).toEqual(OUTER_PRODUCTS);
  });

  it("is an admin or a member according to the workspace role", async () => {
    expect((setup({ role: "admin" }).result.current.admin)).toBe("admin");
    expect((setup({ role: "member" }).result.current.admin)).toBe("member");
  });

  it("exposes the subscriptions and the loaded flag from the store", async () => {
    const { result } = setup({ subscriptions: [activeSubscription("other")] });
    await settle();
    expect(result.current.subscriptionDataLoaded).toBe(true);
    expect(result.current.subscriptions).toEqual([activeSubscription("other")]);
    expect(result.current.subscriptionDataError).toBeUndefined();
  });

  it("exposes the subscription error of the store", async () => {
    const { result } = setup({ subscriptionsError: "subscriptions unavailable" });
    await settle();
    expect(result.current.subscriptionDataError).toBe("subscriptions unavailable");
  });
});

describe("checkout links", () => {
  it("starts from the unprepared product list", () => {
    const { result } = setup();
    expect(result.current.products).toEqual(InitSubscriptionProducts);
  });

  it("prepares a link per product for an admin, with the number of admins and developers as quantity", async () => {
    const { result } = setup();
    await settle();
    expect(api.createCheckoutLink).toHaveBeenCalledTimes(InitSubscriptionProducts.length);
    expect(api.createCheckoutLink).toHaveBeenCalledWith(expect.objectContaining({ id: "cus_1" }), SUPPORT.accessLink, ADMIN_USER_COUNT);
    expect(api.createCheckoutLink).toHaveBeenCalledWith(expect.objectContaining({ id: "cus_1" }), AIROBOT.accessLink, ADMIN_USER_COUNT);
    expect(result.current.products).toEqual([
      { ...SUPPORT, checkoutLink: `https://pay.example/${SUPPORT.accessLink}?qty=${ADMIN_USER_COUNT}`, checkoutLinkDataLoaded: true },
      { ...AIROBOT, checkoutLink: `https://pay.example/${AIROBOT.accessLink}?qty=${ADMIN_USER_COUNT}`, checkoutLinkDataLoaded: true },
    ]);
    expect(result.current.checkoutLinkDataError).toBe(false);
  });

  it("marks a product with an active subscription of this host and workspace and asks no link for it", async () => {
    const { result } = setup({ subscriptions: [activeSubscription(SUPPORT.product)] });
    await settle();
    expect(api.createCheckoutLink).toHaveBeenCalledTimes(1);
    expect(api.createCheckoutLink).toHaveBeenCalledWith(expect.anything(), AIROBOT.accessLink, ADMIN_USER_COUNT);
    expect(result.current.products[0]).toEqual({
      ...SUPPORT,
      activeSubscription: true,
      checkoutLinkDataLoaded: true,
      subscriptionId: `sub_${SUPPORT.product}`,
    });
    expect(result.current.products[1].activeSubscription).toBe(false);
  });

  it.each([
    ["a cancelled subscription", { status: "canceled" }],
    ["a subscription of another host", { hostId: "other-host" }],
    ["a subscription of another workspace", { orgId: "other-org" }],
  ])("does not treat %s as active", async (_label, overrides) => {
    const { result } = setup({ subscriptions: [activeSubscription(SUPPORT.product, overrides)] });
    await settle();
    expect(api.createCheckoutLink).toHaveBeenCalledTimes(InitSubscriptionProducts.length);
    expect(result.current.products[0].activeSubscription).toBe(false);
    expect(result.current.products[0].checkoutLinkDataLoaded).toBe(true);
  });

  it("a member gets no link for workspace products, which stay as they were", async () => {
    const { result } = setup({ role: "member" });
    await settle();
    expect(api.createCheckoutLink).not.toHaveBeenCalled();
    expect(result.current.products).toEqual(InitSubscriptionProducts);
  });

  it("a member still sees an active subscription", async () => {
    const { result } = setup({ role: "member", subscriptions: [activeSubscription(AIROBOT.product)] });
    await settle();
    expect(result.current.products[1].activeSubscription).toBe(true);
    expect(result.current.products[1].subscriptionId).toBe(`sub_${AIROBOT.product}`);
    expect(result.current.products[0]).toEqual(SUPPORT);
  });

  it("an empty checkout answer gives an empty link, still marked as loaded", async () => {
    const { result } = setup({ checkout: "empty" });
    await settle();
    expect(result.current.products).toEqual(InitSubscriptionProducts.map((product) => ({ ...product, checkoutLink: "", checkoutLinkDataLoaded: true })));
    expect(result.current.checkoutLinkDataError).toBe(false);
  });

  it("sets the error flag and keeps the unprepared products when a link cannot be created", async () => {
    const { result } = setup({ checkout: "reject" });
    await settle();
    expect(result.current.checkoutLinkDataError).toBe(true);
    expect(result.current.products).toEqual(InitSubscriptionProducts);
  });

  it("one failing link discards the whole batch, including the link that was created", async () => {
    const { result } = setup({ checkout: "failSecond" });
    await settle();
    expect(api.createCheckoutLink).toHaveBeenCalledTimes(2);
    expect(result.current.checkoutLinkDataError).toBe(true);
    expect(result.current.products).toEqual(InitSubscriptionProducts);
  });

  it.each([
    ["the customer belongs to another workspace", { customerMetadata: { lowcoder_orgId: "other-org" } }],
    ["the customer belongs to another host", { customerMetadata: { lowcoder_hostId: "other-host" } }],
    ["the customer belongs to another user", { customerMetadata: { lowcoder_userId: "other-user" } }],
    ["the subscriptions are not loaded", { subscriptions: null }],
    ["the subscriptions failed to load", { subscriptionsError: "boom" }],
    ["the workspace has no counted users yet", { userCount: null }],
    ["the user count is zero", { userCount: 0 }],
  ])("asks for no link while %s", async (_label, options) => {
    const { result } = setup(options as any);
    await settle();
    expect(api.createCheckoutLink).not.toHaveBeenCalled();
    expect(result.current.products).toEqual(InitSubscriptionProducts);
  });
});
