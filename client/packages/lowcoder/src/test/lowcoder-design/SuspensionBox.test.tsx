import { render, screen } from "@testing-library/react";
import { SuspensionBox } from "lowcoder-design/src/components/SuspensionBox";
import { setupUser } from "test/user.test.helpers";

describe("[SuspensionBox]", () => {
  it("renders title, content and footer, and a close icon only when onClose is given", async () => {
    const user = setupUser();
    const onClose = jest.fn();
    const { rerender } = render(
      <SuspensionBox title="Settings" content={<p>body</p>} footer={<i>foot</i>} onClose={onClose} />
    );
    expect(screen.getByText("Settings")).toBeInTheDocument();
    expect(screen.getByText("body")).toBeInTheDocument();
    expect(screen.getByText("foot")).toBeInTheDocument();
    await user.click(screen.getByText("icon-flokclose.svg"));
    expect(onClose).toHaveBeenCalledTimes(1);

    rerender(<SuspensionBox title="Settings" content={<p>body</p>} />);
    expect(screen.queryByText("icon-flokclose.svg")).not.toBeInTheDocument();
  });

  it("applies the requested width, defaulting to 312px", () => {
    const { rerender, container } = render(<SuspensionBox title="t" content="c" />);
    expect(container.firstChild).toHaveStyle({ width: "312px" });
    rerender(<SuspensionBox title="t" content="c" width={500} />);
    expect(container.firstChild).toHaveStyle({ width: "500px" });
  });

  it("wraps the content in a scroll area limited to contentMaxHeight when scrollable", () => {
    const { container, rerender } = render(<SuspensionBox title="t" content={<p>body</p>} scrollable contentMaxHeight={120} />);
    expect(container.querySelector(".simplebar-content-wrapper")).not.toBeNull();
    expect(container.querySelector(".simplebar-content-wrapper")).toContainElement(screen.getByText("body"));
    expect(container.querySelector("[data-simplebar]")).toHaveStyle({ maxHeight: "120px" });
    rerender(<SuspensionBox title="t" content={<p>body</p>} />);
    expect(container.querySelector(".simplebar-content-wrapper")).toBeNull();
    expect(screen.getByText("body")).toBeInTheDocument();
  });
});
