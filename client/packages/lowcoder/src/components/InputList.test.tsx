import { render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { stubMatchMedia } from "test/browser.test.helpers";
import { setupUser } from "test/user.test.helpers";
import InputList from "./InputList";

function Host(props: { initial?: string[]; onChange: (v: string[]) => void; itemRules?: any[] }) {
  const [value, setValue] = useState(props.initial);
  return (
    <InputList
      value={value}
      placeholder="url"
      itemRules={props.itemRules}
      onChange={(v) => {
        props.onChange(v);
        setValue(v);
      }}
    />
  );
}

describe("[InputList]", () => {
  beforeEach(() => stubMatchMedia(false));

  it("shows one input per value and only the add button for an empty list", () => {
    render(<Host initial={["a", "b"]} onChange={jest.fn()} />);
    expect(screen.getAllByPlaceholderText("url").map((i) => (i as HTMLInputElement).value)).toEqual(["a", "b"]);
    expect(screen.getAllByRole("button", { name: "Remove" })).toHaveLength(2);
  });

  it("starts without inputs when there is no value", () => {
    render(<Host onChange={jest.fn()} />);
    expect(screen.queryAllByPlaceholderText("url")).toHaveLength(0);
    expect(screen.getByRole("button", { name: /Add$/ })).toBeInTheDocument();
  });

  it("adds an empty item and reports the typed text", async () => {
    const onChange = jest.fn();
    const user = setupUser();
    render(<Host onChange={onChange} />);
    await user.click(screen.getByRole("button", { name: /Add$/ }));
    expect(onChange).toHaveBeenLastCalledWith([""]);

    await user.type(screen.getByPlaceholderText("url"), "xy");
    // the lowcoder Input reports a change after its debounce
    await waitFor(() => expect(onChange).toHaveBeenLastCalledWith(["xy"]));
    expect(screen.getByPlaceholderText("url")).toHaveValue("xy");
  });

  it("removes the item whose button was clicked", async () => {
    const onChange = jest.fn();
    render(<Host initial={["a", "b", "c"]} onChange={onChange} />);
    await setupUser().click(screen.getAllByRole("button", { name: "Remove" })[1]);
    expect(onChange).toHaveBeenLastCalledWith(["a", "c"]);
    expect(screen.getAllByPlaceholderText("url").map((i) => (i as HTMLInputElement).value)).toEqual(["a", "c"]);
  });

  it("uses a custom text for the add button", () => {
    render(<InputList addBtnText="Add host" />);
    expect(screen.getByRole("button", { name: /Add host/ })).toBeInTheDocument();
  });

  it("validates each item with the given rules", async () => {
    const user = setupUser();
    render(<Host initial={[""]} onChange={jest.fn()} itemRules={[{ required: true, message: "must not be empty" }]} />);
    await user.type(screen.getByPlaceholderText("url"), "x");
    await user.clear(screen.getByPlaceholderText("url"));
    expect(await screen.findByText("must not be empty")).toBeInTheDocument();
  });
});
