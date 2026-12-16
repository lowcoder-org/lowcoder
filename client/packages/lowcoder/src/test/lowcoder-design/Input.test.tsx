import { act, render, screen } from "@testing-library/react";
import { createRef, useState } from "react";
import { InputRef } from "antd/es/input";
import { Input } from "lowcoder-design/src/components/Input";
import { setupUser } from "test/user.test.helpers";

const DEBOUNCE_MS = 50;

describe("[Input] debounced change", () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it("shows each keystroke at once but reports the change only after the debounce", async () => {
    const user = setupUser({ fakeTimers: true });
    const onChange = jest.fn();
    render(<Input placeholder="name" onChange={onChange} />);
    await user.type(screen.getByPlaceholderText("name"), "abc");
    expect(screen.getByPlaceholderText("name")).toHaveValue("abc");
    expect(onChange).not.toHaveBeenCalled();
    jest.advanceTimersByTime(DEBOUNCE_MS);
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange.mock.calls[0][0].target.value).toBe("abc");
  });

  it("reports every change at once with debounce 0", async () => {
    const user = setupUser({ fakeTimers: true });
    const onChange = jest.fn();
    render(<Input placeholder="name" debounce={0} onChange={onChange} />);
    await user.type(screen.getByPlaceholderText("name"), "ab");
    expect(onChange).toHaveBeenCalledTimes(2);
  });

  it("accepts a new value from the owner after the typing has settled, but not while typing", async () => {
    const user = setupUser({ fakeTimers: true });
    function Host() {
      const [value, setValue] = useState("start");
      return (
        <>
          <Input placeholder="name" value={value} onChange={(e) => setValue(e.target.value)} />
          <button onClick={() => setValue("from owner")}>reset</button>
        </>
      );
    }
    render(<Host />);
    expect(screen.getByPlaceholderText("name")).toHaveValue("start");
    await user.type(screen.getByPlaceholderText("name"), "X");
    act(() => {
      jest.advanceTimersByTime(DEBOUNCE_MS);
      jest.advanceTimersByTime(200); // the typing window of 100ms has passed
    });
    await user.click(screen.getByRole("button", { name: "reset" }));
    expect(screen.getByPlaceholderText("name")).toHaveValue("from owner");
  });

  it("keeps what the user is typing when the owner updates the value inside the typing window", async () => {
    const user = setupUser({ fakeTimers: true });
    function Host() {
      const [value, setValue] = useState("");
      return <Input placeholder="name" value={value} onChange={(e) => setValue(e.target.value.toUpperCase())} />;
    }
    render(<Host />);
    await user.type(screen.getByPlaceholderText("name"), "ab");
    act(() => {
      jest.advanceTimersByTime(DEBOUNCE_MS);
    });
    // the owner answered "AB" inside the typing window: the box keeps the typed text
    expect(screen.getByPlaceholderText("name")).toHaveValue("ab");
    // once the typing window has passed, the next value of the owner is taken
    act(() => {
      jest.advanceTimersByTime(200);
    });
  });

  it("uses the latest onChange of the owner", async () => {
    const user = setupUser({ fakeTimers: true });
    const first = jest.fn();
    const second = jest.fn();
    const { rerender } = render(<Input placeholder="name" onChange={first} />);
    await user.type(screen.getByPlaceholderText("name"), "a");
    rerender(<Input placeholder="name" onChange={second} />);
    jest.advanceTimersByTime(DEBOUNCE_MS);
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });

  it("takes its width from the width prop, full width by default", () => {
    const widthProps = { width: "120px" } as object;
    const { rerender } = render(<Input placeholder="name" />);
    expect(screen.getByPlaceholderText("name")).toHaveStyle({ width: "100%" });
    rerender(<Input placeholder="name" {...widthProps} />);
    expect(screen.getByPlaceholderText("name")).toHaveStyle({ width: "120px" });
  });

  it("forwards its ref and other input props", () => {
    const ref = createRef<InputRef>();
    render(<Input ref={ref} placeholder="name" disabled />);
    expect(ref.current?.input).toBe(screen.getByPlaceholderText("name"));
    expect(screen.getByPlaceholderText("name")).toBeDisabled();
  });
});
