import { render, screen } from "@testing-library/react";
import { trans } from "i18n";
import { PropertyViewDocLink } from "./propertyViewDocLink";

describe("PropertyViewDocLink", () => {
  const HREF = "https://docs.example.test/page";

  it("shows a link to the page, opening in a new tab", () => {
    render(<PropertyViewDocLink href={HREF} />);
    const link = screen.getByRole("link", { name: new RegExp(trans("comp.menuViewDocs")) });
    expect(link).toHaveAttribute("href", HREF);
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
  });

  it("shows nothing for a link without an address", () => {
    const { container } = render(<PropertyViewDocLink href="" />);
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
    // the padded box stays, it only has no link in it
    expect(container.textContent).toBe("");
  });
});
