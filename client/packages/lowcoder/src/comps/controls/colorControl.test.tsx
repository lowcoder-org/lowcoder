import { fireEvent, screen, waitFor } from "@testing-library/react";
import { trans } from "i18n";
import { buildComp } from "test/compHarness.test.helpers";
import { findCodeEditors, renderControl, replaceEditorText } from "test/controls/controls.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { ColorControl } from "./colorControl";

const LABEL = "Fill";
const DEP_MESSAGE = "from the theme";
const PANEL_DEFAULT = "#FF0000";
const DEFAULT_COLOR = "#FFFFFF";

const customize = () => screen.getByText(trans("style.customize")).closest("div") as HTMLElement;
const depMessageBox = () => screen.getByText(DEP_MESSAGE).closest("div") as HTMLElement;
/** The input holder: the code editor sits inside it, and it is `hidden` while the dependent message is shown. */
const inputHolder = () => document.querySelector(".cm-editor")?.closest("[hidden]") ?? null;
const colorBlock = () => document.querySelectorAll("[aria-describedby='test-id']")[1] as HTMLElement;

function view(value: string, params: Record<string, unknown> = {}) {
  return renderControl(ColorControl, value, (comp) =>
    comp.propertyView({ label: LABEL, isDep: true, depMsg: DEP_MESSAGE, ...params })
  );
}

describe("ColorControl", () => {
  it("views a colour as upper-case hex, a theme key or gradient as written, and nothing for an empty value", () => {
    expect(buildComp(ColorControl, "#abcdef" as any).getView()).toBe("#ABCDEF");
    expect(buildComp(ColorControl, "rgb(255, 0, 0)" as any).getView()).toBe("#FF0000");
    expect(buildComp(ColorControl, "primary" as any).getView()).toBe("primary");
    expect(buildComp(ColorControl, "" as any).getView()).toBe("");
  });

  it("shows the label and the code editor with the stored colour and the panel default as placeholder", async () => {
    view("#112233", { panelDefaultColor: PANEL_DEFAULT });

    expect(screen.getByText(LABEL)).toBeInTheDocument();
    const [editor] = await findCodeEditors(1);
    expect(editor.querySelector("[aria-placeholder]")?.getAttribute("aria-placeholder")).toBe(PANEL_DEFAULT);
    expect(editor.textContent).toBe("#112233");
  });

  describe("the message that says where an empty colour comes from", () => {
    it("is shown instead of the editor while the colour is empty", async () => {
      view("");
      await findCodeEditors(1);

      expect(depMessageBox()).not.toHaveAttribute("hidden");
      expect(inputHolder()).not.toBeNull();
    });

    it("is hidden when the colour has a value, and when the setting is not dependent", async () => {
      view("#112233");
      await findCodeEditors(1);
      expect(depMessageBox()).toHaveAttribute("hidden");
      expect(inputHolder()).toBeNull();
    });

    it("is not drawn for a setting that is not dependent: the editor is shown", async () => {
      renderControl(ColorControl, "", (comp) => comp.propertyView({ label: LABEL, depMsg: DEP_MESSAGE }));
      await findCodeEditors(1);
      expect(depMessageBox()).toHaveAttribute("hidden");
      expect(inputHolder()).toBeNull();
    });

    it("gives way to the editor, which takes focus, when the user chooses to customize", async () => {
      const user = setupUser();
      view("");
      await findCodeEditors(1);

      await user.click(customize());

      await waitFor(() => expect(depMessageBox()).toHaveAttribute("hidden"));
      expect(inputHolder()).toBeNull();
      expect(document.activeElement).toBe(document.querySelector(".cm-content"));
    });

    it("comes back when the user clicks elsewhere while the colour is still empty", async () => {
      const user = setupUser();
      view("");
      await findCodeEditors(1);
      await user.click(customize());
      await waitFor(() => expect(depMessageBox()).toHaveAttribute("hidden"));

      await user.click(document.body);

      await waitFor(() => expect(depMessageBox()).not.toHaveAttribute("hidden"));
    });

    it("stays away after a click elsewhere once the colour has a value", async () => {
      const user = setupUser();
      const host = view("");
      const [editor] = await findCodeEditors(1);
      await user.click(customize());
      replaceEditorText(editor, "#445566");
      await waitFor(() => expect(host.comp().getView()).toBe("#445566"), { timeout: 3000 });

      await user.click(document.body);

      expect(depMessageBox()).toHaveAttribute("hidden");
    });
  });

  describe("the colour picker", () => {
    it("opens from the colour block and a preset of the theme becomes the colour", async () => {
      const user = setupUser();
      const host = view("#112233");
      await findCodeEditors(1);

      await user.click(colorBlock());
      const preset = await waitFor(() => {
        const element = document.querySelector("#rbgcp-preset-1");
        expect(element).not.toBeNull();
        return element as HTMLElement;
      });
      fireEvent.click(preset);

      await waitFor(() => expect(host.comp().getView()).toBe("#222222"));
    });

    const presetCount = () => document.querySelectorAll("[id^='rbgcp-preset-'][id$='-wrapper']").length;
    const GRADIENT_PICKER_PRESETS = 16;

    it("fills the preset row up to sixteen with gradients when the setting allows them", async () => {
      const user = setupUser();
      view("#112233", { allowGradient: true });
      await findCodeEditors(1);

      await user.click(colorBlock());
      await waitFor(() => expect(presetCount()).toBe(GRADIENT_PICKER_PRESETS));
    });

    it("offers only the theme colours when gradients are not allowed", async () => {
      const user = setupUser();
      view("#112233");
      await findCodeEditors(1);

      await user.click(colorBlock());
      await waitFor(() => expect(presetCount()).toBeGreaterThan(0));
      expect(presetCount()).toBeLessThan(GRADIENT_PICKER_PRESETS);
    });
  });

  it("draws the colour block with the panel default, else the stored colour, else white", async () => {
    const blockColor = () => getComputedStyle(colorBlock()).backgroundColor;
    const first = view("#112233", { panelDefaultColor: PANEL_DEFAULT });
    await findCodeEditors(1);
    const withPanel = blockColor();
    first.view.unmount();

    const second = view("#112233");
    await findCodeEditors(1);
    const withValue = blockColor();
    second.view.unmount();

    view("");
    await findCodeEditors(1);
    const withNothing = blockColor();

    console.log(`[colorControl.test] block colours: panel=${withPanel} value=${withValue} none=${withNothing}`);
    expect(new Set([withPanel, withValue, withNothing]).size).toBe(3);
    expect(withPanel).toBe("rgb(255, 0, 0)");
    expect(withValue).toBe("rgb(17, 34, 51)");
    expect(withNothing).toBe(`rgb(${parseInt(DEFAULT_COLOR.slice(1, 3), 16)}, 255, 255)`);
  });
});
