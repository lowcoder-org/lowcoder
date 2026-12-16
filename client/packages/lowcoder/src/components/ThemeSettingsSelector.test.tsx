import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { stubMatchMedia } from "test/browser.test.helpers";
import { setupUser } from "test/user.test.helpers";
import ThemeSettingsSelector from "./ThemeSettingsSelector";

type Props = Partial<Parameters<typeof ThemeSettingsSelector>[0]>;

function mount(props: Props & { themeSettingKey: string }) {
  stubMatchMedia(false);
  const configChange = jest.fn();
  const element = (p: Props) => <ThemeSettingsSelector configChange={configChange} {...(p as any)} />;
  const view = render(element(props));
  return { ...view, configChange, rerender: (p: Props) => view.rerender(element({ ...props, ...p })) };
}

const textbox = () => screen.getByRole("textbox") as HTMLInputElement;
const spinbutton = () => screen.getByRole("spinbutton") as HTMLInputElement;
/** The change is reported through a zero-delay debounce: run every pending timer, then nothing is left to wait for. */
function flushDebounce() {
  act(() => {
    jest.runOnlyPendingTimers();
  });
}
const lastChange = (configChange: jest.Mock) => configChange.mock.calls[configChange.mock.calls.length - 1][0];

/** Edit the text, then leave the field (blur) or press enter, as a user does. */
function typeAndBlur(input: HTMLInputElement, text: string) {
  fireEvent.change(input, { target: { value: text } });
  fireEvent.blur(input);
}
function typeAndEnter(input: HTMLInputElement, text: string) {
  fireEvent.change(input, { target: { value: text } });
  fireEvent.keyUp(input, { key: "Enter" });
}

describe("[ThemeSettingsSelector] header", () => {
  it("shows the name, the variable name and the description", () => {
    mount({ themeSettingKey: "radius", name: "Corner radius", desc: "How round it is", radius: "4px" });
    expect(screen.getByText("Corner radius")).toBeInTheDocument();
    expect(screen.getByText("(radius)")).toBeInTheDocument();
    expect(screen.getByText("How round it is")).toBeInTheDocument();
  });

  it("hides the variable name on request", () => {
    mount({ themeSettingKey: "radius", name: "Corner radius", showVarName: false, radius: "4px" });
    expect(screen.queryByText("(radius)")).not.toBeInTheDocument();
  });

  it.each(["showDataLoadingIndicators", "showComponentLoadingIndicators"])("shows no heading for %s", (key) => {
    const { container } = mount({ themeSettingKey: key, name: "Show loaders", desc: "d" });
    expect(container.querySelector(".text-desc")).not.toBeInTheDocument();
    expect(screen.getByText("Show loaders")).toBeInTheDocument();
  });

  it("passes the class name on to the item", () => {
    const { container } = mount({ themeSettingKey: "radius", className: "my-item" });
    expect(container.firstElementChild).toHaveClass("my-item");
  });
});

afterEach(() => jest.useRealTimers());

describe("[ThemeSettingsSelector] colour", () => {
  it("reports a valid initial colour once, after the debounce", async () => {
    const { configChange } = mount({ themeSettingKey: "primary", color: "#ff0000" });
    expect(configChange).not.toHaveBeenCalled();
    await waitFor(() => expect(configChange).toHaveBeenCalledTimes(1));
    expect(configChange).toHaveBeenCalledWith({ themeSettingKey: "primary", color: "#ff0000" });
    expect(textbox()).toHaveValue("#ff0000");
  });

  it("does not report an initial colour that is not valid", async () => {
    jest.useFakeTimers();
    const { configChange } = mount({ themeSettingKey: "primary", color: "not-a-colour" });
    flushDebounce();
    expect(configChange).not.toHaveBeenCalled();
  });

  it("reports a typed valid colour and ignores one that is not valid", async () => {
    const { configChange } = mount({ themeSettingKey: "primary", color: "#ff0000" });
    await waitFor(() => expect(configChange).toHaveBeenCalledTimes(1));
    jest.useFakeTimers();

    fireEvent.change(textbox(), { target: { value: "#00ff00" } });
    expect(textbox()).toHaveValue("#00ff00");
    await waitFor(() => expect(lastChange(configChange)).toEqual({ themeSettingKey: "primary", color: "#00ff00" }));

    configChange.mockClear();
    fireEvent.change(textbox(), { target: { value: "#00ff0" } });
    expect(textbox()).toHaveValue("#00ff0");
    flushDebounce();
    expect(configChange).not.toHaveBeenCalled();
  });

  it.each([
    ["on blur", typeAndBlur],
    ["on enter", typeAndEnter],
  ])("puts back the saved colour when the text is not a colour %s", async (_name, leave) => {
    const { configChange } = mount({ themeSettingKey: "primary", color: "#ff0000" });
    await waitFor(() => expect(configChange).toHaveBeenCalledTimes(1));
    leave(textbox(), "garbage");
    expect(textbox()).toHaveValue("#ff0000");
    expect(configChange).toHaveBeenCalledTimes(1);
  });

  it("puts back the saved colour when the field is emptied and left", async () => {
    const { configChange } = mount({ themeSettingKey: "primary", color: "#ff0000" });
    await waitFor(() => expect(configChange).toHaveBeenCalledTimes(1));
    typeAndBlur(textbox(), "");
    expect(textbox()).toHaveValue("#ff0000");
  });

  it("follows the colour of its props", async () => {
    const { configChange, rerender } = mount({ themeSettingKey: "primary", color: "#ff0000" });
    await waitFor(() => expect(configChange).toHaveBeenCalledTimes(1));
    rerender({ color: "#0000ff" });
    expect(textbox()).toHaveValue("#0000ff");
    await waitFor(() => expect(lastChange(configChange)).toEqual({ themeSettingKey: "primary", color: "#0000ff" }));
  });

  it.each(["canvas", "primarySurface", "textDark"])("renders the colour field for %s", async (key) => {
    const { configChange } = mount({ themeSettingKey: key, color: "#123456" });
    expect(textbox()).toHaveValue("#123456");
    await waitFor(() => expect(configChange).toHaveBeenCalledWith({ themeSettingKey: key, color: "#123456" }));
  });

  describe("fix agnostic precondition of COV-DEF-202", () => {
    it("reports a colour name as typed, before the field is left", async () => {
      const { configChange } = mount({ themeSettingKey: "primary", color: "#0000ff" });
      await waitFor(() => expect(configChange).toHaveBeenCalledTimes(1));
      configChange.mockClear();
      fireEvent.change(textbox(), { target: { value: "red" } });
      await waitFor(() => expect(configChange).toHaveBeenCalledTimes(1));
      expect(lastChange(configChange).color).toMatch(/^(red|#ff0000)$/i);
    });
  });

  describe("leaving the field with a valid colour name", () => {
    let configChange: jest.Mock;
    beforeEach(async () => {
      ({ configChange } = mount({ themeSettingKey: "primary", color: "#0000ff" }));
      await waitFor(() => expect(configChange).toHaveBeenCalledTimes(1));
      fireEvent.change(textbox(), { target: { value: "red" } });
      await waitFor(() => expect(configChange).toHaveBeenCalledTimes(2));
      fireEvent.blur(textbox());
    });

    // COV-DEF-202: colorInputBlur never normalises a valid colour (plans/coverage-defects.md)
    it.failing("COV-DEF-202 keeps a valid colour and reports it as hex on blur", () => {
      expect(textbox()).toHaveValue("#ff0000");
      expect(lastChange(configChange)).toEqual({ themeSettingKey: "primary", color: "#ff0000" });
    });
  });
});

describe("[ThemeSettingsSelector] lengths", () => {
  const BLUR_CASES = {
    radius: { prop: "radius", fallback: "0", cases: [["", "0"], ["0", "0"], ["5", "5px"], ["12px", "12px"], ["50%", "50%"], ["abc", "0"], ["5em", "0"]] },
    margin: { prop: "margin", fallback: "3px", cases: [["", "0"], ["0", "0"], ["7", "7px"], ["8px", "8px"], ["10%", "10%"], ["abc", "3px"], ["2rem", "3px"]] },
    padding: { prop: "padding", fallback: "3px", cases: [["", "0"], ["0", "0"], ["9", "9px"], ["6px", "6px"], ["30%", "30%"], ["abc", "3px"], ["1pt", "3px"]] },
  } as const;

  describe.each(Object.entries(BLUR_CASES))("%s", (key, { prop, cases }) => {
    it.each(cases)("turns %p into %p when the field is left", (typed, expected) => {
      const { configChange } = mount({ themeSettingKey: key, [prop]: "4px" } as any);
      typeAndBlur(textbox(), typed);
      expect(configChange).toHaveBeenCalledTimes(1);
      expect(configChange).toHaveBeenCalledWith({ themeSettingKey: key, [prop]: expected });
      expect(textbox()).toHaveValue(expected);
    });

    it("applies the same rule on enter", () => {
      const { configChange } = mount({ themeSettingKey: key, [prop]: "4px" } as any);
      typeAndEnter(textbox(), "11");
      expect(configChange).toHaveBeenCalledWith({ themeSettingKey: key, [prop]: "11px" });
    });

    it("ignores other keys", () => {
      const { configChange } = mount({ themeSettingKey: key, [prop]: "4px" } as any);
      fireEvent.change(textbox(), { target: { value: "11" } });
      fireEvent.keyUp(textbox(), { key: "a" });
      expect(configChange).not.toHaveBeenCalled();
      expect(textbox()).toHaveValue("11");
    });

    it("follows the value of its props", () => {
      const { rerender } = mount({ themeSettingKey: key, [prop]: "4px" } as any);
      rerender({ [prop]: "20px" } as any);
      expect(textbox()).toHaveValue("20px");
    });
  });
});

describe("[ThemeSettingsSelector] border", () => {
  it.each([
    ["", "solid"],
    ["dashed", "dashed"],
  ])("turns %p into the border style %p when the field is left", (typed, expected) => {
    const { configChange } = mount({ themeSettingKey: "borderStyle", borderStyle: "dotted" });
    expect(textbox()).toHaveValue("dotted");
    typeAndBlur(textbox(), typed);
    expect(configChange).toHaveBeenCalledWith({ themeSettingKey: "borderStyle", borderStyle: expected });
    expect(textbox()).toHaveValue(expected);
  });

  it("applies the border style on enter and follows its props", () => {
    const { configChange, rerender } = mount({ themeSettingKey: "borderStyle", borderStyle: "dotted" });
    typeAndEnter(textbox(), "double");
    expect(configChange).toHaveBeenCalledWith({ themeSettingKey: "borderStyle", borderStyle: "double" });
    rerender({ borderStyle: "groove" });
    expect(textbox()).toHaveValue("groove");
  });

  it.each([
    ["", "0"],
    ["0", "0"],
    ["3", "3px"],
    ["4px", "4px"],
    ["10%", "10%"],
    ["wide", "1px"],
  ])("reports the border width %p as %p", (typed, expected) => {
    const { configChange } = mount({ themeSettingKey: "borderWidth", borderWidth: "1px" });
    typeAndBlur(textbox(), typed);
    expect(configChange).toHaveBeenCalledTimes(1);
    expect(configChange).toHaveBeenCalledWith({ themeSettingKey: "borderWidth", borderWidth: expected });
  });

  it("applies the border width on enter and follows its props", () => {
    const { configChange, rerender } = mount({ themeSettingKey: "borderWidth", borderWidth: "1px" });
    typeAndEnter(textbox(), "2");
    expect(configChange).toHaveBeenCalledWith({ themeSettingKey: "borderWidth", borderWidth: "2px" });
    rerender({ borderWidth: "6px" });
    expect(textbox()).toHaveValue("6px");
  });

  describe("leaving the border width field with a bare number", () => {
    beforeEach(() => {
      mount({ themeSettingKey: "borderWidth", borderWidth: "1px" });
      typeAndBlur(textbox(), "3");
    });

    // COV-DEF-203: the border width field keeps the typed text, not the saved value (plans/coverage-defects.md)
    it.failing("COV-DEF-203 shows the saved value, as the other length fields do", () => {
      expect(textbox()).toHaveValue("3px");
    });
  });
});

describe("[ThemeSettingsSelector] font", () => {
  it.each([
    ["", "Roboto, sans-serif"],
    ["Arial, sans-serif", "Arial, sans-serif"],
  ])("turns %p into %p when the field is left", (typed, expected) => {
    const { configChange } = mount({ themeSettingKey: "fontFamily", fontFamily: "Georgia" });
    expect(textbox()).toHaveValue("Georgia");
    typeAndBlur(textbox(), typed);
    expect(configChange).toHaveBeenCalledWith({ themeSettingKey: "fontFamily", fontFamily: expected });
    expect(textbox()).toHaveValue(expected);
  });

  it("applies the font on enter and follows its props", () => {
    const { configChange, rerender } = mount({ themeSettingKey: "fontFamily", fontFamily: "Georgia" });
    typeAndEnter(textbox(), "Tahoma");
    expect(configChange).toHaveBeenCalledWith({ themeSettingKey: "fontFamily", fontFamily: "Tahoma" });
    rerender({ fontFamily: "Verdana" });
    expect(textbox()).toHaveValue("Verdana");
  });
});

describe("[ThemeSettingsSelector] loading indicators", () => {
  it.each([
    ["showComponentLoadingIndicators", "Component loaders"],
    ["showDataLoadingIndicators", "Data loaders"],
  ])("toggles %s and reports the new state", async (key, label) => {
    const { configChange, rerender } = mount({ themeSettingKey: key, name: label, [key]: false } as any);
    const toggle = screen.getByRole("switch");
    expect(toggle).not.toBeChecked();
    await setupUser().click(toggle);
    expect(toggle).toBeChecked();
    expect(configChange).toHaveBeenCalledWith({ themeSettingKey: key, [key]: true });

    rerender({ [key]: false } as any);
    expect(screen.getByRole("switch")).toBeChecked();
    rerender({ [key]: undefined } as any);
    expect(screen.getByRole("switch")).not.toBeChecked();
  });

  it("selects the data loading indicator", async () => {
    const { configChange, rerender } = mount({ themeSettingKey: "dataLoadingIndicator", dataLoadingIndicator: "spinner" });
    expect(screen.getByRole("radio", { name: "Spinner" })).toBeChecked();
    await setupUser().click(screen.getByText("Skeleton"));
    expect(configChange).toHaveBeenCalledWith({ themeSettingKey: "dataLoadingIndicator", dataLoadingIndicator: "skeleton" });
    expect(screen.getByRole("radio", { name: "Skeleton" })).toBeChecked();

    rerender({ dataLoadingIndicator: "skeleton" });
    rerender({ dataLoadingIndicator: "spinner" });
    expect(screen.getByRole("radio", { name: "Spinner" })).toBeChecked();
  });
});

describe("[ThemeSettingsSelector] grid", () => {
  /** Moves the slider handle with the keyboard; the value is committed on key up. */
  function nudge(key: string) {
    const handle = screen.getByRole("slider");
    fireEvent.keyDown(handle, { key, keyCode: key === "ArrowRight" ? 39 : 37 });
    fireEvent.keyUp(handle, { key, keyCode: key === "ArrowRight" ? 39 : 37 });
    return handle;
  }

  it.each([
    ["gridColumns", "gridColumns", "24", "25", { min: "8", max: "48" }],
    ["gridRowHeight", "gridRowHeight", "8", "9", { min: "4", max: "100" }],
  ])("%s: moves the slider within its limits and reports the committed value", (key, prop, start, moved, limits) => {
    const { configChange } = mount({ themeSettingKey: key, [prop]: start } as any);
    const handle = screen.getByRole("slider");
    expect(handle).toHaveAttribute("aria-valuemin", limits.min);
    expect(handle).toHaveAttribute("aria-valuemax", limits.max);
    expect(handle).toHaveAttribute("aria-valuenow", start);

    nudge("ArrowRight");
    expect(screen.getByRole("slider")).toHaveAttribute("aria-valuenow", moved);
    expect(configChange).toHaveBeenCalledWith({ themeSettingKey: key, [prop]: moved });
  });

  it.each([
    ["gridColumns", "24"],
    ["gridRowHeight", "8"],
  ])("%s: starts at the default when no value is given", (key, fallback) => {
    mount({ themeSettingKey: key });
    expect(screen.getByRole("slider")).toHaveAttribute("aria-valuenow", fallback);
  });

  it("gridColumns: follows the value of its props", () => {
    const { rerender } = mount({ themeSettingKey: "gridColumns", gridColumns: "24" });
    rerender({ gridColumns: "30" });
    expect(screen.getByRole("slider")).toHaveAttribute("aria-valuenow", "30");
  });

  it("gridRowCount: reports the count of rows when the field is left", () => {
    const { configChange } = mount({ themeSettingKey: "gridRowCount", gridRowCount: 10 });
    expect(spinbutton()).toHaveValue(10);
    fireEvent.change(spinbutton(), { target: { value: "25" } });
    expect(spinbutton()).toHaveValue(25);
    fireEvent.blur(spinbutton());
    expect(configChange).toHaveBeenCalledWith({ themeSettingKey: "gridRowCount", gridRowCount: 25 });
  });

  it("gridRowCount: an empty field means unlimited rows", () => {
    const { configChange } = mount({ themeSettingKey: "gridRowCount", gridRowCount: 10 });
    fireEvent.change(spinbutton(), { target: { value: "" } });
    fireEvent.blur(spinbutton());
    expect(configChange).toHaveBeenCalledWith({ themeSettingKey: "gridRowCount", gridRowCount: Infinity });
  });

  it("gridRowCount: applies the count on enter and ignores other keys, and follows its props", () => {
    const { configChange, rerender } = mount({ themeSettingKey: "gridRowCount", gridRowCount: 10 });
    fireEvent.change(spinbutton(), { target: { value: "3" } });
    fireEvent.keyUp(spinbutton(), { key: "a" });
    expect(configChange).not.toHaveBeenCalled();
    fireEvent.keyUp(spinbutton(), { key: "Enter" });
    expect(configChange).toHaveBeenCalledWith({ themeSettingKey: "gridRowCount", gridRowCount: 3 });
    rerender({ gridRowCount: 40 });
    expect(spinbutton()).toHaveValue(40);
  });

  it.each([
    ["gridPaddingX", "gridPaddingX"],
    ["gridPaddingY", "gridPaddingY"],
  ])("%s: reports the padding as a number and an empty field as zero", (key, prop) => {
    const { configChange, rerender } = mount({ themeSettingKey: key, [prop]: 5 } as any);
    expect(spinbutton()).toHaveValue(5);
    fireEvent.change(spinbutton(), { target: { value: "12" } });
    fireEvent.blur(spinbutton());
    expect(configChange).toHaveBeenLastCalledWith({ themeSettingKey: key, [prop]: 12 });

    fireEvent.change(spinbutton(), { target: { value: "" } });
    expect(spinbutton()).toHaveValue(null);
    fireEvent.keyUp(spinbutton(), { key: "Enter" });
    expect(configChange).toHaveBeenLastCalledWith({ themeSettingKey: key, [prop]: 0 });

    rerender({ [prop]: 9 } as any);
    expect(spinbutton()).toHaveValue(9);
  });

  it("gridPadding: ignores other keys than enter", () => {
    const { configChange } = mount({ themeSettingKey: "gridPaddingX", gridPaddingX: 5 });
    fireEvent.change(spinbutton(), { target: { value: "7" } });
    fireEvent.keyUp(spinbutton(), { key: "Tab" });
    expect(configChange).not.toHaveBeenCalled();
  });

  describe.each([
    ["gridBgImage", "https://example.com/bg.png", "https://example.com/other.png"],
    ["gridBgImageRepeat", "repeat-x", "repeat-y"],
    ["gridBgImageSize", "contain", "100px"],
    ["gridBgImagePosition", "top", "left"],
    ["gridBgImageOrigin", "border-box", "content-box"],
  ])("%s", (key, initial, typed) => {
    it("reports the typed text when the field is left or enter is pressed", () => {
      const { configChange } = mount({ themeSettingKey: key, [key]: initial } as any);
      expect(textbox()).toHaveValue(initial);
      typeAndBlur(textbox(), typed);
      expect(configChange).toHaveBeenLastCalledWith({ themeSettingKey: key, [key]: typed });
      expect(textbox()).toHaveValue(typed);

      typeAndEnter(textbox(), initial);
      expect(configChange).toHaveBeenLastCalledWith({ themeSettingKey: key, [key]: initial });
    });

    it("ignores other keys", () => {
      const { configChange } = mount({ themeSettingKey: key, [key]: initial } as any);
      fireEvent.change(textbox(), { target: { value: typed } });
      fireEvent.keyUp(textbox(), { key: "Shift" });
      expect(configChange).not.toHaveBeenCalled();
    });
  });

  it.each([
    ["gridBgImageRepeat", "no-repeat"],
    ["gridBgImageSize", "cover"],
    ["gridBgImagePosition", "center"],
    ["gridBgImageOrigin", "padding-box"],
  ])("%s: shows the default when the field is emptied and left", (key, fallback) => {
    mount({ themeSettingKey: key, [key]: "x" } as any);
    typeAndBlur(textbox(), "");
    expect(textbox()).toHaveValue(fallback);
  });
});
