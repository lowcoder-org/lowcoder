import { act, render, waitFor } from "@testing-library/react";
import { ColorSelect } from "lowcoder-design/src/components/colorSelect";
import { gradientColors } from "lowcoder-design/src/components/colorSelect/colorUtils";
import { setupUser } from "test/user.test.helpers";

const HEX_INPUT = "#rbgcp-hex-input";
const PRESET = (index: number) => `#rbgcp-preset-${index}`;

function block(container: HTMLElement) {
  return container.firstElementChild as HTMLElement;
}

async function pasteHex(user: ReturnType<typeof setupUser>, hex: string) {
  const input = document.querySelector(HEX_INPUT) as HTMLInputElement;
  await user.tripleClick(input);
  await user.paste(hex);
}

describe("[ColorSelect] colour block", () => {
  it("paints the block with a valid colour and with a valid gradient", () => {
    const { container, rerender } = render(<ColorSelect color="rgb(10, 20, 30)" />);
    expect(block(container)).toHaveStyle({ background: "rgb(10, 20, 30)" });
    rerender(<ColorSelect color={gradientColors[0]} />);
    expect(block(container)).toHaveStyle({ background: gradientColors[0] });
  });

  it("falls back to white for a value that is neither a colour nor a gradient", () => {
    const { container } = render(<ColorSelect color="not-a-colour" />);
    expect(block(container)).toHaveStyle({ background: "#FFFFFF" });
  });
});

describe("[ColorSelect] picker", () => {
  it("opens the picker with the current colour on click", async () => {
    const user = setupUser();
    const { container } = render(<ColorSelect color="#ff0000" />);
    expect(document.querySelector(HEX_INPUT)).toBeNull();
    await user.click(block(container));
    const hex = document.querySelector(HEX_INPUT) as HTMLInputElement;
    expect(hex.value).toBe("FF0000");
  });

  it("does not open on click when another trigger is configured", async () => {
    const user = setupUser();
    const { container } = render(<ColorSelect color="#ff0000" trigger="contextMenu" />);
    await user.click(block(container));
    expect(document.querySelector(HEX_INPUT)).toBeNull();
  });

  it("reports a typed hex value as upper case hex through changeColor and dispatch", async () => {
    const user = setupUser();
    const changeColor = jest.fn();
    const dispatch = jest.fn();
    const { container } = render(<ColorSelect color="#ff0000" changeColor={changeColor} dispatch={dispatch} />);
    await user.click(block(container));
    await pasteHex(user, "00ff00");
    await waitFor(() => expect(changeColor).toHaveBeenCalledWith("#00FF00"));
    expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({ value: "#00FF00" }));
  });

  it("works without any callbacks", async () => {
    const user = setupUser();
    const { container } = render(<ColorSelect color="#ff0000" />);
    await user.click(block(container));
    await pasteHex(user, "00ff00");
    expect((document.querySelector(HEX_INPUT) as HTMLInputElement).value).toBe("00FF00");
  });
});

describe("[ColorSelect] throttled reporting", () => {
  const THROTTLE_MS = 200;
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  const advance = (ms: number) =>
    act(() => {
      jest.advanceTimersByTime(ms);
    });

  it("does not report anything while the colour is unchanged, however long it waits", async () => {
    const user = setupUser({ fakeTimers: true });
    const changeColor = jest.fn();
    const { container } = render(<ColorSelect color="#ff0000" changeColor={changeColor} />);
    await user.click(block(container));
    advance(10 * THROTTLE_MS);
    expect(changeColor).not.toHaveBeenCalled();
  });

  it("reports the first change at once and the last change of a burst once the throttle window ends", async () => {
    const user = setupUser({ fakeTimers: true });
    const changeColor = jest.fn();
    const { container } = render(<ColorSelect color="#ff0000" changeColor={changeColor} />);
    await user.click(block(container));

    await pasteHex(user, "00ff00");
    expect(changeColor.mock.calls).toEqual([["#00FF00"]]);

    // a second change inside the window is held back until the window has passed
    await pasteHex(user, "0000ff");
    expect(changeColor.mock.calls).toEqual([["#00FF00"]]);
    advance(THROTTLE_MS - 1);
    expect(changeColor.mock.calls).toEqual([["#00FF00"]]);
    advance(1);
    expect(changeColor.mock.calls).toEqual([["#00FF00"], ["#0000FF"]]);
  });

  it("reports a change after a quiet window at once again", async () => {
    const user = setupUser({ fakeTimers: true });
    const changeColor = jest.fn();
    const { container } = render(<ColorSelect color="#ff0000" changeColor={changeColor} />);
    await user.click(block(container));
    await pasteHex(user, "00ff00");
    advance(THROTTLE_MS + 1);
    await pasteHex(user, "0000ff");
    expect(changeColor.mock.calls).toEqual([["#00FF00"], ["#0000FF"]]);
  });
});

describe("[ColorSelect] presets", () => {
  it("lists only the given presets when gradients are not allowed", async () => {
    const user = setupUser();
    const { container } = render(<ColorSelect color="#ff0000" presetColors={["#112233", "#445566"]} />);
    await user.click(block(container));
    expect(document.querySelector(PRESET(0))).not.toBeNull();
    expect(document.querySelector(PRESET(1))).not.toBeNull();
    expect(document.querySelector(PRESET(2))).toBeNull();
  });

  it("fills the presets up to 16 with gradients when gradients are allowed", async () => {
    const user = setupUser();
    const { container } = render(<ColorSelect color="#ff0000" presetColors={["#112233"]} allowGradient />);
    await user.click(block(container));
    expect(document.querySelectorAll("[id^='rbgcp-preset-'][id$='-wrapper']")).toHaveLength(16);
  });

  it("offers gradient presets alone when no colour presets are given", async () => {
    const user = setupUser();
    const { container } = render(<ColorSelect color="#ff0000" allowGradient />);
    await user.click(block(container));
    expect(document.querySelectorAll("[id^='rbgcp-preset-'][id$='-wrapper']")).toHaveLength(gradientColors.length);
  });

  describe("choosing a preset", () => {
    beforeEach(() => jest.useFakeTimers());
    afterEach(() => jest.useRealTimers());

    it("reports a solid preset as hex and, after the throttle window, a gradient preset as the gradient text", async () => {
      const user = setupUser({ fakeTimers: true });
      const changeColor = jest.fn();
      const { container } = render(
        <ColorSelect color="#ff0000" presetColors={["#112233"]} allowGradient changeColor={changeColor} />
      );
      await user.click(block(container));
      await user.click(document.querySelector(PRESET(0)) as Element);
      expect(changeColor.mock.calls).toEqual([["#112233"]]);

      act(() => {
        jest.advanceTimersByTime(250); // the throttle window of 200ms passes
      });
      await user.click(document.querySelector(PRESET(1)) as Element);
      expect(changeColor.mock.calls).toEqual([["#112233"], [gradientColors[0]]]);
    });
  });
});
