import { screen } from "@testing-library/react";
import { Route, Switch } from "react-router-dom";
import { AUTH_LOGIN_URL, BASE_URL } from "constants/routesURL";
import { authTest, renderAuth, signedInUser } from "test/authDatasource/authDatasource.test.helpers";
import { requiresAuth, requiresUnAuth } from "./authHOC";

const PROTECTED = "protected content";
const HOME = "home page";
const LOGIN = "login page";

/** The wrapped page at `/page`, with the pages the redirects lead to. */
const withRoutes = (Wrapped: React.ComponentType<{ label: string }>) => (
  <Switch>
    <Route path="/page" render={() => <Wrapped label={PROTECTED} />} />
    <Route exact path={BASE_URL} render={() => <div>{HOME}</div>} />
    <Route path={AUTH_LOGIN_URL} render={() => <div>{LOGIN}</div>} />
  </Switch>
);

const Content = (props: { label: string }) => <div>{props.label}</div>;
const FETCH_FINISHED = { ui: { users: { loadingStates: { fetchUserFinished: true, fetchCurrentUser: "finished" } } } } as any;
const FETCH_PENDING = { ui: { users: { loadingStates: { fetchUserFinished: false } } } } as any;

describe("requiresUnAuth", () => {
  authTest("an anonymous visitor sees the wrapped page with its props", () => {
    renderAuth(withRoutes(requiresUnAuth(Content)), { route: "/page", withoutContext: true });
    expect(screen.getByText(PROTECTED)).toBeInTheDocument();
  });

  authTest("a signed-in user is sent to the start page", () => {
    renderAuth(withRoutes(requiresUnAuth(Content)), { route: "/page", withoutContext: true, user: signedInUser() });
    expect(screen.getByText(HOME)).toBeInTheDocument();
    expect(screen.queryByText(PROTECTED)).not.toBeInTheDocument();
  });
});

describe("requiresAuth", () => {
  authTest("a signed-in user sees the wrapped page with its props", () => {
    renderAuth(withRoutes(requiresAuth(Content)), {
      route: "/page",
      withoutContext: true,
      user: signedInUser(),
      state: FETCH_FINISHED,
    });
    expect(screen.getByText(PROTECTED)).toBeInTheDocument();
  });

  authTest("an anonymous visitor is sent to the sign-in page once the user fetch has finished", () => {
    renderAuth(withRoutes(requiresAuth(Content)), { route: "/page", withoutContext: true, state: FETCH_FINISHED });
    expect(screen.getByText(LOGIN)).toBeInTheDocument();
    expect(screen.queryByText(PROTECTED)).not.toBeInTheDocument();
  });

  authTest("nothing is drawn and nobody is redirected while the user is still being fetched", () => {
    renderAuth(withRoutes(requiresAuth(Content)), { route: "/page", withoutContext: true, state: FETCH_PENDING });
    expect(screen.queryByText(PROTECTED)).not.toBeInTheDocument();
    expect(screen.queryByText(LOGIN)).not.toBeInTheDocument();
    expect(screen.queryByText(HOME)).not.toBeInTheDocument();
  });
});
