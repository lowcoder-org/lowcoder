import { render, screen } from "@testing-library/react";
import { Search } from "lowcoder-design/src/components/Search";
import { setupUser } from "test/user.test.helpers";

describe("[Search]", () => {
  it("reports the change event of the typed text", async () => {
    const user = setupUser();
    const onChange = jest.fn();
    render(<Search value="" onChange={onChange} placeholder="find" />);
    await user.type(screen.getByPlaceholderText("find"), "q");
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange.mock.calls[0][0].target.value).toBe("q");
  });

  it("calls onEnterPress with the current value on Enter only", async () => {
    const user = setupUser();
    const onEnterPress = jest.fn();
    render(<Search value="query" onChange={jest.fn()} onEnterPress={onEnterPress} placeholder="find" />);
    await user.type(screen.getByPlaceholderText("find"), "a");
    expect(onEnterPress).not.toHaveBeenCalled();
    await user.type(screen.getByPlaceholderText("find"), "{Enter}");
    expect(onEnterPress).toHaveBeenCalledTimes(1);
    expect(onEnterPress).toHaveBeenCalledWith("query");
  });

  it("ignores Enter without an onEnterPress handler", async () => {
    const user = setupUser();
    render(<Search value="query" onChange={jest.fn()} placeholder="find" />);
    await user.type(screen.getByPlaceholderText("find"), "{Enter}");
    expect(screen.getByPlaceholderText("find")).toHaveValue("query");
  });

  it("shows the search icon and respects disabled", () => {
    render(<Search value="" onChange={jest.fn()} placeholder="find" disabled />);
    expect(screen.getByText("icon-Search.svg")).toBeInTheDocument();
    expect(screen.getByPlaceholderText("find")).toBeDisabled();
  });
});
