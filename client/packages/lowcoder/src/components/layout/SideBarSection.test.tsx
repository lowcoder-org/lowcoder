import { screen } from "@testing-library/react";
import { Route } from "react-router-dom";
import { CNSidebarSection } from "constants/styleSelectors";
import history from "util/history";
import { renderPage } from "test/pageHarness.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { SideBarItemType, SideBarSection } from "./SideBarSection";

const Page = () => null;
const item = (routePath: string, text: string, extra: Partial<SideBarItemType> = {}): SideBarItemType => ({
  routePath,
  text,
  routeComp: Page,
  ...extra,
});

const state = (extra: any = {}) => ({ ui: { users: { user: { username: "ann", orgDev: true } }, ...extra } }) as any;

function mount(props: Parameters<typeof SideBarSection>[0], route = "/admin/users", preloadedState = state()) {
  return renderPage(<SideBarSection {...props} />, { route, preloadedState });
}

describe("[SideBarSection]", () => {
  let push: jest.SpyInstance;
  beforeEach(() => {
    push = jest.spyOn(history, "push").mockImplementation(() => {});
  });
  afterEach(() => push.mockRestore());

  it("renders the title and one button per visible item and carries the section class", () => {
    const { container } = mount({ title: <h3>Admin</h3>, items: [item("/admin/users", "Users"), item("/admin/groups", "Groups")] });
    expect(screen.getByRole("heading", { name: "Admin" })).toBeInTheDocument();
    expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual(["Users", "Groups"]);
    expect(container.firstElementChild).toHaveClass(CNSidebarSection);
  });

  it("marks the item of the current path as selected", () => {
    mount({ items: [item("/admin/users", "Users"), item("/admin/groups", "Groups")] });
    expect(screen.getByRole("button", { name: "Users" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("button", { name: "Groups" })).not.toHaveAttribute("aria-current");
  });

  it("uses the selection rule of an item over the default one", () => {
    const onSelected = jest.fn((routePath: string, currentPath: string) => currentPath.startsWith(routePath));
    mount({ items: [item("/admin", "Admin area", { onSelected })] }, "/admin/users/42");
    expect(onSelected).toHaveBeenCalledWith("/admin", "/admin/users/42");
    expect(screen.getByRole("button")).toHaveAttribute("aria-current", "page");
  });

  it("hides the items that are not visible for the user and the applications, and asks with both", () => {
    const visible = jest.fn(({ user }: any) => user.orgDev);
    const hidden = jest.fn(() => false);
    mount(
      { items: [item("/a", "Shown", { visible }), item("/b", "Hidden", { visible: hidden })] },
      "/",
      state({ application: { applicationList: [{ applicationId: "x", applicationStatus: "NORMAL" }] } })
    );
    expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual(["Shown"]);
    expect(visible).toHaveBeenCalledWith(
      expect.objectContaining({
        user: expect.objectContaining({ username: "ann" }),
        applications: [expect.objectContaining({ applicationId: "x" })],
      })
    );
  });

  it("drops the section class when no item is visible", () => {
    const { container } = mount({ items: [item("/a", "Hidden", { visible: () => false })] });
    expect(container.firstElementChild).not.toHaveClass(CNSidebarSection);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("applies the style of the section", () => {
    const { container } = mount({ items: [item("/a", "A")], style: { marginTop: "9px" } });
    expect(container.firstElementChild).toHaveStyle({ marginTop: "9px" });
  });

  it("navigates to the route of an item that is not the current one and tells the parent", async () => {
    const onItemClick = jest.fn();
    mount({ items: [item("/admin/users", "Users"), item("/admin/groups", "Groups")], onItemClick });
    await setupUser().click(screen.getByRole("button", { name: "Groups" }));
    expect(push).toHaveBeenCalledWith("/admin/groups");
    expect(onItemClick).toHaveBeenCalledTimes(1);
  });

  it("does not navigate to the route it is already on", async () => {
    const onItemClick = jest.fn();
    mount({ items: [item("/admin/users", "Users")], onItemClick });
    await setupUser().click(screen.getByRole("button", { name: "Users" }));
    expect(push).not.toHaveBeenCalled();
    expect(onItemClick).toHaveBeenCalledTimes(1);
  });

  it("calls the click handler of an item instead of navigating", async () => {
    const onClick = jest.fn();
    mount({ items: [item("/admin/groups", "Groups", { onClick })] });
    await setupUser().click(screen.getByRole("button", { name: "Groups" }));
    expect(onClick).toHaveBeenCalledWith("");
    expect(push).not.toHaveBeenCalled();
  });

  it("works without an item click handler of the parent", async () => {
    mount({ items: [item("/admin/groups", "Groups")] });
    await setupUser().click(screen.getByRole("button", { name: "Groups" }));
    expect(push).toHaveBeenCalledWith("/admin/groups");
  });

  it("gives the colours of the workspace branding to the selected item", () => {
    const branding = {
      orgId: "org-1",
      config_set: { adminSidebarActiveBgColor: "#112233", adminSidebarActiveFontColor: "#445566" },
    };
    mount(
      { items: [item("/admin/users", "Users")] },
      "/admin/users",
      state({ users: { user: { currentOrgId: "org-1" } }, enterprise: { workspaceBranding: branding } })
    );
    const button = screen.getByRole("button");
    const css = Array.from(document.querySelectorAll("style")).map((tag) => tag.textContent ?? "").join("\n");
    const rules = button.className.split(" ").flatMap((name) => css.match(new RegExp(`\\.${name}[^{]*\\{[^}]*\\}`, "g")) ?? []).join("");
    expect(rules).toContain("background:#112233");
    expect(rules).toContain("color:#445566");
  });
});
