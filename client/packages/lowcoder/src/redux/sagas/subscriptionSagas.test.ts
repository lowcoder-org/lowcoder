import { calculateFlowCode } from "api/apiUtils";
import { loadSecureFlowModule, SecureFlowHarness } from "api/secureFlow.test.helpers";
import { ReduxActionTypes } from "constants/reduxActionConstants";
import { defaultUser } from "constants/userConstants";
import { fetchSubscriptionsAction } from "redux/reduxActions/subscriptionActions";
import { checkSubscriptionsLoading, getFetchSubscriptionsFinished, getSubscriptions, getSubscriptionsError } from "redux/selectors/subscriptionSelectors";
import { createTestStore } from "test/pageHarness.test.helpers";
import { registerRestorer } from "test/teardown.test.helpers";
import { until } from "redux/reduxTestHarness.test.helpers";

type SubscriptionSagas = typeof import("./subscriptionSagas");

// The one request of this saga goes to an external service through the private axios instance of api/subscriptionApi.ts. The
// saga module is loaded together with that api module in one isolated registry whose `axios.create` hands out a fake
// instance (api/secureFlow.test.helpers.ts), so the real saga, the real `searchCustomersSubscriptions` and the real
// `secureRequest` run and the test controls the transport. The store and the selectors come from the normal registry; the
// saga talks to them only through plain actions and state, which both registries share in shape.
let harness: SecureFlowHarness<SubscriptionSagas>;
beforeEach(() => {
  for (const method of ["error", "warn"] as const) {
    const spy = jest.spyOn(console, method).mockImplementation(() => undefined);
    registerRestorer(() => spy.mockRestore());
  }
  harness = loadSecureFlowModule<SubscriptionSagas>("redux/sagas/subscriptionSagas");
});

const ORG_ID = "org-1";
const USER_ID = "user-1";
const DEPLOYMENT_ID = "host-1";
const CUSTOMER = { hostId: DEPLOYMENT_ID, orgId: ORG_ID, userId: USER_ID };
const subscription = { id: "sub-1", product: "x", status: "active", hostId: DEPLOYMENT_ID, orgId: ORG_ID };
const preloaded = {
  ui: { users: { user: { ...defaultUser, id: USER_ID, currentOrgId: ORG_ID } }, config: { deploymentId: DEPLOYMENT_ID } },
};

describe("fetching the subscriptions", () => {
  test("sends the customer built from the deployment, the organization and the user to the flow service, and stores the answer", async () => {
    harness.answer({ data: [{ success: true, data: [subscription] }] });
    const { store } = createTestStore({ sagas: [harness.api.default], preloadedState: preloaded as any });

    store.dispatch(fetchSubscriptionsAction());
    expect(checkSubscriptionsLoading(store.getState())).toBe(true);
    await until(() => getFetchSubscriptionsFinished(store.getState()));

    expect(harness.requests).toHaveLength(1);
    expect(harness.created).toHaveLength(1);
    expect(harness.created[0].baseURL).toBe("https://api-service.lowcoder.cloud/api/flow");
    expect(harness.requests[0].config.method).toBe("POST");
    expect(harness.requests[0].config.data).toEqual({
      path: "webhook/secure/search-customersubscriptions",
      data: CUSTOMER,
      method: "post",
      headers: { "Lowcoder-Token": calculateFlowCode(), "Content-Type": "application/json" },
    });
    expect(getSubscriptions(store.getState())).toEqual([subscription]);
    expect(checkSubscriptionsLoading(store.getState())).toBe(false);
    expect(getSubscriptionsError(store.getState())).toBeUndefined();
  });

  test("an answer without any entry is an empty list that still ends the fetch", async () => {
    harness.answer({ data: [] });
    const { store } = createTestStore({ sagas: [harness.api.default], preloadedState: preloaded as any });

    store.dispatch(fetchSubscriptionsAction());
    await until(() => getFetchSubscriptionsFinished(store.getState()));

    expect(getSubscriptions(store.getState())).toEqual([]);
    expect(getSubscriptionsError(store.getState())).toBeUndefined();
  });

  test("a failing transport is stored with the message of its Error", async () => {
    harness.fail(new Error("flow service down"));
    const { store } = createTestStore({ sagas: [harness.api.default], preloadedState: preloaded as any });

    store.dispatch(fetchSubscriptionsAction());
    await until(() => getFetchSubscriptionsFinished(store.getState()));

    expect(getSubscriptionsError(store.getState())).toBe("flow service down");
    expect(getSubscriptions(store.getState())).toEqual([]);
  });

  test("a rejection that is not an Error is stored as an unknown error", async () => {
    harness.fail("boom");
    const { store } = createTestStore({ sagas: [harness.api.default], preloadedState: preloaded as any });

    store.dispatch(fetchSubscriptionsAction());
    await until(() => getFetchSubscriptionsFinished(store.getState()));

    expect(getSubscriptionsError(store.getState())).toBe("An unknown error occurred");
  });

  test("the watcher alone is enough to serve the init action", async () => {
    harness.answer({ data: [] });
    const { store } = createTestStore({ sagas: [harness.api.watchFetchSubscriptions], preloadedState: preloaded as any });

    store.dispatch({ type: ReduxActionTypes.FETCH_SUBSCRIPTIONS_INIT });
    await until(() => getFetchSubscriptionsFinished(store.getState()));

    expect(harness.requests).toHaveLength(1);
  });
});
