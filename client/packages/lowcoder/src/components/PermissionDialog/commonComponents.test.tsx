import { render, screen } from "@testing-library/react";
import { PermissionItemName, RoleSelectOption, StyledAdminIcon, StyledGroupIcon, StyledLoading } from "./commonComponents";

describe("[commonComponents]", () => {
  it("RoleSelectOption shows the role label", () => {
    render(<RoleSelectOption role="Viewer" />);
    expect(screen.getByText("Viewer")).toBeInTheDocument();
  });

  it("PermissionItemName renders its text", () => {
    render(<PermissionItemName title="Ann">Ann</PermissionItemName>);
    expect(screen.getByTitle("Ann")).toHaveTextContent("Ann");
  });

  it("the group and admin icons render an svg", () => {
    const { container } = render(
      <>
        <StyledGroupIcon $color="#ff0000" $side={20} />
        <StyledAdminIcon $color="#00ff00" />
      </>
    );
    expect(container.querySelectorAll("svg")).toHaveLength(2);
  });

  it("the group icon uses the side it is given, 16 by default", () => {
    const css = () => Array.from(document.querySelectorAll("style")).map((tag) => tag.textContent ?? "").join("");
    const { container, rerender } = render(<StyledGroupIcon $color="#ff0000" />);
    const classOf = (el: Element | null) => (el?.getAttribute("class") ?? "").split(" ").pop() as string;
    const defaultClass = classOf(container.querySelector("svg"));
    expect(css()).toMatch(new RegExp(`\\.${defaultClass}\\{[^}]*width:16px`));
    rerender(<StyledGroupIcon $color="#ff0000" $side={9} />);
    const smallClass = classOf(container.querySelector("svg"));
    expect(css()).toMatch(new RegExp(`\\.${smallClass}\\{[^}]*width:9px`));
  });

  it("StyledLoading renders a loading indicator", () => {
    const { container } = render(<StyledLoading size={18} />);
    expect(container.firstElementChild).toBeInTheDocument();
  });
});
