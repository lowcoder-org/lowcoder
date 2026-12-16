import { act, renderHook } from "@testing-library/react";
import { Provider } from "react-redux";
import { ReactNode } from "react";
import { ReduxActionTypes } from "constants/reduxActionConstants";
import { createTestStore, PreloadedState } from "test/pageHarness.test.helpers";
import { EnterpriseProvider, useEnterpriseContext } from "util/context/EnterpriseContext";

const ORG_ID = "org-1";
const OTHER_ORG_ID = "org-2";

function setEdition(edition: string) {
  const original = (global as any).REACT_APP_EDITION;
  (global as any).REACT_APP_EDITION = edition;
  return () => {
    (global as any).REACT_APP_EDITION = original;
  };
}

function setup(options: { eeActive?: boolean } = {}) {
  const preloadedState = {
    ui: {
      users: { user: { currentOrgId: ORG_ID } },
      enterprise: { enterprise: { eeActive: options.eeActive ?? false } },
    },
  } as unknown as PreloadedState;
  const { store } = createTestStore({ preloadedState });
  const dispatched = jest.spyOn(store, "dispatch");
  const wrapper = ({ children }: { children: ReactNode }) => (
    <Provider store={store}>
      <EnterpriseProvider>{children}</EnterpriseProvider>
    </Provider>
  );
  const hook = renderHook(() => useEnterpriseContext(), { wrapper });
  const types = () => dispatched.mock.calls.map((call) => (call[0] as { type: string }).type);
  return { store, dispatched, types, ...hook };
}

describe("useEnterpriseContext without a provider", () => {
  it("is not active", () => {
    expect(renderHook(() => useEnterpriseContext()).result.current).toEqual({ isEnterpriseActive: false });
  });
});

describe("EnterpriseProvider in a community build", () => {
  let restore: () => void;
  beforeEach(() => {
    restore = setEdition("community");
  });
  afterEach(() => restore());

  it("asks for no license, environments or branding", () => {
    const { dispatched } = setup({ eeActive: true });
    expect(dispatched).not.toHaveBeenCalled();
  });

  it("is never active, even when the store says the enterprise edition is on", () => {
    const { result } = setup({ eeActive: true });
    expect(result.current.isEnterpriseActive).toBe(false);
  });
});

describe("EnterpriseProvider in an enterprise build", () => {
  let restore: () => void;
  beforeEach(() => {
    restore = setEdition("enterprise");
  });
  afterEach(() => restore());

  it("asks once for the license, the environments and the branding of the current workspace", () => {
    const { dispatched, types } = setup();
    expect(types()).toEqual([
      ReduxActionTypes.FETCH_ENTERPRISE_LICENSE,
      ReduxActionTypes.FETCH_ENVIRONMENTS,
      ReduxActionTypes.FETCH_BRANDING_SETTING,
    ]);
    expect(dispatched).toHaveBeenLastCalledWith({
      type: ReduxActionTypes.FETCH_BRANDING_SETTING,
      payload: { orgId: ORG_ID, fallbackToGlobal: true },
    });
  });

  it("follows the enterprise status of the store", () => {
    const { result, store } = setup({ eeActive: true });
    expect(result.current.isEnterpriseActive).toBe(true);
    act(() => {
      store.dispatch({ type: ReduxActionTypes.SET_ENTERPRISE_LICENSE, payload: { eeActive: false } });
    });
    expect(result.current.isEnterpriseActive).toBe(false);
    act(() => {
      store.dispatch({ type: ReduxActionTypes.SET_ENTERPRISE_LICENSE, payload: { eeActive: true } });
    });
    expect(result.current.isEnterpriseActive).toBe(true);
  });

  it("is inactive while the store says so", () => {
    expect(setup({ eeActive: false }).result.current.isEnterpriseActive).toBe(false);
  });

  it("asks for the branding again when the user changes workspace, and only for that", () => {
    const { store, types, dispatched } = setup();
    const before = types().length;
    act(() => {
      store.dispatch({
        type: ReduxActionTypes.FETCH_USER_DETAILS_SUCCESS,
        payload: { currentOrgId: OTHER_ORG_ID, orgs: [], orgRoleMap: new Map() },
      });
    });
    const laterActions = dispatched.mock.calls.slice(before).map((call) => call[0] as { type: string; payload?: { orgId?: string } });
    const later = laterActions.map((action) => action.type);
    const brandingRequests = laterActions.filter((action) => action.type === ReduxActionTypes.FETCH_BRANDING_SETTING);
    expect(brandingRequests).toHaveLength(1);
    expect(brandingRequests[0].payload?.orgId).toBe(OTHER_ORG_ID);
    expect(later).not.toContain(ReduxActionTypes.FETCH_ENTERPRISE_LICENSE);
    expect(later).not.toContain(ReduxActionTypes.FETCH_ENVIRONMENTS);
  });
});
