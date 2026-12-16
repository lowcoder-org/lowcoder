import { renderHook } from "@testing-library/react";
import { ReactNode } from "react";
import { Provider } from "react-redux";
import { createTestStore } from "test/pageHarness.test.helpers";
import { ORG_ID, ORG_NAME, USER_ID, signedInUser, userState } from "test/pagesMisc/pagesMisc.test.helpers";
import { registerRestorer } from "test/teardown.test.helpers";
import { useUserDetails } from "./useUserDetails";

function withStore(user = signedInUser(), extra = {}) {
  const { store } = createTestStore({ preloadedState: userState(user, extra) });
  return ({ children }: { children: ReactNode }) => <Provider store={store}>{children}</Provider>;
}

describe("useUserDetails", () => {
  it("returns the organization of the user with its name, the current user and the subscriptions", () => {
    const subscriptions = [{ id: "sub-1", product: "p", status: "active" }];
    const { result } = renderHook(() => useUserDetails(), {
      wrapper: withStore(signedInUser(), { ui: { subscriptions: { subscriptions } } } as any),
    });

    expect(result.current.orgID).toBe(ORG_ID);
    expect(result.current.orgName).toBe(ORG_NAME);
    expect(result.current.currentUser.id).toBe(USER_ID);
    expect(result.current.subscriptions).toEqual(subscriptions);
  });

  it("returns an empty organization name when the current organization is not among the organizations of the user", () => {
    const { result } = renderHook(() => useUserDetails(), { wrapper: withStore(signedInUser({ currentOrgId: "org-unknown" })) });
    expect(result.current.orgID).toBe("org-unknown");
    expect(result.current.orgName).toBe("");
  });

  it("builds the domain from the protocol, the host name and the port of the page", () => {
    const { result } = renderHook(() => useUserDetails(), { wrapper: withStore() });
    expect(result.current.domain).toBe("http://localhost");
  });

  it("appends the port to the domain when the page has one", () => {
    const original = Object.getOwnPropertyDescriptor(window, "location") as PropertyDescriptor;
    // jsdom's location cannot be assigned: a stand-in with the three fields the hook reads
    Object.defineProperty(window, "location", {
      configurable: true,
      value: { protocol: "https:", hostname: "lowcoder.example.com", port: "8443" },
    });
    registerRestorer(() => Object.defineProperty(window, "location", original));

    const { result } = renderHook(() => useUserDetails(), { wrapper: withStore() });

    expect(result.current.domain).toBe("https://lowcoder.example.com:8443");
  });
});
