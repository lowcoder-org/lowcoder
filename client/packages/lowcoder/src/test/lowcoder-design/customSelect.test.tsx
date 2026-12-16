import { render, screen } from "@testing-library/react";
import { createRef } from "react";
import { CustomSelect } from "lowcoder-design/src/components/customSelect";
import { stubElementSizes, stubMatchMedia } from "test/browser.test.helpers";
import { setupUser } from "test/user.test.helpers";

beforeEach(() => {
  stubMatchMedia(false);
  stubElementSizes(300);
});

const options = () => (
  <>
    <CustomSelect.Option value="a">Alpha</CustomSelect.Option>
    <CustomSelect.Option value="b">Bravo</CustomSelect.Option>
  </>
);

describe("[CustomSelect]", () => {
  it("lists its options and reports the chosen value", async () => {
    const user = setupUser();
    const onChange = jest.fn();
    render(<CustomSelect onChange={onChange}>{options()}</CustomSelect>);
    await user.click(screen.getByRole("combobox"));
    await user.click(await screen.findByText("Bravo"));
    expect(onChange.mock.calls[0][0]).toBe("b");
  });

  it("shows the pack-up icon as the suffix", () => {
    render(<CustomSelect>{options()}</CustomSelect>);
    expect(screen.getByText("icon-Pack-up.svg")).toBeInTheDocument();
  });

  it("puts the popup under the default class, or under the one given", async () => {
    const user = setupUser();
    const { unmount } = render(<CustomSelect>{options()}</CustomSelect>);
    await user.click(screen.getByRole("combobox"));
    expect(document.querySelector(".custom-ant-select-dropdown")).not.toBeNull();
    unmount();
    render(<CustomSelect popupClassName="my-popup">{options()}</CustomSelect>);
    await user.click(screen.getByRole("combobox"));
    expect(document.querySelector(".my-popup")).not.toBeNull();
  });

  it("draws a visible border by default and a transparent one with border", () => {
    const { rerender } = render(<CustomSelect>{options()}</CustomSelect>);
    const selector = () => document.querySelector(".ant-select-selector") as HTMLElement;
    expect(getComputedStyle(selector()).border).not.toBe("1px solid transparent");
    rerender(<CustomSelect border>{options()}</CustomSelect>);
    expect(getComputedStyle(selector()).border).toBe("1px solid transparent");
  });

  it("applies the class name to its wrapper and hands the wrapper to a ref", () => {
    const ref = createRef<HTMLDivElement>();
    const { container } = render(
      <CustomSelect className="outer" ref={ref}>
        {options()}
      </CustomSelect>
    );
    expect(container.firstElementChild).toHaveClass("outer");
    expect(ref.current).toBe(container.firstElementChild);
  });
});
