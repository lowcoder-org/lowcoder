import { act, renderHook } from "@testing-library/react";
import { EditorContext } from "comps/editorState";
import { ThemeContext } from "comps/utils/themeContext";
import { CompTypeContext } from "comps/utils/compTypeContext";
import { MODULE_APPLICATIONS_URL, DATASOURCE_URL, QUERY_LIBRARY_URL } from "constants/routesURL";
import { ReduxActionErrorTypes, ReduxActionTypes } from "constants/reduxActionConstants";
import { defaultTheme } from "constants/themeConstants";
import React, { ReactNode } from "react";
import { Provider } from "react-redux";
import { MemoryRouter, Route } from "react-router-dom";
import { saveAuthSearchParams } from "pages/userAuth/authUtils";
import { createTestStore, PreloadedState } from "test/pageHarness.test.helpers";
import {
  ForceViewModeContext,
  isUserViewMode,
  useAppPathParam,
  useApplicationId,
  useCurrentPage,
  useDebouncedValue,
  useDelayState,
  useFixedDelay,
  useIsMobile,
  useMaxWidth,
  useMergeCompStyles,
  useMetaData,
  useOrgUserCount,
  useRedirectUrl,
  useShallowEqualSelector,
  useTemplateViewMode,
  useThemeColors,
  useUserViewMode,
} from "util/hooks";

// `useDebouncedValue` makes its debounced setter from `lodash/debounce`: the wrapper keeps every one it makes, so a test can
// see whether the pending call was cancelled (React 18 does not warn about a state update after unmount)
const mockDebouncers: Array<{ debounced: { cancel: () => void }; cancelCalls: number }> = [];
jest.mock("lodash/debounce", () => {
  const real = jest.requireActual("lodash/debounce");
  const wrapped = (...args: unknown[]) => {
    const debounced = real(...args);
    const record = { debounced, cancelCalls: 0 };
    const originalCancel = debounced.cancel;
    debounced.cancel = () => {
      record.cancelCalls++;
      return originalCancel();
    };
    mockDebouncers.push(record);
    return debounced;
  };
  return { __esModule: true, default: wrapped };
});

const APP_ID = "app-123";
const MOBILE_MAX_WIDTH = 500;

function routerWrapper(route: string, path?: string) {
  return ({ children }: { children: ReactNode }) => (
    <MemoryRouter initialEntries={[route]}>{path ? <Route path={path}>{children}</Route> : children}</MemoryRouter>
  );
}

function storeWrapper(preloadedState?: PreloadedState) {
  const { store } = createTestStore({ preloadedState });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <Provider store={store}>
      <MemoryRouter>{children}</MemoryRouter>
    </Provider>
  );
  return { store, wrapper };
}

describe("isUserViewMode", () => {
  it.each([
    ["preview", true],
    ["view", true],
    ["view_marketplace", true],
    ["edit", false],
    ["", false],
    [undefined, false],
  ])("viewMode %p -> %p", (viewMode, expected) => {
    expect(isUserViewMode({ applicationId: APP_ID, viewMode } as any)).toBe(expected);
  });

  it("is false without params", () => {
    expect(isUserViewMode(undefined)).toBe(false);
  });
});

describe("route hooks", () => {
  const APP_PATH = "/app/:applicationId/:viewMode";

  it("useUserViewMode follows the viewMode of the route", () => {
    expect(renderHook(() => useUserViewMode(), { wrapper: routerWrapper(`/app/${APP_ID}/preview`, APP_PATH) }).result.current).toBe(true);
    expect(renderHook(() => useUserViewMode(), { wrapper: routerWrapper(`/app/${APP_ID}/edit`, APP_PATH) }).result.current).toBe(false);
  });

  it("useAppPathParam and useApplicationId read the route params", () => {
    const wrapper = routerWrapper(`/app/${APP_ID}/view`, APP_PATH);
    expect(renderHook(() => useAppPathParam(), { wrapper }).result.current).toMatchObject({
      applicationId: APP_ID,
      viewMode: "view",
    });
    expect(renderHook(() => useApplicationId(), { wrapper }).result.current).toBe(APP_ID);
  });

  it("useMaxWidth reads mjMaxWidth as a number and ignores missing, zero and non-numeric values", () => {
    const read = (search: string) =>
      renderHook(() => useMaxWidth(), { wrapper: routerWrapper(`/x${search}`) }).result.current;
    expect(read("?mjMaxWidth=640")).toBe(640);
    expect(read("")).toBeUndefined();
    expect(read("?mjMaxWidth=0")).toBeUndefined();
    expect(read("?mjMaxWidth=abc")).toBeUndefined();
  });

  describe("useTemplateViewMode", () => {
    const read = (route: string) =>
      renderHook(() => useTemplateViewMode(), { wrapper: routerWrapper(route, "/app/:applicationId/:viewMode") }).result.current;

    it("is true when the template parameter is present and non-empty", () => {
      expect(read(`/app/${APP_ID}/preview?template=tpl-1`)).toBe(true);
    });

    it("is false without the parameter or with an empty one", () => {
      expect(read(`/app/${APP_ID}/preview`)).toBe(false);
      expect(read(`/app/${APP_ID}/preview?template=`)).toBe(false);
    });

    // COV-DEF-051: the guard `if (!useUserViewMode)` tests the hook function itself (always truthy), so it never returns false early
    // (plans/coverage-defects.md)
    it.failing("COV-DEF-051 is false outside the user view mode even when the template parameter is present", () => {
      expect(read(`/app/${APP_ID}/edit?template=tpl-1`)).toBe(false);
    });
  });

  describe("useCurrentPage", () => {
    const page = (pathname: string) =>
      renderHook(() => useCurrentPage(), { wrapper: routerWrapper(pathname) }).result.current;

    it("recognizes the datasource and query library areas", () => {
      expect(page(`${DATASOURCE_URL}/abc`)).toBe("datasource");
      expect(page(QUERY_LIBRARY_URL)).toBe("queryLibrary");
    });

    it("defaults to application", () => {
      expect(page("/apps/xyz/edit")).toBe("application");
      expect(page("/")).toBe("application");
    });

    // COV-DEF-052: the module branch compares with the string literal "MODULE_APPLICATIONS_URL", not the constant
    // (plans/coverage-defects.md)
    it.failing("COV-DEF-052 recognizes the module area", () => {
      expect(page(`${MODULE_APPLICATIONS_URL}/some-module`)).toBe("module");
    });
  });
});

describe("useRedirectUrl", () => {
  afterEach(() => sessionStorage.clear());

  it("is null when nothing was stored", () => {
    expect(renderHook(() => useRedirectUrl()).result.current).toBeNull();
  });

  it("returns the stored redirect url decoded", () => {
    saveAuthSearchParams({ redirectUrl: encodeURIComponent("/apps/x?a=1&b=2") } as any);
    expect(renderHook(() => useRedirectUrl()).result.current).toBe("/apps/x?a=1&b=2");
  });

  it("is undefined when parameters are stored without a redirect url", () => {
    saveAuthSearchParams({} as any);
    expect(renderHook(() => useRedirectUrl()).result.current).toBeUndefined();
  });
});

describe("useFixedDelay", () => {
  const DELAY_MS = 1000;
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it("does not start a timer for a missing, null, NaN or too small delay", () => {
    for (const delay of [null, 0, NaN, 99]) {
      const callback = jest.fn(() => Promise.resolve());
      const { unmount } = renderHook(() => useFixedDelay(callback, delay));
      jest.advanceTimersByTime(10_000);
      expect(callback).not.toHaveBeenCalled();
      unmount();
    }
  });

  it("starts at the smallest accepted delay", () => {
    const callback = jest.fn(() => Promise.resolve());
    renderHook(() => useFixedDelay(callback, 100));
    jest.advanceTimersByTime(99);
    expect(callback).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1);
    expect(callback).toHaveBeenCalledTimes(1);
  });

  it("waits for each run to finish before scheduling the next one", async () => {
    let finish: () => void = () => undefined;
    const callback = jest.fn(() => new Promise<void>((resolve) => (finish = resolve)));
    renderHook(() => useFixedDelay(callback, DELAY_MS));
    jest.advanceTimersByTime(DELAY_MS);
    expect(callback).toHaveBeenCalledTimes(1);
    jest.advanceTimersByTime(DELAY_MS * 5); // the first run is still pending: no overlap
    expect(callback).toHaveBeenCalledTimes(1);
    await act(async () => finish());
    jest.advanceTimersByTime(DELAY_MS);
    expect(callback).toHaveBeenCalledTimes(2);
  });

  it("stops scheduling after unmount, even for a run that finishes later", async () => {
    let finish: () => void = () => undefined;
    const callback = jest.fn(() => new Promise<void>((resolve) => (finish = resolve)));
    const { unmount } = renderHook(() => useFixedDelay(callback, DELAY_MS));
    jest.advanceTimersByTime(DELAY_MS);
    unmount();
    await act(async () => finish());
    jest.advanceTimersByTime(DELAY_MS * 3);
    expect(callback).toHaveBeenCalledTimes(1);
  });

  it("cancels a pending timer on unmount", () => {
    const callback = jest.fn(() => Promise.resolve());
    const { unmount } = renderHook(() => useFixedDelay(callback, DELAY_MS));
    unmount();
    jest.advanceTimersByTime(DELAY_MS * 3);
    expect(callback).not.toHaveBeenCalled();
  });

  it("restarts the timer when the delay changes", () => {
    const callback = jest.fn(() => Promise.resolve());
    const { rerender } = renderHook(({ delay }) => useFixedDelay(callback, delay), { initialProps: { delay: DELAY_MS } });
    jest.advanceTimersByTime(DELAY_MS - 1);
    rerender({ delay: 2 * DELAY_MS });
    jest.advanceTimersByTime(DELAY_MS); // the old timer would have fired here
    expect(callback).not.toHaveBeenCalled();
    jest.advanceTimersByTime(DELAY_MS);
    expect(callback).toHaveBeenCalledTimes(1);
  });

  // COV-DEF-053: the timer calls the callback captured when the delay was set, not the latest one the hook was given
  // (`savedCallback` is updated at hooks.ts:85 and never read) (plans/coverage-defects.md)
  describe("a rerender with a new callback and the same delay", () => {
    let first: jest.Mock;
    let second: jest.Mock;
    beforeEach(() => {
      first = jest.fn(() => Promise.resolve());
      second = jest.fn(() => Promise.resolve());
      const { rerender } = renderHook(({ callback }) => useFixedDelay(callback, DELAY_MS), { initialProps: { callback: first } });
      rerender({ callback: second });
      jest.advanceTimersByTime(DELAY_MS);
    });

    // precondition of COV-DEF-053 that holds with or without the defect: rendering works and exactly one callback ran
    it("runs exactly one of the two callbacks, once, after the delay", () => {
      expect(first.mock.calls.length + second.mock.calls.length).toBe(1);
    });

    it.failing("COV-DEF-053 calls the latest callback after a rerender with the same delay", () => {
      expect(second).toHaveBeenCalledTimes(1);
      expect(first).not.toHaveBeenCalled();
    });
  });
});

describe("useDelayState", () => {
  it("exposes the initial state, also from a lazy initializer", () => {
    expect(renderHook(() => useDelayState(5)).result.current[0]).toBe(5);
    expect(renderHook(() => useDelayState(() => "lazy")).result.current[0]).toBe("lazy");
  });

  it("follows a new state at once when delay is not set", () => {
    const { result } = renderHook(() => useDelayState(1));
    act(() => result.current[1](2));
    expect(result.current[0]).toBe(2);
    act(() => result.current[1]((previous) => previous + 10));
    expect(result.current[0]).toBe(12);
  });

  it("holds the new state back while delay is true and publishes it once delay turns false", () => {
    const { result, rerender } = renderHook(({ delay }) => useDelayState("a", delay), { initialProps: { delay: true } });
    act(() => result.current[1]("b"));
    expect(result.current[0]).toBe("a");
    act(() => result.current[1]("c"));
    expect(result.current[0]).toBe("a");
    rerender({ delay: false });
    expect(result.current[0]).toBe("c");
  });

  it("returns the same setter across renders", () => {
    const { result, rerender } = renderHook(() => useDelayState(0));
    const setter = result.current[1];
    rerender();
    expect(result.current[1]).toBe(setter);
  });
});

describe("useShallowEqualSelector", () => {
  it("does not re-render when the root state changes but the selected object is shallow equal", () => {
    const { store, wrapper } = storeWrapper();
    // the selected flag is already true before the hook mounts, so the next action changes the state around it only
    act(() => {
      store.dispatch({ type: ReduxActionErrorTypes.FETCH_ORG_GROUPS_ERROR });
    });
    let renders = 0;
    const { result } = renderHook(
      () => {
        renders++;
        return useShallowEqualSelector((state: any) => ({ finished: state.ui.org.fetchOrgGroupsFinished }));
      },
      { wrapper }
    );
    expect(result.current.finished).toBe(true);
    const before = renders;
    const orgStateBefore = store.getState().ui.org;
    act(() => {
      store.dispatch({
        type: ReduxActionTypes.FETCH_ORG_GROUPS_SUCCESS,
        payload: { orgGroups: [], orgUserStats: { changed: 1 } },
      });
    });
    expect(store.getState().ui.org).not.toBe(orgStateBefore);
    expect(store.getState().ui.org.orgUserStats).toEqual({ changed: 1 });
    expect(renders).toBe(before);
  });

  it("re-renders and returns the new selection when a selected field changes", () => {
    const { store, wrapper } = storeWrapper();
    const { result } = renderHook(
      () => useShallowEqualSelector((state: any) => ({ finished: state.ui.org.fetchOrgGroupsFinished })),
      { wrapper }
    );
    expect(result.current.finished).toBe(false);
    act(() => {
      store.dispatch({
        type: ReduxActionTypes.FETCH_ORG_GROUPS_SUCCESS,
        payload: { orgGroups: [], orgUserStats: {} },
      });
    });
    expect(result.current.finished).toBe(true);
  });
});

describe("useIsMobile", () => {
  const withMaxWidth = (maxWidth: number | undefined) => {
    const editorState = { getAppSettings: () => ({ maxWidth }) } as unknown as React.ContextType<typeof EditorContext>;
    return ({ children }: { children: ReactNode }) => <EditorContext.Provider value={editorState}>{children}</EditorContext.Provider>;
  };

  it("is true at or below 500 and false above", () => {
    expect(renderHook(() => useIsMobile(), { wrapper: withMaxWidth(MOBILE_MAX_WIDTH) }).result.current).toBe(true);
    expect(renderHook(() => useIsMobile(), { wrapper: withMaxWidth(320) }).result.current).toBe(true);
    expect(renderHook(() => useIsMobile(), { wrapper: withMaxWidth(MOBILE_MAX_WIDTH + 1) }).result.current).toBe(false);
  });

  it("is false when the app has no max width or there is no editor", () => {
    expect(renderHook(() => useIsMobile(), { wrapper: withMaxWidth(undefined) }).result.current).toBe(false);
    expect(renderHook(() => useIsMobile()).result.current).toBe(false);
  });
});

describe("useMetaData", () => {
  const structure = {
    ds1: [
      { name: "users", type: "TABLE", columns: [{ name: "id", type: "int" }, { name: "email", type: "text" }] },
      { name: "audit", type: "TABLE" },
    ],
    ds2: [{ name: "orders", type: "TABLE", columns: [{ name: "total", type: "numeric" }] }],
  };

  it("maps table names to 'table' and column names to their type for the chosen datasource", () => {
    const { wrapper } = storeWrapper({ entities: { datasource: { structure } } } as unknown as PreloadedState);
    expect(renderHook(() => useMetaData("ds1"), { wrapper }).result.current).toEqual({
      users: "table",
      id: "int",
      email: "text",
      audit: "table",
    });
    expect(renderHook(() => useMetaData("ds2"), { wrapper }).result.current).toEqual({ orders: "table", total: "numeric" });
  });

  it("is empty for an unknown datasource", () => {
    const { wrapper } = storeWrapper({ entities: { datasource: { structure } } } as unknown as PreloadedState);
    expect(renderHook(() => useMetaData("missing"), { wrapper }).result.current).toEqual({});
  });

  it("keeps the same object while the inputs are unchanged", () => {
    const { wrapper } = storeWrapper({ entities: { datasource: { structure } } } as unknown as PreloadedState);
    const { result, rerender } = renderHook(() => useMetaData("ds1"), { wrapper });
    const first = result.current;
    rerender();
    expect(result.current).toBe(first);
  });
});

describe("useMergeCompStyles", () => {
  const THEME_ID = "theme-1";
  const COMP_TYPE = "button";

  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  function setup(options: {
    props: Record<string, any>;
    themeId?: string;
    compTheme?: Record<string, any>;
    preventAppStylesOverwriting?: boolean;
  }) {
    const dispatch = jest.fn();
    const editorState = {
      getAppSettingsComp: () => ({ getView: () => ({ preventAppStylesOverwriting: options.preventAppStylesOverwriting }) }),
    } as unknown as React.ContextType<typeof EditorContext>;
    const theme = {
      themeId: options.themeId,
      theme: { components: { [COMP_TYPE]: options.compTheme } },
    } as any;
    const wrapper = ({ children }: { children: ReactNode }) => (
      <EditorContext.Provider value={editorState}>
        <ThemeContext.Provider value={theme}>
          <CompTypeContext.Provider value={COMP_TYPE}>{children}</CompTypeContext.Provider>
        </ThemeContext.Provider>
      </EditorContext.Provider>
    );
    const hook = renderHook(({ props }) => useMergeCompStyles(props, dispatch), {
      wrapper,
      initialProps: { props: options.props },
    });
    return { dispatch, ...hook };
  }

  it("merges the theme style under the component's own style, after one second, as one deferred multi-change", () => {
    const { dispatch } = setup({
      themeId: THEME_ID,
      props: { style: { color: "red" }, labelStyle: { size: 1 }, text: "ignored", appliedThemeId: "older" },
      compTheme: { style: { color: "blue", margin: "2px" } },
    });
    expect(dispatch).not.toHaveBeenCalled(); // setInitialCompStyles waits a second
    jest.advanceTimersByTime(999);
    expect(dispatch).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1);
    expect(dispatch).toHaveBeenCalledTimes(1);
    const action = dispatch.mock.calls[0][0];
    expect(action.priority).toBe("defer");
    expect(action.changes.appliedThemeId.value).toBe(THEME_ID);
    expect(action.changes.style.value).toEqual({ color: "red", margin: "2px" }); // own value wins, theme fills gaps
    expect(action.changes.labelStyle.value).toEqual({ size: 1 }); // no theme entry for it
    expect(Object.keys(action.changes).sort()).toEqual(["appliedThemeId", "labelStyle", "style"]); // `text` is not a style prop
  });

  it("collects props whose name ends in style or styles in any letter case", () => {
    const { dispatch } = setup({
      themeId: THEME_ID,
      props: { headerStyles: { a: 1 }, BodySTYLE: { b: 2 }, styleSheet: { c: 3 } },
    });
    jest.advanceTimersByTime(1000);
    const keys = Object.keys(dispatch.mock.calls[0][0].changes).sort();
    expect(keys).toEqual(["BodySTYLE", "appliedThemeId", "headerStyles"]);
  });

  it("records an empty id when the theme is removed from a component that had one", () => {
    const { dispatch } = setup({ props: { style: {}, appliedThemeId: "older" } });
    jest.advanceTimersByTime(1000);
    expect(dispatch.mock.calls[0][0].changes.appliedThemeId.value).toBe("");
  });

  it("does nothing when neither the theme nor the component has a theme id (undefined equals undefined)", () => {
    const { dispatch } = setup({ props: { style: { a: 1 } } });
    jest.advanceTimersByTime(5000);
    expect(dispatch).not.toHaveBeenCalled();
  });

  it("does nothing when the component already carries the current theme id", () => {
    const { dispatch } = setup({ themeId: THEME_ID, props: { style: {}, appliedThemeId: THEME_ID } });
    jest.advanceTimersByTime(5000);
    expect(dispatch).not.toHaveBeenCalled();
  });

  it("does nothing when the component opts out of overwriting", () => {
    const { dispatch } = setup({ themeId: THEME_ID, props: { style: {}, preventStyleOverwriting: true } });
    jest.advanceTimersByTime(5000);
    expect(dispatch).not.toHaveBeenCalled();
  });

  it("does nothing when the app settings forbid overwriting styles", () => {
    const { dispatch } = setup({ themeId: THEME_ID, props: { style: {} }, preventAppStylesOverwriting: true });
    jest.advanceTimersByTime(5000);
    expect(dispatch).not.toHaveBeenCalled();
  });

  it("runs again when a style prop changes, but not for a rerender with equal content", () => {
    const { dispatch, rerender } = setup({ themeId: THEME_ID, props: { style: { a: 1 } } });
    jest.advanceTimersByTime(1000);
    expect(dispatch).toHaveBeenCalledTimes(1);
    rerender({ props: { style: { a: 1 } } }); // new object, same JSON
    jest.advanceTimersByTime(1000);
    expect(dispatch).toHaveBeenCalledTimes(1);
    rerender({ props: { style: { a: 2 } } });
    jest.advanceTimersByTime(1000);
    expect(dispatch).toHaveBeenCalledTimes(2);
    expect(dispatch.mock.calls[1][0].changes.style.value).toEqual({ a: 2 });
  });

  it("works without any editor or theme context", () => {
    const dispatch = jest.fn();
    renderHook(() => useMergeCompStyles({ style: { a: 1 }, appliedThemeId: "older" }, dispatch));
    jest.advanceTimersByTime(1000);
    expect(dispatch).toHaveBeenCalledTimes(1);
    expect(dispatch.mock.calls[0][0].changes.appliedThemeId.value).toBe("");
  });
});

describe("useThemeColors", () => {
  const themed = (theme: any) => ({ children }: { children: ReactNode }) => (
    <ThemeContext.Provider value={{ theme } as any}>{children}</ThemeContext.Provider>
  );

  it("lists the default theme colours, then the current theme's, without duplicates, then the fixed palette", () => {
    const { result } = renderHook(() => useThemeColors(), { wrapper: themed({ primary: "#123456", canvas: defaultTheme.canvas }) });
    const colors = result.current;
    expect(colors[0]).toBe(defaultTheme.primary);
    expect(colors).toContain("#123456");
    expect(colors.indexOf("#123456")).toBeGreaterThan(0);
    expect(new Set(colors).size).toBe(colors.length);
    expect(colors.length).toBeGreaterThan(6); // constant colours are appended
  });

  it("leaves the fixed palette out when gradients are allowed", () => {
    const withPalette = renderHook(() => useThemeColors(), { wrapper: themed({}) }).result.current;
    const gradient = renderHook(() => useThemeColors(true), { wrapper: themed({}) }).result.current;
    expect(gradient.length).toBeLessThan(withPalette.length);
    // only default-theme colours remain
    const defaults = (["primary", "textDark", "textLight", "canvas", "primarySurface", "border"] as const)
      .map((key) => defaultTheme[key])
      .filter(Boolean);
    expect(gradient).toEqual(Array.from(new Set(defaults)));
  });

  it("copes with no theme at all", () => {
    const { result } = renderHook(() => useThemeColors());
    expect(result.current[0]).toBe(defaultTheme.primary);
  });

  it("skips empty colours of the current theme", () => {
    const { result } = renderHook(() => useThemeColors(true), { wrapper: themed({ primary: "", textDark: undefined }) });
    expect(result.current).not.toContain("");
    expect(result.current).not.toContain(undefined);
  });
});

describe("useOrgUserCount", () => {
  const ORG_ID = "org-1";
  const successAction = (orgUserStats: Record<string, number>) => ({
    type: ReduxActionTypes.FETCH_ORG_GROUPS_SUCCESS,
    payload: { orgGroups: [], orgUserStats },
  });

  it("asks for the organization's groups once and starts at 0", () => {
    const { store, wrapper } = storeWrapper();
    const dispatchSpy = jest.spyOn(store, "dispatch");
    const { result } = renderHook(() => useOrgUserCount(ORG_ID), { wrapper });
    expect(result.current).toBe(0);
    expect(dispatchSpy).toHaveBeenCalledWith({ type: ReduxActionTypes.FETCH_ORG_GROUPS, payload: { orgId: ORG_ID } });
    expect(dispatchSpy).toHaveBeenCalledTimes(1);
  });

  it("does not dispatch without an organization id", () => {
    const { store, wrapper } = storeWrapper();
    const dispatchSpy = jest.spyOn(store, "dispatch");
    renderHook(() => useOrgUserCount(""), { wrapper });
    expect(dispatchSpy).not.toHaveBeenCalled();
  });

  it("dispatches again for another organization", () => {
    const { store, wrapper } = storeWrapper();
    const dispatchSpy = jest.spyOn(store, "dispatch");
    const { rerender } = renderHook(({ orgId }) => useOrgUserCount(orgId), { wrapper, initialProps: { orgId: ORG_ID } });
    rerender({ orgId: "org-2" });
    expect(dispatchSpy.mock.calls.map((call) => (call[0] as any).payload.orgId)).toEqual([ORG_ID, "org-2"]);
  });

  it("reports the admins-and-developers total once the stats arrive, and follows later updates", () => {
    const { store, wrapper } = storeWrapper();
    const { result } = renderHook(() => useOrgUserCount(ORG_ID), { wrapper });
    act(() => {
      store.dispatch(successAction({ totalAdminsAndDevelopers: 7, other: 99 }));
    });
    expect(result.current).toBe(7);
    act(() => {
      store.dispatch(successAction({ totalAdminsAndDevelopers: 0 }));
    });
    expect(result.current).toBe(0); // zero is a real total, not "missing"
    act(() => {
      store.dispatch(successAction({ totalAdminsAndDevelopers: 3 }));
    });
    expect(result.current).toBe(3);
  });

  it("ignores stats that lack the total, and keeps the last known count", () => {
    const { store, wrapper } = storeWrapper();
    const { result } = renderHook(() => useOrgUserCount(ORG_ID), { wrapper });
    act(() => {
      store.dispatch(successAction({ totalAdminsAndDevelopers: 4 }));
    });
    act(() => {
      store.dispatch(successAction({ somethingElse: 10 }));
    });
    expect(result.current).toBe(4);
    act(() => {
      store.dispatch(successAction({}));
    });
    expect(result.current).toBe(4);
  });
});

describe("useDebouncedValue", () => {
  const DELAY_MS = 500;
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it("starts with the initial value", () => {
    expect(renderHook(() => useDebouncedValue("a")).result.current).toBe("a");
  });

  it("publishes a change only after the delay, restarting it on every change", () => {
    const { result, rerender } = renderHook(({ value }) => useDebouncedValue(value), { initialProps: { value: "a" } });
    rerender({ value: "b" });
    act(() => {
      jest.advanceTimersByTime(DELAY_MS - 1);
    });
    expect(result.current).toBe("a");
    rerender({ value: "c" });
    act(() => {
      jest.advanceTimersByTime(DELAY_MS - 1);
    });
    expect(result.current).toBe("a"); // the first change was superseded, not published
    act(() => {
      jest.advanceTimersByTime(1);
    });
    expect(result.current).toBe("c");
  });

  it("honours a custom delay", () => {
    const { result, rerender } = renderHook(({ value }) => useDebouncedValue(value, 50), { initialProps: { value: 1 } });
    rerender({ value: 2 });
    act(() => {
      jest.advanceTimersByTime(49);
    });
    expect(result.current).toBe(1);
    act(() => {
      jest.advanceTimersByTime(1);
    });
    expect(result.current).toBe(2);
  });

  it("cancels the pending update on unmount, so the stale value is never set", () => {
    mockDebouncers.length = 0;
    const { rerender, unmount } = renderHook(({ value }) => useDebouncedValue(value), { initialProps: { value: "a" } });
    expect(mockDebouncers).toHaveLength(1);
    rerender({ value: "b" });
    const cancelsBeforeUnmount = mockDebouncers[0].cancelCalls;
    unmount();
    expect(mockDebouncers[0].cancelCalls).toBe(cancelsBeforeUnmount + 1);
  });

  it("cancels the previous pending value before waiting for a new one", () => {
    mockDebouncers.length = 0;
    const { rerender } = renderHook(({ value }) => useDebouncedValue(value), { initialProps: { value: "a" } });
    rerender({ value: "b" });
    rerender({ value: "c" });
    expect(mockDebouncers[0].cancelCalls).toBe(2); // the effect cleanup ran for "a" and for "b"
  });

  it("makes a new debouncer only when the delay changes", () => {
    mockDebouncers.length = 0;
    const { rerender } = renderHook(({ value, delay }) => useDebouncedValue(value, delay), { initialProps: { value: "a", delay: 100 } });
    rerender({ value: "b", delay: 100 });
    expect(mockDebouncers).toHaveLength(1);
    rerender({ value: "b", delay: 200 });
    expect(mockDebouncers).toHaveLength(2);
  });
});

describe("ForceViewModeContext", () => {
  it("defaults to false and carries the provided value", () => {
    expect(renderHook(() => React.useContext(ForceViewModeContext)).result.current).toBe(false);
    const wrapper = ({ children }: { children: ReactNode }) => (
      <ForceViewModeContext.Provider value={true}>{children}</ForceViewModeContext.Provider>
    );
    expect(renderHook(() => React.useContext(ForceViewModeContext), { wrapper }).result.current).toBe(true);
  });
});
