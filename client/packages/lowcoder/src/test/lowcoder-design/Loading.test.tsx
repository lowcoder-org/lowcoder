import { render } from "@testing-library/react";
import { LightLoading, Loading, WhiteLoading } from "lowcoder-design/src/components/Loading";

const DEFAULT_ROWS = 4;

function rowCount(container: HTMLElement) {
  return container.querySelectorAll(".ant-skeleton-paragraph > li").length;
}

describe("[Loading] skeleton", () => {
  it("shows an active skeleton with the default number of rows", () => {
    const { container } = render(<Loading />);
    expect(container.querySelector(".ant-skeleton-active")).not.toBeNull();
    expect(rowCount(container)).toBe(DEFAULT_ROWS);
  });

  // explicit values around the rounding boundaries of floor(height * 8 / 35)
  it.each([
    [4, 0],
    [5, 1],
    [34, 7],
    [35, 8],
    [36, 8],
    [69, 15],
    [70, 16],
    [350, 80],
  ])("a component height of %ipx gives %i skeleton rows", (height, rows) => {
    const { container } = render(<Loading compHeight={height} />);
    expect(rowCount(container)).toBe(rows);
  });

  it("treats a height of 0 as no height and keeps the default rows", () => {
    const { container } = render(<Loading compHeight={0} />);
    expect(rowCount(container)).toBe(DEFAULT_ROWS);
  });

  it("forwards className and style to the wrapper", () => {
    const { container } = render(<Loading className="my-loading" style={{ minHeight: "50px" }} />);
    const wrapper = container.firstElementChild as HTMLElement;
    expect(wrapper).toHaveClass("my-loading");
    expect(wrapper).toHaveStyle({ minHeight: "50px" });
  });
});

describe("[Loading] variants", () => {
  it.each([
    ["LightLoading", LightLoading],
    ["WhiteLoading", WhiteLoading],
  ])("%s renders the skeleton and honours the height and class it is given", (_name, Variant) => {
    const { container } = render(<Variant compHeight={70} className="variant" />);
    expect(rowCount(container)).toBe(16);
    expect(container.firstElementChild).toHaveClass("variant");
  });
});
