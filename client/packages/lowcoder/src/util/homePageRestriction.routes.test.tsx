import { render } from "@testing-library/react";
import {
  ALL_APPLICATIONS_URL,
  APP_EDITOR_URL,
  APPLICATION_VIEW_URL,
  MODULE_APPLICATIONS_URL,
  RESTRICTED_DASHBOARD_URLS,
  SETTING_URL,
  USER_PROFILE_URL,
} from "constants/routesURL";
import React from "react";
import { generatePath, MemoryRouter, Route, Switch } from "react-router-dom";
import { dashboardRedirectRoute } from "./homePageRestriction";

const HOME_URL = APPLICATION_VIEW_URL("homeApp1", "view");
const SAMPLE_PARAMS = {
  applicationId: "app1",
  viewMode: "view",
  datasourceType: "mysql",
  datasourceId: "datasource1",
  folderId: "folder1",
};
const EDITOR_PAGE = "editor";
const DASHBOARD_PAGE = "dashboard";

/** The inner switch of app.tsx: the editor route, the restriction's route, then the dashboard route. */
function visit(path: string, redirect: string | null) {
  let finalPath = "";
  let page = "";
  const { unmount } = render(
    <MemoryRouter initialEntries={[path]}>
      <Switch>
        <Route path={APP_EDITOR_URL} render={() => ((page = EDITOR_PAGE), null)} />
        {dashboardRedirectRoute(redirect)}
        <Route path={[USER_PROFILE_URL, ...RESTRICTED_DASHBOARD_URLS]} render={() => ((page = DASHBOARD_PAGE), null)} />
      </Switch>
      <Route render={({ location }) => ((finalPath = location.pathname), null)} />
    </MemoryRouter>
  );
  unmount();
  console.log("[homePageRestriction.routes]", { path, redirect }, "->", { finalPath, page });
  return { finalPath, page };
}

const DASHBOARD_PATHS = [
  ...RESTRICTED_DASHBOARD_URLS.map((url) => generatePath(url, SAMPLE_PARAMS)),
  // addresses below a dashboard page, which have no route of their own in the list
  MODULE_APPLICATIONS_URL,
  `${ALL_APPLICATIONS_URL}/app1`,
  `${SETTING_URL}/permission`,
];

/** Which addresses the restriction takes from a member (#2084 item 2). */
describe("dashboardRedirectRoute", () => {
  test.each(DASHBOARD_PATHS)("sends %s to the homepage", (path) => {
    expect(visit(path, HOME_URL)).toEqual({ finalPath: HOME_URL, page: EDITOR_PAGE });
  });

  test.each(["view", "preview", "edit"])("leaves an app's %s address alone", (viewMode) => {
    const path = `${ALL_APPLICATIONS_URL}/app1/${viewMode}`;

    expect(visit(path, HOME_URL)).toEqual({ finalPath: path, page: EDITOR_PAGE });
  });

  test("leaves the user profile alone", () => {
    expect(visit(USER_PROFILE_URL, HOME_URL)).toEqual({ finalPath: USER_PROFILE_URL, page: DASHBOARD_PAGE });
  });

  test.each(DASHBOARD_PATHS)("leaves %s alone without a redirect", (path) => {
    expect(visit(path, null)).toEqual({ finalPath: path, page: DASHBOARD_PAGE });
  });
});
