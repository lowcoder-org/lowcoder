import { ReduxActionErrorTypes, ReduxActionTypes } from "constants/reduxActionConstants";
import { SubscriptionProductsEnum } from "@lowcoder-ee/constants/subscriptionConstants";
import { defaultUser } from "constants/userConstants";
import { initialAppState } from "test/pageHarness.test.helpers";
import { reduceAll } from "redux/reduxTestHarness.test.helpers";
import {
  checkSubscriptionsLoading,
  getAiRobotAccess,
  getFetchSubscriptionsFinished,
  getSubscriptions,
  getSubscriptionsError,
} from "./subscriptionSelectors";

const HOST = "host-1";
const ORG = "org-1";
const subscription = (overrides: object = {}) => ({ id: "s1", product: SubscriptionProductsEnum.AIROBOT, status: "active", hostId: HOST, orgId: ORG, ...overrides });
const userIn = (role: string | undefined, extra: object = {}) => ({
  ...defaultUser,
  id: "u1",
  isAnonymous: false,
  currentOrgId: ORG,
  orgRoleMap: new Map(role ? [[ORG, role]] : []),
  ...extra,
});
/** A state of a user with `role`, the deployment HOST and the given subscriptions already fetched. */
const accessState = (user: object, subscriptions: object[] = [subscription()]) =>
  reduceAll(
    [{ type: ReduxActionTypes.FETCH_SUBSCRIPTIONS_SUCCESS, payload: subscriptions }],
    initialAppState({ ui: { users: { user: user as any }, config: { deploymentId: HOST } } })
  );

describe("the plain selectors", () => {
  test("on the initial state the list is empty, nothing loads, nothing is finished and there is no error", () => {
    const state = initialAppState();

    expect(getSubscriptions(state)).toEqual([]);
    expect(checkSubscriptionsLoading(state)).toBe(false);
    expect(getFetchSubscriptionsFinished(state)).toBe(false);
    expect(getSubscriptionsError(state)).toBeUndefined();
  });

  test("they follow the fetch, its success and its error", () => {
    const loading = reduceAll([{ type: ReduxActionTypes.FETCH_SUBSCRIPTIONS_INIT }]);
    const done = reduceAll([{ type: ReduxActionTypes.FETCH_SUBSCRIPTIONS_SUCCESS, payload: [subscription()] }], loading);
    const failed = reduceAll([{ type: ReduxActionErrorTypes.FETCH_SUBSCRIPTIONS_ERROR, payload: "down" }], loading);

    expect(checkSubscriptionsLoading(loading)).toBe(true);
    expect(getSubscriptions(done)).toHaveLength(1);
    expect(getFetchSubscriptionsFinished(done)).toBe(true);
    expect(getSubscriptionsError(failed)).toBe("down");
  });
});

describe("getAiRobotAccess", () => {
  test.each([["admin"], ["super_admin"]])("an organization %s with an active robot subscription of this host and organization has access", (role) => {
    expect(getAiRobotAccess(accessState(userIn(role)))).toBe(true);
  });

  test("a developer member has access as well", () => {
    expect(getAiRobotAccess(accessState(userIn("member", { orgDev: true })))).toBe(true);
  });

  test("a plain member has none", () => {
    expect(getAiRobotAccess(accessState(userIn("member")))).toBe(false);
  });

  test("a user without any role in the organization has none", () => {
    expect(getAiRobotAccess(accessState(userIn(undefined)))).toBe(false);
  });

  test("an anonymous visitor has none even with an admin role entry", () => {
    expect(getAiRobotAccess(accessState(userIn("admin", { isAnonymous: true })))).toBe(false);
  });

  test.each([
    ["another product", subscription({ product: SubscriptionProductsEnum.SUPPORT })],
    ["a subscription that is not active", subscription({ status: "canceled" })],
    ["another host", subscription({ hostId: "other-host" })],
    ["another organization", subscription({ orgId: "other-org" })],
  ])("%s gives no access", (_name, entry) => {
    expect(getAiRobotAccess(accessState(userIn("admin"), [entry]))).toBe(false);
  });

  describe("a qualifying subscription is not enough while the fetch state denies it", () => {
    // the same qualifying subscription is in the store in every case; only one flag differs from the granting state
    const granting = () => accessState(userIn("admin"));
    const withSubscriptions = (flags: { loaded?: boolean; loading?: boolean; error?: string }) => {
      const base = granting();
      return {
        ...base,
        ui: {
          ...base.ui,
          subscriptions: {
            ...base.ui.subscriptions,
            loadingStates: {
              fetchingSubscriptions: flags.loading ?? base.ui.subscriptions.loadingStates.fetchingSubscriptions,
              fetchSubscriptionsFinished: flags.loaded ?? base.ui.subscriptions.loadingStates.fetchSubscriptionsFinished,
            },
            error: flags.error,
          },
        },
      };
    };

    test("the granting fixture keeps a qualifying subscription, loaded, not loading and without an error", () => {
      const state = granting();

      expect(getSubscriptions(state)).toHaveLength(1);
      expect(getFetchSubscriptionsFinished(state)).toBe(true);
      expect(checkSubscriptionsLoading(state)).toBe(false);
      expect(getSubscriptionsError(state)).toBeUndefined();
      expect(getAiRobotAccess(state)).toBe(true);
    });

    test("not loaded gives no access", () => {
      expect(getAiRobotAccess(withSubscriptions({ loaded: false }))).toBe(false);
    });

    test("a loading refetch gives no access although the earlier fetch finished", () => {
      const state = withSubscriptions({ loading: true });

      expect(getFetchSubscriptionsFinished(state)).toBe(true);
      expect(getAiRobotAccess(state)).toBe(false);
    });

    test("an error gives no access although the earlier fetch finished and the list is kept", () => {
      const state = withSubscriptions({ error: "down" });

      expect(getSubscriptions(state)).toHaveLength(1);
      expect(getAiRobotAccess(state)).toBe(false);
    });
  });

  test("without a deployment id there is no access", () => {
    const state = reduceAll(
      [{ type: ReduxActionTypes.FETCH_SUBSCRIPTIONS_SUCCESS, payload: [subscription({ hostId: "" })] }],
      initialAppState({ ui: { users: { user: userIn("admin") as any } } })
    );

    expect(getAiRobotAccess(state)).toBe(false);
  });
});
