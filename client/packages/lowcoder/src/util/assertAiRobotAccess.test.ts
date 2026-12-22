import { ReduxActionTypes } from "constants/reduxActionConstants";
import { SubscriptionProductsEnum } from "constants/subscriptionConstants";
import StoreRegistry from "redux/store/storeRegistry";
import { createTestStore, PreloadedState } from "test/pageHarness.test.helpers";
import { registerRestorer } from "test/teardown.test.helpers";
import { assertAiRobotAccess } from "util/assertAiRobotAccess";

const ACCESS_REQUIRED = "An active AI Robot subscription is required to use Lowcoder Automator.";
const DEPLOYMENT_ID = "deploy-1";
const ORG_ID = "org-1";
const OTHER_ORG_ID = "org-2";

const activeSubscription = { product: SubscriptionProductsEnum.AIROBOT, status: "active", hostId: DEPLOYMENT_ID, orgId: ORG_ID };

function registerStore(options: { role?: string; subscriptions?: unknown[] | null; deploymentId?: string } = {}) {
  const { role = "admin", subscriptions = [activeSubscription], deploymentId = DEPLOYMENT_ID } = options;
  const preloadedState = {
    ui: {
      users: { user: { isAnonymous: false, currentOrgId: ORG_ID, orgDev: false, orgRoleMap: new Map([[ORG_ID, role]]) } },
      config: { deploymentId },
    },
  } as unknown as PreloadedState;
  const { store } = createTestStore({ preloadedState, register: true });
  if (subscriptions !== null) {
    store.dispatch({ type: ReduxActionTypes.FETCH_SUBSCRIPTIONS_SUCCESS, payload: subscriptions });
  }
  return store;
}

describe("assertAiRobotAccess", () => {
  it("returns the current workspace id when the workspace has an active AI Robot subscription", () => {
    registerStore();
    expect(assertAiRobotAccess()).toBe(ORG_ID);
  });

  it("returns it when the expected workspace is the current one", () => {
    registerStore();
    expect(assertAiRobotAccess(ORG_ID)).toBe(ORG_ID);
  });

  it("throws when the user switched to another workspace than the expected one", () => {
    registerStore();
    expect(() => assertAiRobotAccess(OTHER_ORG_ID)).toThrow(ACCESS_REQUIRED);
  });

  it("throws when there is no store at all", () => {
    registerStore();
    const previous = StoreRegistry.getStore();
    StoreRegistry.registerStore(undefined as any);
    registerRestorer(() => StoreRegistry.registerStore(previous));
    expect(() => assertAiRobotAccess()).toThrow(ACCESS_REQUIRED);
  });

  it("throws without a subscription for the workspace", () => {
    registerStore({ subscriptions: [] });
    expect(() => assertAiRobotAccess()).toThrow(ACCESS_REQUIRED);
  });

  it("throws for a subscription of another host or a cancelled one", () => {
    registerStore({ subscriptions: [{ ...activeSubscription, hostId: "other-host" }, { ...activeSubscription, status: "canceled" }] });
    expect(() => assertAiRobotAccess()).toThrow(ACCESS_REQUIRED);
  });

  it("throws while the subscriptions have not been loaded", () => {
    registerStore({ subscriptions: null });
    expect(() => assertAiRobotAccess()).toThrow(ACCESS_REQUIRED);
  });

  it("throws for a member who may not edit, even with a subscription", () => {
    registerStore({ role: "member" });
    expect(() => assertAiRobotAccess()).toThrow(ACCESS_REQUIRED);
  });

  it("throws as an Error, so callers can show its message", () => {
    registerStore({ subscriptions: [] });
    expect(() => assertAiRobotAccess()).toThrow(Error);
  });
});
