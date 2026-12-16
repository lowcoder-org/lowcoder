import { act, screen, waitFor, within } from "@testing-library/react";
import { CNMainContent, CNSidebar } from "constants/styleSelectors";
import history from "util/history";
import { stubMatchMedia } from "test/browser.test.helpers";
import { stubApi } from "test/httpBoundary.test.helpers";
import { renderPage } from "test/pageHarness.test.helpers";
import { restoreProperty } from "test/teardown.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { Layout } from "./Layout";

// The menu button is shown by a css media query (max-width: 720px), which jsdom does not evaluate: it is `display: none` here, so
// it has no accessible name and is found by its aria-label. Whether it is rendered at all is decided by the component.
const menuButton = () => screen.getByLabelText("Navigation", { selector: "button" });
const WIDE = 1400;
const NARROW = 600;
const MOBILE_BREAKPOINT = 720;

const Users = () => <div>users page</div>;
const Groups = () => <div>groups page</div>;
const Details = () => <div>details page</div>;

function setWidth(width: number) {
  restoreProperty(window, "innerWidth", Object.getOwnPropertyDescriptor(window, "innerWidth"));
  Object.defineProperty(window, "innerWidth", { configurable: true, writable: true, value: width });
}

const SECTIONS: any[] = [
  {
    title: <h3>Main</h3>,
    items: [
      { routePath: "/admin/users", text: "Users", routeComp: Users },
      { routePath: "/admin/groups", text: "Groups", routeComp: Groups, mobileVisible: false },
    ],
  },
  { title: <h3>Empty</h3>, items: [] },
  {
    title: <h3>Other</h3>,
    items: [{ routePath: "/admin/details", text: "Details", routeComp: Details, routePathExact: false }],
  },
];

function mount(width: number, route = "/admin/users", sections = SECTIONS) {
  stubMatchMedia(false);
  setWidth(width);
  return renderPage(<Layout sections={sections} />, { route });
}

describe("[Layout]", () => {
  let push: jest.SpyInstance;
  beforeEach(() => {
    // the help menu of the header asks for the platform version when it is rendered
    stubApi({ get: { "/VERSION": "v0.0.0-test" } });
    push = jest.spyOn(history, "push").mockImplementation(() => {});
  });
  afterEach(() => push.mockRestore());

  describe("on a wide screen", () => {
    it("shows the desktop sidebar with the sections that have items and the page of the route", () => {
      const { container } = mount(WIDE);
      const sidebar = container.querySelector(`.${CNSidebar}.desktop-only`) as HTMLElement;
      expect(sidebar).toBeInTheDocument();
      expect(within(sidebar).getAllByRole("heading").map((h) => h.textContent)).toEqual(["Main", "Other"]);
      expect(within(sidebar).getAllByRole("button").map((b) => b.textContent)).toEqual(["Users", "Groups", "Details"]);
      expect(container.querySelector(`.${CNMainContent}`)).toHaveTextContent("users page");
    });

    it("has no menu button", () => {
      mount(WIDE);
      expect(screen.queryByLabelText("Navigation", { selector: "button" })).not.toBeInTheDocument();
    });

    it("shows the page of another route", () => {
      mount(WIDE, "/admin/groups");
      expect(screen.getByText("groups page")).toBeInTheDocument();
      expect(screen.queryByText("users page")).not.toBeInTheDocument();
    });

    it("matches a route exactly by default and as a prefix when asked not to", () => {
      const exact = mount(WIDE, "/admin/users/42");
      expect(screen.queryByText("users page")).not.toBeInTheDocument();
      exact.unmount();
      mount(WIDE, "/admin/details/42");
      expect(screen.getByText("details page")).toBeInTheDocument();
    });

    it("renders no page for an unknown route", () => {
      const { container } = mount(WIDE, "/nowhere");
      expect(container.querySelector(`.${CNMainContent}`)).toBeEmptyDOMElement();
    });

    it("navigates through the sidebar", async () => {
      mount(WIDE);
      await setupUser().click(screen.getByRole("button", { name: "Groups" }));
      expect(push).toHaveBeenCalledWith("/admin/groups");
    });
  });

  describe("on a narrow screen", () => {
    it("shows a menu button instead of the desktop sidebar", () => {
      const { container } = mount(NARROW);
      expect(container.querySelector(".desktop-only")).not.toBeInTheDocument();
      expect(menuButton()).toHaveAttribute("aria-expanded", "false");
    });

    it("opens a drawer with the sections and without the items hidden on mobile, and closes it again", async () => {
      const user = setupUser();
      mount(NARROW);
      await user.click(menuButton());
      const drawer = await screen.findByRole("dialog");
      expect(menuButton()).toHaveAttribute("aria-expanded", "true");
      expect(within(drawer).getAllByRole("button").map((b) => b.textContent).filter((t) => ["Users", "Groups", "Details"].includes(t ?? ""))).toEqual([
        "Users",
        "Details",
      ]);
      expect(within(drawer).getAllByRole("heading").map((h) => h.textContent)).toEqual(["Main", "Other"]);

      await user.click(within(drawer).getByRole("button", { name: "Close" }));
      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    });

    it("toggles the drawer with the menu button", async () => {
      const user = setupUser();
      mount(NARROW);
      const button = menuButton();
      await user.click(button);
      await screen.findByRole("dialog");
      await user.click(menuButton());
      expect(menuButton()).toHaveAttribute("aria-expanded", "false");
    });

    it("navigates and closes the drawer when an item is chosen", async () => {
      const user = setupUser();
      mount(NARROW);
      await user.click(menuButton());
      const drawer = await screen.findByRole("dialog");
      await user.click(within(drawer).getByRole("button", { name: "Details" }));
      expect(push).toHaveBeenCalledWith("/admin/details");
      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    });

    it("still shows the page of the route", () => {
      mount(NARROW);
      expect(screen.getByText("users page")).toBeInTheDocument();
    });
  });

  it("switches between the two layouts when the window is resized across the breakpoint", () => {
    const { container } = mount(WIDE);
    expect(container.querySelector(".desktop-only")).toBeInTheDocument();
    act(() => {
      setWidth(MOBILE_BREAKPOINT);
      window.dispatchEvent(new Event("resize"));
    });
    expect(container.querySelector(".desktop-only")).not.toBeInTheDocument();
    expect(menuButton()).toBeInTheDocument();
    act(() => {
      setWidth(MOBILE_BREAKPOINT + 1);
      window.dispatchEvent(new Event("resize"));
    });
    expect(container.querySelector(".desktop-only")).toBeInTheDocument();
  });

  it("stops listening to the window when it is removed", () => {
    const add = jest.spyOn(window, "addEventListener");
    const remove = jest.spyOn(window, "removeEventListener");
    const { unmount } = mount(WIDE);
    const added = add.mock.calls.filter(([type]) => type === "resize").map(([, listener]) => listener);
    expect(added).toHaveLength(1);
    unmount();
    expect(remove).toHaveBeenCalledWith("resize", added[0]);
    add.mockRestore();
    remove.mockRestore();
  });
});
