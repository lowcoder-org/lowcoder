import { default as App } from "antd/es/app";
import { ReactElement } from "react";
import { User, defaultUser } from "constants/userConstants";
import GlobalInstances from "lowcoder-design/src/components/GlobalInstances";
import { AnyAction } from "redux";
import { createTestStore, PreloadedState, renderPage } from "test/pageHarness.test.helpers";

// Helpers shared by the tests of pages/{common,support,tutorials,queryLibrary} (plan p15). They add only what those pages
// need on top of the P0c page harness: an antd `App` that fills the global message instance, and a signed-in user.

export const ORG_ID = "org-1";
export const ORG_NAME = "Org One";
export const USER_ID = "user-1";
export const USER_NAME = "Alice Bob";

/** A signed-in (non anonymous) user that belongs to `ORG_ID`; `overrides` wins. */
export function signedInUser(overrides: Partial<User> = {}): User {
  return {
    ...defaultUser,
    id: USER_ID,
    username: USER_NAME,
    isAnonymous: false,
    currentOrgId: ORG_ID,
    orgs: [{ id: ORG_ID, name: ORG_NAME, createdBy: USER_ID, commonSettings: {} as any }],
    orgRoleMap: new Map([[ORG_ID, "admin"]]),
    orgDev: true,
    ...overrides,
  };
}

/** The slice of the real state that holds `user` and marks the user fetch as finished. */
export function userState(user: User = signedInUser(), extra: PreloadedState = {}): PreloadedState {
  return {
    ...extra,
    ui: {
      ...(extra.ui as object),
      users: {
        user,
        currentUser: { id: user.id, name: user.username, email: "alice@example.com", avatarUrl: "", groups: [], extra: {}, uiLanguage: "en", ip: "" },
        loadingStates: { fetchingUser: false, fetchUserFinished: true, fetchCurrentUser: "finished" },
      },
    } as any,
  };
}

/** `renderPage` inside an antd `App` whose `GlobalInstances` fills `messageInstance` / `modalInstance`. */
export function renderAppPage(ui: ReactElement, options: Parameters<typeof renderPage>[1] = {}) {
  return renderPage(
    <App>
      <GlobalInstances />
      {ui}
    </App>,
    options
  );
}

/**
 * `renderAppPage` on a store whose `dispatch` records every action it receives (React-Redux reads `store.dispatch` when a
 * component calls `useDispatch()`, so the wrapper sees what the page dispatches). The real reducers still handle them.
 * No sagas run: the test asserts the action a page dispatches, not what a saga does with it.
 */
export function renderAppPageWithActions(
  ui: ReactElement,
  options: { preloadedState?: PreloadedState; route?: string; path?: string } = {}
) {
  const { store } = createTestStore({ preloadedState: options.preloadedState });
  const actions: AnyAction[] = [];
  const dispatch = store.dispatch;
  store.dispatch = ((action: AnyAction) => {
    actions.push(action);
    return dispatch(action);
  }) as typeof store.dispatch;
  const result = renderAppPage(ui, { route: options.route, path: options.path, store });
  return Object.assign(result, {
    /** Every action dispatched since the render, in order. */
    actions: () => [...actions],
    /** The dispatched actions of one type. */
    actionsOfType: (type: string) => actions.filter((action) => action.type === type),
  });
}
