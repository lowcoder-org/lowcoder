import { render, screen } from "@testing-library/react";
import { AdminBrand } from "./AdminBrand";

const MATERIAL_ID = "logo-id";

describe("[AdminBrand]", () => {
  it("shows the logo of the branding with the title as its alternative text", () => {
    render(<AdminBrand showName branding={{ config_set: { logo: "https://cdn.example.com/logo.png", standardTitle: "Acme" } } as any} />);
    const logo = screen.getByRole("img", { name: "Acme" });
    expect(logo).toHaveAttribute("src", "https://cdn.example.com/logo.png");
  });

  it("builds the material preview url of the logo of an organization branding", () => {
    render(<AdminBrand showName branding={{ orgId: "org-1", config_set: { logo: MATERIAL_ID } } as any} />);
    const logo = screen.getByRole("img", { name: "Lowcoder" });
    expect(logo.getAttribute("src")).toMatch(new RegExp(`/api/materials/${MATERIAL_ID}\\?type=preview$`));
  });

  it("shows the product mark and name without a branding", () => {
    const { container } = render(<AdminBrand showName />);
    expect(screen.getByTitle("Lowcoder")).toHaveTextContent("Lowcoder");
    expect(container.querySelector(".admin-brand-mark")).toBeInTheDocument();
  });

  it("shows the home logo only when the name is not wanted and there is no title", () => {
    const { container } = render(<AdminBrand showName={false} />);
    expect(container.querySelector(".admin-brand-name")).not.toBeInTheDocument();
    expect(container.querySelector("svg")).toBeInTheDocument();
  });

  it("shows the title of the branding without the product mark", () => {
    const { container } = render(<AdminBrand showName branding={{ config_set: { standardTitle: "Acme Operations" } } as any} />);
    expect(screen.getByTitle("Acme Operations")).toHaveTextContent("Acme Operations");
    expect(container.querySelector(".admin-brand-mark")).not.toBeInTheDocument();
  });

  it("shows the title even when the name is not wanted", () => {
    render(<AdminBrand showName={false} branding={{ config_set: { standardTitle: "Acme Operations" } } as any} />);
    expect(screen.getByTitle("Acme Operations")).toBeInTheDocument();
  });
});
