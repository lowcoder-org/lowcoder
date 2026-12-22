import { act, renderHook } from "@testing-library/react";
import { Provider } from "react-redux";
import { ReactNode } from "react";
import { ReduxActionTypes } from "constants/reduxActionConstants";
import { createTestStore, PreloadedState } from "test/pageHarness.test.helpers";
import { useCurrentUser } from "util/currentUser";

describe("useCurrentUser", () => {
  it("merges the current user with the password flag of the signed-in user", () => {
    const preloadedState = {
      ui: {
        users: {
          user: { hasPassword: true },
          currentUser: { id: "u1", name: "Ann", email: "ann@example.com" },
        },
      },
    } as unknown as PreloadedState;
    const { store } = createTestStore({ preloadedState });
    const wrapper = ({ children }: { children: ReactNode }) => <Provider store={store}>{children}</Provider>;
    const { result } = renderHook(() => useCurrentUser(), { wrapper });
    expect(result.current).toMatchObject({ id: "u1", name: "Ann", email: "ann@example.com", hasPassword: true });
    act(() => {
      store.dispatch({ type: ReduxActionTypes.FETCH_USER_DETAILS_SUCCESS, payload: { hasPassword: false } });
    });
    expect(result.current.hasPassword).toBe(false);
    expect(result.current.id).toBe("u1");
  });
});
