import { NotificationPlacements } from "antd/es/notification/interface";
import { placementOptions, textFormatOptions, TOAST_TEXT_FORMATS } from "./toastConstants";

describe("placementOptions", () => {
  test("offers every placement antd supports, in antd's order", () => {
    const result = placementOptions.map((option) => option.value);
    console.log("input", NotificationPlacements, "result", result);
    expect(result).toEqual(NotificationPlacements);
  });

  test("labels every placement differently", () => {
    const result = placementOptions.map((option) => option.label);
    console.log("input", placementOptions.map((option) => option.value), "result", result);
    expect(new Set(result).size).toBe(NotificationPlacements.length);
  });
});

describe("textFormatOptions", () => {
  test("offers plain text and markdown", () => {
    const result = textFormatOptions.map((option) => [option.value, option.label]);
    console.log("input", TOAST_TEXT_FORMATS, "result", result);
    expect(result).toEqual([
      [TOAST_TEXT_FORMATS.TEXT, "Plain Text"],
      [TOAST_TEXT_FORMATS.MARKDOWN, "Markdown"],
    ]);
  });
});
