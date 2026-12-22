import { ReduxActionErrorTypes, ReduxActionTypes } from "constants/reduxActionConstants";
import subscriptionReducer, { SubscriptionsReduxState } from "./subscriptionReducer";

const initial = () => subscriptionReducer(undefined, { type: "@@init" } as any) as SubscriptionsReduxState;
const reduce = (state: SubscriptionsReduxState, type: string, payload?: unknown) => subscriptionReducer(state, { type, payload } as any) as SubscriptionsReduxState;
const subscription = { id: "s1", product: "p", status: "active", hostId: "h", orgId: "o" } as any;

test("starts empty and unfinished, and an unknown action returns the same state", () => {
  const state = initial();

  expect(state).toEqual({ subscriptions: [], loadingStates: { fetchingSubscriptions: false, fetchSubscriptionsFinished: false }, error: undefined });
  expect(reduce(state, ReduxActionTypes.FETCH_USER_INIT)).toBe(state);
});

test("a new fetch empties the list, forgets the error and marks the fetch as running", () => {
  const stale = { subscriptions: [subscription], loadingStates: { fetchingSubscriptions: false, fetchSubscriptionsFinished: true }, error: "old" };

  const next = reduce(stale, ReduxActionTypes.FETCH_SUBSCRIPTIONS_INIT);

  expect(next).toEqual({ subscriptions: [], loadingStates: { fetchingSubscriptions: true, fetchSubscriptionsFinished: false }, error: undefined });
});

test("the success stores the list and finishes without an error", () => {
  const running = reduce({ ...initial(), error: "old" }, ReduxActionTypes.FETCH_SUBSCRIPTIONS_INIT);

  const done = reduce(running, ReduxActionTypes.FETCH_SUBSCRIPTIONS_SUCCESS, [subscription]);

  expect(done).toEqual({ subscriptions: [subscription], loadingStates: { fetchingSubscriptions: false, fetchSubscriptionsFinished: true }, error: undefined });
});

test("the error finishes with the message and keeps the list empty", () => {
  const running = reduce(initial(), ReduxActionTypes.FETCH_SUBSCRIPTIONS_INIT);

  const failed = reduce(running, ReduxActionErrorTypes.FETCH_SUBSCRIPTIONS_ERROR, "service down");

  expect(failed).toEqual({ subscriptions: [], loadingStates: { fetchingSubscriptions: false, fetchSubscriptionsFinished: true }, error: "service down" });
});
