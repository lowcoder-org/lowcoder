import { fireEvent, screen, waitFor } from "@testing-library/react";
import { sectionNames } from "lowcoder-design";
import { trans } from "i18n";
import { ColorPickerComp } from "comps/comps/mediaComp/colorPickerComp";
import { presets } from "comps/comps/mediaComp/colorPickerConstants";
import { mountComp, renderCompView, renderPropertyView } from "test/compHarness.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { firedEvents, recordedEvents } from "test/displayComps/displayComps.test.helpers";

jest.mock("copy-to-clipboard");

const DEFAULT_COLOR = "#3377FF";

describe("ColorPickerComp view", () => {
  it("shows the default value as upper-case hex text in the trigger", async () => {
    await renderCompView(ColorPickerComp, {});
    expect(document.querySelector(".ant-color-picker-trigger-text")?.textContent).toBe(DEFAULT_COLOR);
  });

  it("shows the configured default value", async () => {
    await renderCompView(ColorPickerComp, { value: { defaultValue: "#ff0000" } });
    expect(document.querySelector(".ant-color-picker-trigger-text")?.textContent).toBe("#FF0000");
  });

  it("opens a panel on click and picking a preset swatch updates value, color and fires change", async () => {
    const user = setupUser();
    const rendered = await renderCompView(ColorPickerComp, { showPresets: true, onEvent: recordedEvents("change") });

    await user.click(document.querySelector(".ant-color-picker-trigger") as HTMLElement);
    const swatches = await waitFor(() => {
      const found = document.querySelectorAll(".ant-color-picker-presets .ant-color-picker-color-block");
      if (found.length === 0) throw new Error("presets not rendered");
      return found;
    });
    expect(swatches).toHaveLength(presets.colors.length);
    // the red swatch of the recommended list
    const red = swatches[10] as HTMLElement;
    await user.click(red);
    await rendered.settle();

    const exposed = rendered.comp().exposingValues;
    expect(exposed.value).toBe("#F5222D");
    expect(exposed.color.hex).toBe("#F5222D");
    expect(exposed.color.rgb).toMatchObject({ r: 245, g: 34, b: 45 });
    expect(firedEvents()).toEqual(["change"]);
  });

  it("offers no presets unless showPresets is on", async () => {
    const user = setupUser();
    await renderCompView(ColorPickerComp, {});
    await user.click(document.querySelector(".ant-color-picker-trigger") as HTMLElement);
    await waitFor(() => expect(document.querySelector(".ant-color-picker")).not.toBeNull());
    expect(document.querySelectorAll(".ant-color-picker-presets .ant-color-picker-color-block")).toHaveLength(0);
  });

  it("opens on hover when the trigger mode is hover, not on click", async () => {
    const user = setupUser();
    await renderCompView(ColorPickerComp, { trigger: "hover" });
    const trigger = document.querySelector(".ant-color-picker-trigger") as HTMLElement;

    await user.click(trigger);
    expect(document.querySelector(".ant-color-picker")).toBeNull();
    await user.hover(trigger);

    await waitFor(() => expect(document.querySelector(".ant-color-picker")).not.toBeNull());
  });

  it("does not open when disabled", async () => {
    const user = setupUser();
    await renderCompView(ColorPickerComp, { disabled: "true" });
    const trigger = document.querySelector(".ant-color-picker-trigger") as HTMLElement;
    expect(trigger).toHaveClass("ant-color-picker-trigger-disabled");
    fireEvent.click(trigger);
    expect(document.querySelector(".ant-color-picker")).toBeNull();
    await user.hover(trigger);
    expect(document.querySelector(".ant-color-picker")).toBeNull();
  });

  it("applies the input field style radius and text size to the trigger", async () => {
    await renderCompView(ColorPickerComp, { inputFieldStyle: { radius: "9px" } });
    const trigger = document.querySelector(".ant-color-picker-trigger") as HTMLElement;
    expect(trigger).toHaveStyle({ borderRadius: "9px" });
  });
});

describe("ColorPickerComp model and property view", () => {
  it("exposes value, color and disabled", async () => {
    const mounted = await mountComp(ColorPickerComp, { value: { defaultValue: "#00ff00" } });
    const exposed = mounted.comp().exposingValues;
    expect(exposed.value).toBe("#00ff00");
    expect(exposed.color).toEqual({});
    expect(exposed.disabled).toBe(false);
  });

  it("shows the presets editor only while showPresets is on", async () => {
    const off = await renderPropertyView(ColorPickerComp, { showPresets: false });
    expect(screen.getByText(trans("colorPicker.showPresets"))).toBeInTheDocument();
    expect(screen.queryByText(trans("colorPicker.recommended"))).toBeNull();
    off.view.unmount();

    await renderPropertyView(ColorPickerComp, { showPresets: true });
    expect(screen.getByText(trans("colorPicker.recommended"))).toBeInTheDocument();
    expect(screen.getAllByText(sectionNames.advanced).length).toBeGreaterThan(0);
  });
});
