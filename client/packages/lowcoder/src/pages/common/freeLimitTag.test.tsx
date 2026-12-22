import { render, screen } from "@testing-library/react";
import { trans } from "i18n";
import FreeLimitTag, { NewTag, ReadonlyTag } from "./freeLimitTag";

describe("freeLimitTag", () => {
  it("FreeLimitTag shows the given text", () => {
    render(<FreeLimitTag text="Pro only" />);
    expect(screen.getByText("Pro only")).toBeInTheDocument();
  });

  it("FreeLimitTag falls back to the translated free limit text", () => {
    render(<FreeLimitTag />);
    expect(screen.getByText(trans("freeLimit"))).toBeInTheDocument();
  });

  it("NewTag shows New", () => {
    render(<NewTag />);
    expect(screen.getByText("New")).toBeInTheDocument();
  });

  it("ReadonlyTag shows the translated read only label in the grey color", () => {
    render(<ReadonlyTag />);
    const tag = screen.getByText(trans("queryLibrary.readOnly"));
    expect(tag).toHaveStyle({ color: "#8B8FA3" });
  });
});
