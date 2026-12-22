import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { CNSidebarItem } from "constants/styleSelectors";
import { setupUser } from "test/user.test.helpers";
import { SideBarItem, SideBarItemProps } from "./SideBarItem";

function mount(props: Partial<SideBarItemProps> & { text?: SideBarItemProps["text"] }, route = "/admin/users") {
  return render(
    <MemoryRouter initialEntries={[route]}>
      <SideBarItem text="Users" {...props} />
    </MemoryRouter>
  );
}

describe("[SideBarItem]", () => {
  it("renders a button with the text and the sidebar item class", () => {
    mount({});
    const button = screen.getByRole("button", { name: "Users" });
    expect(button).toHaveAttribute("type", "button");
    expect(button).toHaveClass(CNSidebarItem);
  });

  it("marks the selected item as the current page and no other", () => {
    mount({ selected: true });
    expect(screen.getByRole("button")).toHaveAttribute("aria-current", "page");
  });

  it("does not mark an item that is not selected", () => {
    mount({ selected: false });
    expect(screen.getByRole("button")).not.toHaveAttribute("aria-current");
  });

  it("reports a click with the current path", async () => {
    const onClick = jest.fn();
    mount({ onClick }, "/admin/groups");
    await setupUser().click(screen.getByRole("button"));
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(onClick).toHaveBeenCalledWith("/admin/groups");
  });

  it("can be clicked without a handler", async () => {
    mount({});
    await setupUser().click(screen.getByRole("button"));
    expect(screen.getByRole("button")).toBeInTheDocument();
  });

  it("renders the icon before the text and tells it whether the item is selected", () => {
    const Icon = jest.fn((props: any) => <svg data-testid="icon" data-selected={String(props.selected)} style={props.style} />);
    mount({ icon: Icon, selected: true });
    const button = screen.getByRole("button");
    expect(button.firstElementChild).toBe(screen.getByTestId("icon"));
    expect(screen.getByTestId("icon")).toHaveAttribute("data-selected", "true");
    expect(screen.getByTestId("icon")).toHaveStyle({ marginRight: "8px" });
  });

  it("renders a text component and tells it whether the item is selected", () => {
    const Text = ({ selected }: { selected?: boolean }) => <span>{selected ? "Users (here)" : "Users"}</span>;
    const { unmount } = mount({ text: Text, selected: true });
    expect(screen.getByRole("button", { name: "Users (here)" })).toBeInTheDocument();
    unmount();
    mount({ text: Text, selected: false });
    expect(screen.getByRole("button", { name: "Users" })).toBeInTheDocument();
  });

  it("renders an empty button for an empty text", () => {
    mount({ text: undefined });
    expect(screen.getByRole("button")).toBeEmptyDOMElement();
  });

  it("applies the style it is given", () => {
    mount({ style: { opacity: 0.5 } });
    expect(screen.getByRole("button")).toHaveStyle({ opacity: "0.5" });
  });

  it("renders the small and the medium size differently and takes colours for the selected state", () => {
    const medium = mount({ selected: true });
    const mediumClass = screen.getByRole("button").className;
    medium.unmount();
    const small = mount({ size: "small", selected: true, selectedBgColor: "#123456", selectedFontColor: "#abcdef" });
    const smallButton = screen.getByRole("button");
    expect(smallButton.className).not.toEqual(mediumClass);
    const css = Array.from(document.querySelectorAll("style")).map((tag) => tag.textContent ?? "").join("\n");
    const rules = smallButton.className.split(" ").flatMap((name) => css.match(new RegExp(`\\.${name}[^{]*\\{[^}]*\\}`, "g")) ?? []).join("");
    expect(rules).toContain("height:36px");
    expect(rules).toContain("background:#123456");
    expect(rules).toContain("color:#abcdef");
    small.unmount();
  });
});
