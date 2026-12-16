import { act, render, screen } from "@testing-library/react";
import { useState } from "react";
import { setupUser } from "test/user.test.helpers";

const TYPED = "hello";
const DEBOUNCE_MS = 300;

function Form() {
  const [value, setValue] = useState("");
  const [saved, setSaved] = useState("");
  const [clicks, setClicks] = useState(0);
  return (
    <>
      <input aria-label="name" value={value} onChange={(event) => setValue(event.target.value)} />
      <button onClick={() => setTimeout(() => setSaved(value), DEBOUNCE_MS)}>save</button>
      <button onClick={() => setClicks((count) => count + 1)}>count</button>
      <output>clicks:{clicks}</output>
      <output>saved:{saved}</output>
    </>
  );
}

describe("setupUser", () => {
  it("types and clicks with real timers", async () => {
    const user = setupUser();
    render(<Form />);
    await user.type(screen.getByLabelText("name"), TYPED);
    expect(screen.getByLabelText("name")).toHaveValue(TYPED);
    await user.click(screen.getByRole("button", { name: "count" }));
    await user.click(screen.getByRole("button", { name: "count" }));
    expect(screen.getByText("clicks:2")).toBeInTheDocument();
  });

  describe("with fake timers", () => {
    beforeEach(() => jest.useFakeTimers());
    afterEach(() => jest.useRealTimers());

    it("types, clicks and lets the app's timer run when advanceTimers is wired", async () => {
      const user = setupUser({ fakeTimers: true });
      render(<Form />);
      await user.type(screen.getByLabelText("name"), TYPED);
      await user.click(screen.getByRole("button", { name: "save" }));
      expect(screen.getByText("saved:")).toBeInTheDocument();
      act(() => {
        jest.advanceTimersByTime(DEBOUNCE_MS);
      });
      expect(screen.getByText(`saved:${TYPED}`)).toBeInTheDocument();
    });
  });
});
