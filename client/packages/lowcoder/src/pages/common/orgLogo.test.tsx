import { fireEvent, render, screen } from "@testing-library/react";
import OrgImage from "./orgLogo";

const SOURCE = "https://cdn.example.com/org.png";

describe("OrgImage", () => {
  it("shows the initials taken from the head of the organization name when there is no source", () => {
    render(<OrgImage orgName="Acme Corporation Ltd" />);
    expect(screen.getByText("AC")).toBeInTheDocument();
  });

  it("shows an empty initials span for an organization without a name", () => {
    const { container } = render(<OrgImage />);
    expect(container.querySelector("span")?.textContent).toBe("");
  });

  it("renders the image of the source", () => {
    const { container } = render(<OrgImage orgName="Acme" source={SOURCE} />);
    const img = container.querySelector("img") as HTMLImageElement;
    expect(img.src).toBe(SOURCE);
    expect(screen.queryByText("A")).toBeNull();
  });

  it("falls back to the initials when the image cannot load", () => {
    const { container } = render(<OrgImage orgName="Acme Corporation" source={SOURCE} />);
    fireEvent.error(container.querySelector("img") as HTMLImageElement);
    expect(container.querySelector("img")).toBeNull();
    expect(screen.getByText("AC")).toBeInTheDocument();
  });
});
