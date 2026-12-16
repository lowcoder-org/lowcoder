import { act, render } from "@testing-library/react";
import { LoadingBarHideTrigger } from "util/hideLoading";

describe("LoadingBarHideTrigger", () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => {
    jest.useRealTimers();
    document.getElementById("loading")?.remove();
  });
  const addLoading = () => {
    const node = document.body.appendChild(document.createElement("div"));
    node.id = "loading";
    node.style.opacity = "1";
    return node;
  };

  it("fades the loading element out after 300 ms and renders nothing", () => {
    const loading = addLoading();
    const { container } = render(<LoadingBarHideTrigger />);
    expect(container).toBeEmptyDOMElement();
    act(() => {
      jest.advanceTimersByTime(299);
    });
    expect(loading.style.opacity).toBe("1");
    act(() => {
      jest.advanceTimersByTime(1);
    });
    expect(loading.style.opacity).toBe("0");
  });

  it("does nothing when there is no loading element", () => {
    render(<LoadingBarHideTrigger />);
    expect(() => act(() => jest.advanceTimersByTime(300))).not.toThrow();
  });
});
