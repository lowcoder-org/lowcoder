import { render, screen } from "@testing-library/react";
import { CNSidebar } from "constants/styleSelectors";
import { AdminSidebar } from "./AdminSidebar";

describe("[AdminSidebar]", () => {
  it("renders its children in a sider", () => {
    const { container } = render(<AdminSidebar className={CNSidebar}>entries</AdminSidebar>);
    const sider = container.querySelector(".ant-layout-sider") as HTMLElement;
    expect(sider).toHaveClass(CNSidebar);
    expect(sider).toHaveTextContent("entries");
  });

  it("takes the colours of the admin theme variables", () => {
    const { container } = render(<AdminSidebar>entries</AdminSidebar>);
    const sider = container.querySelector(".ant-layout-sider") as HTMLElement;
    const css = Array.from(document.querySelectorAll("style")).map((tag) => tag.textContent ?? "").join("\n");
    const rules = sider.className.split(" ").flatMap((name) => css.match(new RegExp(`\\.${name}[^{]*\\{[^}]*\\}`, "g")) ?? []).join("").replace(/\s+/g, "");
    expect(rules).toContain("background:var(--admin-sidebar,#f8f3fb)");
    expect(rules).toContain("border-right:1pxsolidvar(--admin-line)");
    expect(screen.getByText("entries")).toBeInTheDocument();
  });
});
