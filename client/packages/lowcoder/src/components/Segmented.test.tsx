import { render, screen } from "@testing-library/react";
import { setupUser } from "test/user.test.helpers";
import Segmented from "./Segmented";

describe("[Segmented]", () => {
  it("renders the options with the selected one marked and reports a change", async () => {
    const onChange = jest.fn();
    const user = setupUser();
    const { container } = render(<Segmented options={["Grid", "List"]} value="Grid" onChange={onChange} />);
    expect(container.querySelector(".ant-segmented-item-selected")).toHaveTextContent("Grid");

    await user.click(screen.getByText("List"));
    expect(onChange).toHaveBeenCalledWith("List");
  });
});
