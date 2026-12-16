import { act, fireEvent, render, screen } from "@testing-library/react";
import { createRef, useState } from "react";
import { INPUT_DEFAULT_ONCHANGE_DEBOUNCE } from "constants/perf";
import { TextArea } from "./TextArea";

const TYPING_SETTLE_MS = 100;

describe("[TextArea]", () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it("shows the value and the placeholder", () => {
    render(<TextArea value="hello" placeholder="type here" />);
    expect(screen.getByRole("textbox")).toHaveValue("hello");
    expect(screen.getByPlaceholderText("type here")).toBeInTheDocument();
  });

  it("updates the visible text at once and reports the change after the debounce", () => {
    const onChange = jest.fn();
    render(<TextArea value="" onChange={onChange} />);
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "a" } });
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "ab" } });
    expect(screen.getByRole("textbox")).toHaveValue("ab");
    expect(onChange).not.toHaveBeenCalled();

    act(() => {
      jest.advanceTimersByTime(INPUT_DEFAULT_ONCHANGE_DEBOUNCE);
    });
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange.mock.calls[0][0].target.value).toBe("ab");
  });

  it("reports every change at once without a debounce", () => {
    const onChange = jest.fn();
    render(<TextArea value="" onChange={onChange} debounce={0} />);
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "x" } });
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it("does not throw when the change arrives without a handler", () => {
    render(<TextArea value="" debounce={0} />);
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "x" } });
    expect(screen.getByRole("textbox")).toHaveValue("x");
  });

  it("uses the latest onChange handler for a pending debounced change", () => {
    const first = jest.fn();
    const second = jest.fn();
    const { rerender } = render(<TextArea value="" onChange={first} />);
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "q" } });
    rerender(<TextArea value="" onChange={second} />);
    act(() => {
      jest.advanceTimersByTime(INPUT_DEFAULT_ONCHANGE_DEBOUNCE);
    });
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });

  it("adopts a new value from outside once typing has settled, but not while the user types", () => {
    // the host only changes its value through the buttons, so every prop update is a different external value
    function Host() {
      const [value, setValue] = useState("start");
      return (
        <>
          <TextArea value={value} />
          <button onClick={() => setValue("outside 1")}>first</button>
          <button onClick={() => setValue("outside 2")}>second</button>
        </>
      );
    }
    render(<Host />);
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "typed" } });
    act(() => {
      jest.advanceTimersByTime(INPUT_DEFAULT_ONCHANGE_DEBOUNCE);
    });
    // the change was just reported: the typing marker is set, a different value from outside must not overwrite the text
    fireEvent.click(screen.getByText("first"));
    expect(screen.getByRole("textbox")).toHaveValue("typed");

    act(() => {
      jest.advanceTimersByTime(TYPING_SETTLE_MS);
    });
    fireEvent.click(screen.getByText("second"));
    expect(screen.getByRole("textbox")).toHaveValue("outside 2");
  });

  it("forwards its ref to the textarea", () => {
    const ref = createRef<any>();
    render(<TextArea ref={ref} value="r" />);
    expect(ref.current?.resizableTextArea?.textArea).toBe(screen.getByRole("textbox"));
  });
});
