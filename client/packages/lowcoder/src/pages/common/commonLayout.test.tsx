import { screen } from "@testing-library/react";
import { stubMatchMedia } from "test/browser.test.helpers";
import { stubApi } from "test/httpBoundary.test.helpers";
import { renderAppPageWithActions, signedInUser, userState } from "test/pagesMisc/pagesMisc.test.helpers";
import { registerRestorer } from "test/teardown.test.helpers";
import { setupUser } from "test/user.test.helpers";
import history from "util/history";
import { CommonLayout } from "./commonLayout";

// COV-DEAD-044: nothing in src imports commonLayout; it is tested directly.
jest.mock("pages/setting/profile", () => ({
  __esModule: true,
  default: () => <div data-testid="profile-setting-modal" />,
}));

const LAYOUT_TIMEOUT = 20000;
const TITLE = "Settings";

const Alpha = () => <div>alpha content</div>;
const Beta = () => <div>beta content</div>;
const Gamma = () => <div>gamma content</div>;

const items = (visibleForDevsOnly = true) => [
  { name: "Alpha item", routePath: "/a", routeComp: Alpha },
  {
    name: "Beta item",
    routePath: "/b",
    routeComp: Beta,
    visible: ({ user }: { user: { orgDev: boolean } }) => (visibleForDevsOnly ? user.orgDev : true),
  },
  { name: "Gamma item", routePath: "/g", routePathExact: false, routeComp: Gamma },
];

beforeEach(() => {
  stubMatchMedia(false);
  // the help dropdown of the layout reads the version of the server even where it renders nothing
  stubApi({ get: { "/VERSION": "1.0.0" } });
  history.replace("/start");
  registerRestorer(() => history.replace("/"));
});

function renderLayout(options: { route: string; orgDev?: boolean; sidebarTitle?: string }) {
  const user = signedInUser({ orgDev: options.orgDev ?? true });
  return renderAppPageWithActions(<CommonLayout id="layout-x" sidebarTitle={options.sidebarTitle} sidebarItems={items()} />, {
    route: options.route,
    preloadedState: userState(user),
  });
}

describe("CommonLayout", () => {
  it(
    "shows the title and the visible sidebar items and the content of the route",
    () => {
      const { container } = renderLayout({ route: "/a", sidebarTitle: TITLE });
      expect(screen.getByText(TITLE)).toBeInTheDocument();
      expect(screen.getByText("Alpha item")).toBeInTheDocument();
      expect(screen.getByText("Beta item")).toBeInTheDocument();
      expect(screen.getByText("alpha content")).toBeInTheDocument();
      expect(screen.queryByText("beta content")).toBeNull();
      expect(container.querySelector("#layout-x")).not.toBeNull();
    },
    LAYOUT_TIMEOUT
  );

  it(
    "hides an item whose visible function says no for the user",
    () => {
      renderLayout({ route: "/a", orgDev: false });
      expect(screen.getByText("Alpha item")).toBeInTheDocument();
      expect(screen.queryByText("Beta item")).toBeNull();
    },
    LAYOUT_TIMEOUT
  );

  it(
    "selects the item of the current path",
    () => {
      renderLayout({ route: "/b" });
      expect(screen.getByText("Beta item").closest("li")).toHaveClass("ant-menu-item-selected");
      expect(screen.getByText("Alpha item").closest("li")).not.toHaveClass("ant-menu-item-selected");
      expect(screen.getByText("beta content")).toBeInTheDocument();
    },
    LAYOUT_TIMEOUT
  );

  it(
    "selects the item whose path is a prefix of the current path and renders its non exact route",
    () => {
      renderLayout({ route: "/g/details/5" });
      expect(screen.getByText("Gamma item").closest("li")).toHaveClass("ant-menu-item-selected");
      expect(screen.getByText("gamma content")).toBeInTheDocument();
    },
    LAYOUT_TIMEOUT
  );

  it(
    "renders no content for a deeper path of an exact route",
    () => {
      renderLayout({ route: "/a/deeper" });
      expect(screen.queryByText("alpha content")).toBeNull();
    },
    LAYOUT_TIMEOUT
  );

  it(
    "navigates to the path of a clicked item",
    async () => {
      const user = setupUser();
      renderLayout({ route: "/a" });

      await user.click(screen.getByText("Beta item"));

      expect(history.location.pathname).toBe("/b");
    },
    LAYOUT_TIMEOUT
  );

  it(
    "does not navigate when the clicked item is the current one",
    async () => {
      const user = setupUser();
      const push = jest.spyOn(history, "push");
      registerRestorer(() => push.mockRestore());
      renderLayout({ route: "/b" });

      await user.click(screen.getByText("Beta item"));

      expect(push).not.toHaveBeenCalled();
    },
    LAYOUT_TIMEOUT
  );
});
