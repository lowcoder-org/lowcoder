import { act, fireEvent, render, screen } from "@testing-library/react";
import { stubMatchMedia } from "test/browser.test.helpers";
import ThemeSettingsCompStyles from "./ThemeSettingsCompStyles";

const DEBOUNCE_MS = 500;

// key, label, icon file, placeholder
const LENGTH_FIELDS: Array<[string, string, string, string]> = [
  ["radius", "Border Radius", "rounded-corner.svg", "2px"],
  ["cardRadius", "Border Radius", "rounded-corner.svg", "2px"],
  ["borderWidth", "Border Width", "space.svg", "1px"],
  ["borderStyle", "Border Style", "separator.svg", "solid"],
  ["margin", "Margin", "icon-expand.svg", "3px"],
  ["padding", "Padding", "icon-compress.svg", "3px"],
  ["containerHeaderPadding", "Header Padding", "icon-compress.svg", "3px"],
  ["containerSiderPadding", "Sider Padding", "icon-compress.svg", "3px"],
  ["containerFooterPadding", "Footer Padding", "icon-compress.svg", "3px"],
  ["containerBodyPadding", "Body Padding", "icon-compress.svg", "3px"],
  ["opacity", "Opacity", "contrast-drop-2-line.svg", "1"],
  ["boxShadow", "Box Shadow", "shadow-line.svg", "0px 0px 0px"],
  ["animationIterationCount", "Animation Iteration Count", "refresh-line.svg", "0"],
  ["animation", "Animation", "star-smile-line.svg", "none"],
  ["animationDelay", "Animation Delay", "timer-flash-line.svg", "0s"],
  ["animationDuration", "Animation Duration", "timer-2-line.svg", "0s"],
  ["textSize", "Text Size", "font-size.svg", "14px"],
  ["textWeight", "Text Weight", "bold.svg", "normal"],
  ["fontFamily", "Font Family", "font-sans-serif.svg", "sans-serif"],
  ["textDecoration", "Text Decoration", "underline.svg", "none"],
  ["textTransform", "Text Transform", "font-size-2.svg", "none"],
  ["fontStyle", "Font Style", "italic.svg", "normal"],
  ["backgroundImage", "Background Image", "image-s.svg", ""],
  ["headerBackgroundImage", "Background Image", "image-s.svg", ""],
  ["footerBackgroundImage", "Background Image", "image-s.svg", ""],
  ["backgroundImageRepeat", "Background Repeat", "image-s.svg", "no-repeat"],
  ["headerBackgroundImageRepeat", "Background Image Repeat", "image-s.svg", "no-repeat"],
  ["footerBackgroundImageRepeat", "Background Image Repeat", "image-s.svg", "no-repeat"],
  ["rotation", "Rotation", "clockwise-line.svg", "0deg"],
  ["direction", "Direction", "icon-expand.svg", "0 0 1 1"],
  ["detailSize", "Detail Size", "icon-expand.svg", "24px 12px"],
  ["chartOpacity", "Opacity", "contrast-drop-2-line.svg", "1"],
  ["chartBoxShadow", "Box Shadow", "shadow-line.svg", "1px 1px 1px"],
  ["chartBorderStyle", "Border Style", "separator.svg", "solid"],
  ["chartBorderRadius", "Border Radius", "rounded-corner.svg", "1px"],
  ["chartBorderWidth", "Border Width", "space.svg", "1px"],
  ["chartTextSize", "Text Size", "font-size.svg", "14px"],
  ["chartTextWeight", "Text Weight", "bold.svg", "normal"],
  ["chartFontFamily", "Font Family", "font-sans-serif.svg", "Arial"],
  ["chartFontStyle", "Font Style", "italic.svg", "normal"],
];

const COLOUR_FIELDS: Array<[string, string]> = [
  ["boxShadowColor", "Shadow Color"],
  ["chartBackgroundColor", "Background Color"],
  ["chartGradientColor", "Gradient Color"],
  ["chartShadowColor", "Shadow Color"],
  ["chartBorderColor", "Border Color"],
  ["chartTextColor", "Text Color"],
  ["text", "Text"],
  ["background", "Background Color"],
];

/** Options a length field has but no icon and no placeholder for. */
const PLAIN_FIELDS: Array<[string, string]> = [
  ["backgroundImageSize", "Background Size"],
  ["headerBackgroundImageSize", "Background Image Size"],
];

function mount(styleOptions: string[], defaultStyle: Record<string, string>, configChange = jest.fn()) {
  stubMatchMedia(false);
  const element = (cb: jest.Mock) => <ThemeSettingsCompStyles styleOptions={styleOptions} defaultStyle={defaultStyle} configChange={cb} />;
  const view = render(element(configChange));
  return { ...view, configChange, rerender: (cb: jest.Mock) => view.rerender(element(cb)) };
}

const input = () => screen.getByRole("textbox") as HTMLInputElement;
/** A colour field has no icon and sits in a box without margin; a length field has an icon box and a placeholder. */
const isColourField = (container: HTMLElement) => (container.querySelector(".config-input") as HTMLElement).style.margin === "0px";
const iconFile = (container: HTMLElement) => container.querySelector("svg")?.textContent;

describe("[ThemeSettingsCompStyles]", () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it.each(LENGTH_FIELDS)("%s: is a length field labelled %p with the icon %p and the placeholder %p", (key, label, icon, placeholder) => {
    const { container } = mount([key], { [key]: "start" });
    expect(screen.getByText(label)).toBeInTheDocument();
    expect(iconFile(container)).toBe(icon);
    expect(input()).toHaveAttribute("placeholder", placeholder);
    expect(input()).toHaveValue("start");
    expect(isColourField(container)).toBe(false);
  });

  it.each(COLOUR_FIELDS)("%s: is a colour field labelled %p", (key, label) => {
    const { container } = mount([key], { [key]: "#123456" });
    expect(screen.getByText(label)).toBeInTheDocument();
    expect(iconFile(container)).toBeUndefined();
    expect(input()).toHaveValue("#123456");
    expect(isColourField(container)).toBe(true);
  });

  it.each(PLAIN_FIELDS)("%s: is a length field labelled %p without icon and placeholder", (key, label) => {
    const { container } = mount([key], { [key]: "cover" });
    expect(screen.getByText(label)).toBeInTheDocument();
    expect(iconFile(container)).toBeUndefined();
    expect(input()).toHaveAttribute("placeholder", "");
    expect(input()).toHaveValue("cover");
    expect(isColourField(container)).toBe(false);
  });

  it("lists the options in the order given", () => {
    const { container } = mount(["margin", "opacity", "text"], { margin: "1", opacity: "2", text: "#fff" });
    expect(Array.from(container.querySelectorAll(".name")).map((n) => n.textContent)).toEqual(["Margin", "Opacity", "Text"]);
  });

  it("shows no field without options", () => {
    const { container } = mount([], {});
    expect(container.querySelectorAll("input")).toHaveLength(0);
  });

  it.each([
    ["a length field", "margin", "3px", "9px"],
    ["a colour field", "text", "#111111", "#222222"],
  ])("reports the whole style 500 ms after an edit of %s", (_name, key, start, typed) => {
    const { configChange } = mount([key, "opacity"], { [key]: start, opacity: "1" });
    fireEvent.change(screen.getAllByRole("textbox")[0], { target: { value: typed } });
    expect(screen.getAllByRole("textbox")[0]).toHaveValue(typed);
    act(() => {
      jest.advanceTimersByTime(DEBOUNCE_MS - 1);
    });
    expect(configChange).not.toHaveBeenCalled();
    act(() => {
      jest.advanceTimersByTime(1);
    });
    expect(configChange).toHaveBeenCalledTimes(1);
    expect(configChange).toHaveBeenCalledWith({ [key]: typed, opacity: "1" });
  });

  it("reports one merged style for several quick edits", () => {
    const { configChange } = mount(["margin", "padding"], { margin: "1px", padding: "2px" });
    const [margin, padding] = screen.getAllByRole("textbox");
    fireEvent.change(margin, { target: { value: "5px" } });
    act(() => {
      jest.advanceTimersByTime(200);
    });
    fireEvent.change(padding, { target: { value: "6px" } });
    act(() => {
      jest.advanceTimersByTime(DEBOUNCE_MS);
    });
    expect(configChange).toHaveBeenCalledTimes(1);
    expect(configChange).toHaveBeenCalledWith({ margin: "5px", padding: "6px" });
  });

  it("does not change the style it was given", () => {
    const given = { margin: "1px" };
    mount(["margin"], given);
    fireEvent.change(input(), { target: { value: "8px" } });
    expect(given).toEqual({ margin: "1px" });
  });

  it("reports an option the style does not have yet as a new key", () => {
    const { configChange } = mount(["opacity"], {});
    expect(input()).toHaveValue("");
    fireEvent.change(input(), { target: { value: "0.5" } });
    act(() => {
      jest.advanceTimersByTime(DEBOUNCE_MS);
    });
    expect(configChange).toHaveBeenCalledWith({ opacity: "0.5" });
  });

  it("reports to the newest callback once the callback was replaced", () => {
    const first = jest.fn();
    const second = jest.fn();
    const { rerender } = mount(["margin"], { margin: "1px" }, first);
    rerender(second);
    fireEvent.change(input(), { target: { value: "4px" } });
    act(() => {
      jest.advanceTimersByTime(DEBOUNCE_MS);
    });
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledWith({ margin: "4px" });
  });

  describe("options that are measures but are listed as colour fields", () => {
    // COV-DEF-204: isColorStyle does not exclude gap and lineHeight (plans/coverage-defects.md)
    it("renders gap and lineHeight with their label and the stored value (fix agnostic)", () => {
      mount(["gap", "lineHeight"], { gap: "8px", lineHeight: "1.5" });
      expect(screen.getByText("Border Radius")).toBeInTheDocument();
      expect(screen.getByText("Line Height")).toBeInTheDocument();
      expect(screen.getAllByRole("textbox").map((i) => (i as HTMLInputElement).value)).toEqual(["8px", "1.5"]);
    });

    describe.each([
      ["gap", "8px", "rounded-corner.svg", "2px"],
      ["lineHeight", "1.5", "line-height.svg", ""],
    ])("%s", (key, value, icon, placeholder) => {
      let container: HTMLElement;
      beforeEach(() => {
        ({ container } = mount([key], { [key]: value }));
      });

      it.failing(`COV-DEF-204 ${key} is a length field with its own icon`, () => {
        expect(isColourField(container)).toBe(false);
        expect(iconFile(container)).toBe(icon);
        expect(input()).toHaveAttribute("placeholder", placeholder);
      });
    });
  });
});
