import { render, screen } from "@testing-library/react";
import {
  BlockGrayLabel,
  BlockLabel,
  CollapseLabel,
  CollapseLink,
  CollapseTitle,
  CommonErrorLabel,
  TextLabel,
} from "lowcoder-design/src/components/Label";

describe("[Label] plain labels", () => {
  it.each([
    ["TextLabel", TextLabel],
    ["BlockGrayLabel", BlockGrayLabel],
    ["BlockLabel", BlockLabel],
  ])("%s renders its text", (_name, Component) => {
    render(<Component label="the text" />);
    expect(screen.getByText("the text")).toBeInTheDocument();
  });

  it("BlockGrayLabel is grey with the default top margin", () => {
    render(<BlockGrayLabel label="gray" />);
    expect(screen.getByText("gray")).toHaveStyle({ color: "#8b8fa3", marginTop: "8px" });
  });
});

describe("[Label] collapse titles", () => {
  it("CollapseTitle uses the defaults: dark grey text, 23px line, normal weight", () => {
    render(<CollapseTitle label="title" />);
    expect(screen.getByText("title")).toHaveStyle({ color: "#333333", lineHeight: "23px", fontWeight: "normal" });
  });

  it("CollapseTitle takes colour, line height, weight for a parent and inline style", () => {
    render(<CollapseTitle label="title" color="rgb(1, 2, 3)" lineHeight={30} hasChild style={{ letterSpacing: "2px" }} />);
    expect(screen.getByText("title")).toHaveStyle({
      color: "rgb(1, 2, 3)",
      lineHeight: "30px",
      fontWeight: "600",
      letterSpacing: "2px",
    });
  });

  it("CollapseLabel is selectable text on a 21px line, CollapseLink a 19px line", () => {
    render(
      <>
        <CollapseLabel label="label" color="rgb(4, 5, 6)" />
        <CollapseLink label="link" />
      </>
    );
    expect(screen.getByText("label")).toHaveStyle({ userSelect: "text", lineHeight: "21px", color: "rgb(4, 5, 6)" });
    expect(screen.getByText("link")).toHaveStyle({ lineHeight: "19px" });
  });
});

describe("[Label] CommonErrorLabel", () => {
  it("defaults to 12px and takes a custom size", () => {
    const { rerender } = render(<CommonErrorLabel>oops</CommonErrorLabel>);
    expect(screen.getByText("oops")).toHaveStyle({ fontSize: "12px", lineHeight: "12px" });
    rerender(<CommonErrorLabel $fontSize={16}>oops</CommonErrorLabel>);
    expect(screen.getByText("oops")).toHaveStyle({ fontSize: "16px", lineHeight: "16px" });
  });
});
