import { fireEvent, render, screen } from "@testing-library/react";
import ProfileImage from "./profileImage";

const SOURCE = "https://cdn.example.com/avatar.png";

describe("ProfileImage", () => {
  it("shows the initials taken from the tail of the name when there is no source", () => {
    render(<ProfileImage userName="Alice Bob Carol" />);
    expect(screen.getByText("BC")).toBeInTheDocument();
    expect(screen.queryByRole("img")).toBeNull();
  });

  it("shows the title and sizes the wrapper by the side", () => {
    const { container } = render(<ProfileImage userName="Alice Bob" side={50} />);
    const wrapper = container.firstChild as HTMLElement;
    expect(wrapper).toHaveAttribute("title", "Alice Bob");
    expect(wrapper).toHaveStyle({ width: "50px", height: "50px" });
  });

  it("renders the image of the source and no initials", () => {
    const { container } = render(<ProfileImage userName="Alice Bob" source={SOURCE} />);
    const img = container.querySelector("img") as HTMLImageElement;
    expect(img).not.toBeNull();
    expect(img.src).toBe(SOURCE);
    expect(screen.queryByText("AB")).toBeNull();
  });

  it("falls back to the initials when the image fails to load", () => {
    const { container } = render(<ProfileImage userName="Alice Bob" source={SOURCE} />);
    const img = container.querySelector("img") as HTMLImageElement;
    fireEvent.error(img);
    expect(container.querySelector("img")).toBeNull();
    expect(screen.getByText("AB")).toBeInTheDocument();
  });

  it("renders the svg when there is no source but an svg is given", () => {
    render(<ProfileImage userName="Alice Bob" svg={<svg data-testid="custom-svg" />} />);
    expect(screen.getByTestId("custom-svg")).toBeInTheDocument();
    expect(screen.queryByText("AB")).toBeNull();
  });

  it("scales the initials of a small font size", () => {
    render(<ProfileImage userName="Alice Bob" fontSize={9} />);
    expect(screen.getByText("AB")).toBeInTheDocument();
  });

  it("applies the given className and style", () => {
    const { container } = render(<ProfileImage userName="Alice Bob" className="avatar-x" style={{ cursor: "pointer" }} />);
    const wrapper = container.firstChild as HTMLElement;
    expect(wrapper).toHaveClass("avatar-x");
    expect(wrapper).toHaveStyle({ cursor: "pointer" });
  });
});
