import { createRef } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { TacoImage } from "lowcoder-design/src/components/image";
import { DEFAULT_IMG_URL } from "lowcoder-design/src/util/stringUtils";
import { setupUser } from "test/user.test.helpers";

const SRC = "https://example.test/pic.png";

function img() {
  return screen.getByRole("img") as HTMLImageElement;
}

describe("[TacoImage]", () => {
  it("renders the source with size, class and style, not draggable and with a same-origin referrer policy", () => {
    render(<TacoImage src={SRC} width={120} height="60px" className="pic" style={{ opacity: 0.5 }} />);
    expect(img()).toHaveAttribute("src", SRC);
    expect(img()).toHaveAttribute("width", "120");
    expect(img()).toHaveAttribute("height", "60px");
    expect(img()).toHaveClass("pic");
    expect(img()).toHaveStyle({ opacity: "0.5" });
    expect(img()).toHaveAttribute("draggable", "false");
    expect(img()).toHaveAttribute("referrerpolicy", "same-origin");
  });

  it("reports a click, and does not fail without a handler", async () => {
    const user = setupUser();
    const onClick = jest.fn();
    const { rerender } = render(<TacoImage src={SRC} onClick={onClick} />);
    await user.click(img());
    expect(onClick).toHaveBeenCalledTimes(1);
    rerender(<TacoImage src={SRC} />);
    await user.click(img());
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("swaps in the default picture when the source fails to load", () => {
    render(<TacoImage src="https://example.test/broken.png" />);
    fireEvent.error(img());
    expect(img()).toHaveAttribute("src", DEFAULT_IMG_URL);
  });

  it("draws the border and radius of its style option, and none without one", () => {
    const { rerender } = render(<TacoImage src={SRC} $style={{ border: "rgb(1, 2, 3)", radius: "6px" }} />);
    expect(img()).toHaveStyle({ border: "1px solid rgb(1, 2, 3)", borderRadius: "6px" });
    rerender(<TacoImage src={SRC} />);
    expect(img().style.border).toBe("");
    expect(getComputedStyle(img()).borderRadius).toBe("");
  });

  it("hands the element to imgRef", () => {
    const ref = createRef<HTMLImageElement>();
    render(<TacoImage src={SRC} imgRef={ref} />);
    expect(ref.current).toBe(img());
  });
});
