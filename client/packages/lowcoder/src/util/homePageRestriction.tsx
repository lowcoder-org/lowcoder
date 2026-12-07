import { APPLICATION_VIEW_URL, RESTRICTED_DASHBOARD_URLS } from "constants/routesURL";
import type { User } from "constants/userConstants";
import { Redirect, Route } from "react-router-dom";
import { currentOrgAdminOrDev } from "util/permissionUtils";

/** Common-settings key: keep members who are neither developer nor admin on the workspace's default homepage. */
export const RESTRICT_NON_DEVELOPERS_TO_HOME_PAGE = "restrictNonDevelopersToHomePage";

type HomePageSettings = {
  defaultHomePage?: string | null;
  [RESTRICT_NON_DEVELOPERS_TO_HOME_PAGE]?: boolean | null;
};

/**
 * The address a member must be sent to instead of a dashboard page, or null when the dashboard is allowed:
 * null for an anonymous user, a developer or admin of the current workspace, when the default homepage is not set or is
 * not a text, or when the setting is off. Limit: a navigation restriction in the client only, not access control; it hides the dashboard, it
 * does not protect the data behind it.
 */
export function dashboardRedirectOf(user: User, settings: HomePageSettings | undefined): string | null {
  if (settings?.[RESTRICT_NON_DEVELOPERS_TO_HOME_PAGE] !== true || user.isAnonymous || currentOrgAdminOrDev(user)) {
    return null;
  }
  // the common-settings endpoint stores any JSON value: only a text can name an app
  const homePage: unknown = settings.defaultHomePage;
  return typeof homePage === "string" && homePage.trim() ? APPLICATION_VIEW_URL(homePage, "view") : null;
}

/**
 * The route that sends every address of `RESTRICTED_DASHBOARD_URLS` to `redirect`, or nothing without one. A `Switch`
 * must list it after the app editor route (`/apps` matches an app's address too) and before the dashboard route. It is a
 * function, not a component: `Switch` matches the `path` of its direct children.
 */
export function dashboardRedirectRoute(redirect: string | null) {
  return (
    redirect && (
      <Route path={RESTRICTED_DASHBOARD_URLS}>
        <Redirect to={redirect} />
      </Route>
    )
  );
}
