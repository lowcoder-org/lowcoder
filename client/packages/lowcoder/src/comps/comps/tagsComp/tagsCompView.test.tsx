import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { sectionNames } from "lowcoder-design";
import { MultiTagsComp } from "comps/comps/tagsComp/tagsCompView";
import { mountComp, renderCompView, renderPropertyView } from "test/compHarness.test.helpers";
import { registerRestorer } from "test/teardown.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { installEventRecorder, scriptedEvents } from "test/inputComps/inputEvents.test.helpers";

const DOUBLE_CLICK_WINDOW_MS = 300;
const TAG_OPTIONS = [
  { label: "Alpha", colorType: "preset", presetColor: "success" },
  { label: "Beta", colorType: "custom", color: "#112233", textColor: "#ffeedd", borderStyle: "dashed", borderWidth: "2px", border: "#445566", radius: "9px", margin: "1px", padding: "2px", width: "80px" },
  { label: "Gamma", colorType: "default" },
];

/** The DSL of the options control in manual mode. */
const OPTIONS = { optionType: "manual", manual: { manual: TAG_OPTIONS } };
const tags = () => Array.from(document.querySelectorAll(".ant-tag")) as HTMLElement[];
const labels = () => tags().map((tag) => tag.textContent);
/** The rules of the stylesheets whose selector is one of the element's classes (what styled-components generated for it). */
function cssOf(element: HTMLElement) {
  const classes = Array.from(element.classList);
  const rules: string[] = [];
  Array.from(document.styleSheets).forEach((sheet) =>
    Array.from(sheet.cssRules).forEach((rule) => {
      const selector = (rule as CSSStyleRule).selectorText;
      if (selector && classes.some((name) => selector === `.${name}`)) {
        rules.push(rule.cssText);
      }
    })
  );
  return rules.join("\n");
}
const container = () => document.querySelector("[tabindex='0']") as HTMLElement;
const exposed = (rendered: { comp: () => any }) => rendered.comp().exposingValues;

describe("MultiTagsComp model", () => {
  it("exposes the configured options and no selected tag when not editable", async () => {
    const mounted = await mountComp(MultiTagsComp, { options: OPTIONS, editable: false });
    const values = (mounted.comp() as any).exposingValues;
    expect(values.options.map((option: { label: string }) => option.label)).toEqual(["Alpha", "Beta", "Gamma"]);
    expect(values.selectedTag).toBeNull();
  });

  it("starts with the two initial tags when no options are given", async () => {
    const mounted = await mountComp(MultiTagsComp, {});
    expect((mounted.comp() as any).exposingValues.options.map((option: { label: string }) => option.label)).toEqual(["Option 1", "Option 2"]);
  });
});

describe("MultiTagsComp view", () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });
  afterEach(() => {
    act(() => {
      jest.advanceTimersByTime(DOUBLE_CLICK_WINDOW_MS * 2);
    });
    jest.useRealTimers();
  });

  it("renders a tag per option with its colors: preset class, custom background and text, none for default", async () => {
    await renderCompView(MultiTagsComp, { options: OPTIONS });
    expect(labels()).toEqual(["Alpha", "Beta", "Gamma"]);
    expect(tags()[0]).toHaveClass("ant-tag-success");
    const custom = cssOf(tags()[1]);
    console.log(`[tagsCompView] css of the custom tag: ${custom}`);
    expect(custom).toMatch(/background:\s*(#112233|rgb\(17, 34, 51\))/i);
    expect(custom).toMatch(/color:\s*(#ffeedd|rgb\(255, 238, 221\))/i);
    expect(custom).toContain("border-radius: 9px");
    expect(custom).toContain("padding: 2px");
    expect(custom).toContain("margin: 1px");
    expect(custom).toMatch(/border:\s*2px dashed (#445566|rgb\(68, 85, 102\))/i);
    expect(tags()[2].className).not.toMatch(/ant-tag-(success|processing|error|warning)/);
  });

  it("falls back to the stored color for an unknown color type and takes the style control's border for default tags", async () => {
    const styleBorder = { border: "#ff0000", borderWidth: "3px", borderStyle: "dashed" };
    await renderCompView(MultiTagsComp, {
      options: { optionType: "manual", manual: { manual: [{ label: "Legacy", colorType: "legacy", color: "#1890ff" }, { label: "Plain", colorType: "default" }] } },
      style: styleBorder,
    });
    expect(tags()[0]).toHaveStyle({ backgroundColor: "#1890ff" });
    expect(cssOf(tags()[1])).toMatch(/border:\s*3px dashed (#ff0000|rgb\(255, 0, 0\))/i);
  });

  it("builds the border of a preset or custom tag from its own fields with fallbacks, and applies an icon", async () => {
    const manual = [
      { label: "NoBorder", colorType: "preset", presetColor: "error", borderStyle: "none" },
      { label: "BareSolid", colorType: "preset", presetColor: "error", borderStyle: "solid" },
      { label: "Unset", colorType: "preset", presetColor: "error", borderStyle: "" },
      { label: "Sized", colorType: "custom", color: "#010203", textColor: "#040506", borderStyle: "dotted", borderWidth: "4px", border: "#0a0b0c", width: "70px", icon: "/icon:solid/AngleUp" },
    ];
    await renderCompView(MultiTagsComp, { options: { optionType: "manual", manual: { manual } } });
    expect(cssOf(tags()[0])).toMatch(/border:\s*none/);
    expect(cssOf(tags()[1])).toMatch(/border:\s*0px solid none/);
    expect(cssOf(tags()[1])).not.toMatch(/border-radius:\s*\d/);
    expect(cssOf(tags()[2])).toMatch(/border:\s*none/);
    expect(cssOf(tags()[3])).toMatch(/border:\s*4px dotted (#0a0b0c|rgb\(10, 11, 12\))/i);
    expect(tags()[3].querySelector("svg, .anticon")).not.toBeNull();
    expect(tags()[0].querySelector("svg, .anticon")).toBeNull();
  });

  it("selects the clicked tag, exposes it as selectedTag and fires the click event", async () => {
    const fired = installEventRecorder();
    const user = setupUser({ fakeTimers: true });
    const rendered = await renderCompView(MultiTagsComp, { options: OPTIONS, onEvent: scriptedEvents("click") });
    await user.click(tags()[1]);
    await waitFor(() => expect(exposed(rendered).selectedTag).toMatchObject({ label: "Beta" }));
    act(() => {
      jest.advanceTimersByTime(DOUBLE_CLICK_WINDOW_MS);
    });
    await waitFor(() => expect(fired).toContain("click"));
  });

  it("has no close buttons, ignores typing and does not edit when not editable", async () => {
    const user = setupUser({ fakeTimers: true });
    await renderCompView(MultiTagsComp, { options: OPTIONS, editable: false });
    expect(document.querySelector(".ant-tag-close-icon")).toBeNull();
    await user.click(container());
    await user.keyboard("abc{Enter}");
    expect(labels()).toEqual(["Alpha", "Beta", "Gamma"]);
    fireEvent.doubleClick(tags()[0]);
    expect(document.querySelector("input")).toBeNull();
  });

  describe("editable", () => {
    it("types a draft chip on the container, commits it as a new tag on Enter and exposes it", async () => {
      const user = setupUser({ fakeTimers: true });
      const rendered = await renderCompView(MultiTagsComp, { options: OPTIONS, editable: true });
      await user.click(container());
      await user.keyboard("N ew");
      await waitFor(() => expect(labels()).toEqual(["Alpha", "Beta", "Gamma", "N ew"]));
      await user.keyboard("{Enter}");
      await waitFor(() => expect(exposed(rendered).options.map((option: { label: string }) => option.label)).toEqual(["Alpha", "Beta", "Gamma", "N ew"]));
      await rendered.settle();
      expect(labels()).toEqual(["Alpha", "Beta", "Gamma", "N ew"]);
    });

    it("edits the draft with Backspace, drops it on Escape and ignores Enter on an empty draft and modifier keys", async () => {
      const user = setupUser({ fakeTimers: true });
      await renderCompView(MultiTagsComp, { options: OPTIONS, editable: true });
      await user.click(container());
      await user.keyboard("abc{Backspace}");
      await waitFor(() => expect(labels()).toContain("ab"));
      await user.keyboard("{Escape}");
      await waitFor(() => expect(labels()).toEqual(["Alpha", "Beta", "Gamma"]));
      await user.keyboard("{Enter}{Backspace}{Escape}");
      expect(labels()).toEqual(["Alpha", "Beta", "Gamma"]);
      await user.keyboard("{Control>}x{/Control}");
      expect(labels()).toEqual(["Alpha", "Beta", "Gamma"]);
    });

    it("ignores keys that are neither characters, Backspace nor Space", async () => {
      await renderCompView(MultiTagsComp, { options: OPTIONS, editable: true });
      fireEvent.keyDown(container(), { key: "Tab" });
      fireEvent.keyDown(container(), { key: "ArrowLeft" });
      expect(labels()).toEqual(["Alpha", "Beta", "Gamma"]);
    });

    it("accepts the legacy Spacebar key name as a space in the draft", async () => {
      const user = setupUser({ fakeTimers: true });
      await renderCompView(MultiTagsComp, { options: OPTIONS, editable: true });
      await user.click(container());
      fireEvent.keyDown(container(), { key: "Spacebar" });
      fireEvent.keyDown(container(), { key: "x" });
      await waitFor(() => expect(labels()).toContain(" x"));
    });

    it("does not add a blank tag", async () => {
      const user = setupUser({ fakeTimers: true });
      const rendered = await renderCompView(MultiTagsComp, { options: OPTIONS, editable: true });
      await user.click(container());
      await user.keyboard("   ");
      await waitFor(() => expect(labels()).toContain("   "));
      await user.keyboard("{Enter}");
      await rendered.settle();
      // the blank draft is not committed: the exposed options are still the original three (the draft chip stays, uncommitted)
      expect(exposed(rendered).options.map((option: { label: string }) => option.label)).toEqual(["Alpha", "Beta", "Gamma"]);
      expect(labels()).toEqual(["Alpha", "Beta", "Gamma", "   "]);
    });

    it("removes a tag with its close button and exposes the remaining ones", async () => {
      const user = setupUser({ fakeTimers: true });
      const rendered = await renderCompView(MultiTagsComp, { options: OPTIONS, editable: true });
      await user.click(tags()[1].querySelector(".ant-tag-close-icon")!);
      await waitFor(() => expect(labels()).toEqual(["Alpha", "Gamma"]));
      expect(exposed(rendered).options.map((option: { label: string }) => option.label)).toEqual(["Alpha", "Gamma"]);
    });

    it("renames a tag on double click: Enter confirms, Escape cancels, blur confirms", async () => {
      const rendered = await renderCompView(MultiTagsComp, { options: OPTIONS, editable: true });
      const edit = (index: number, text: string) => {
        fireEvent.doubleClick(tags()[index]);
        const editor = document.querySelector("input") as HTMLInputElement;
        expect(editor).toHaveValue(TAG_OPTIONS[index].label);
        fireEvent.change(editor, { target: { value: text } });
        return editor;
      };

      fireEvent.keyDown(edit(0, "Renamed"), { key: "Enter" });
      await waitFor(() => expect(exposed(rendered).options[0].label).toBe("Renamed"));
      await rendered.settle();
      expect(labels()[0]).toBe("Renamed");

      fireEvent.keyDown(edit(1, "Discarded"), { key: "Escape" });
      await rendered.settle();
      expect(document.querySelector("input")).toBeNull();
      expect(labels()[1]).toBe("Beta");
      expect(exposed(rendered).options[1].label).toBe("Beta");

      const editor = edit(2, "Gamma!");
      act(() => editor.blur());
      await waitFor(() => expect(exposed(rendered).options[2].label).toBe("Gamma!"));
      await rendered.settle();
      expect(labels()[2]).toBe("Gamma!");
    });

    it("keeps user edits as the options exposed until the editable switch is changed", async () => {
      const user = setupUser({ fakeTimers: true });
      const rendered = await renderCompView(MultiTagsComp, { options: OPTIONS, editable: true });
      await user.click(tags()[0].querySelector(".ant-tag-close-icon")!);
      await waitFor(() => expect(exposed(rendered).options).toHaveLength(2));
    });
  });
});

describe("MultiTagsComp click events", () => {
  let fired: string[];

  beforeEach(async () => {
    jest.useFakeTimers();
    registerRestorer(() => jest.useRealTimers());
    fired = installEventRecorder();
    const user = setupUser({ fakeTimers: true });
    const rendered = await renderCompView(MultiTagsComp, { options: OPTIONS, onEvent: scriptedEvents("click") });
    await user.click(tags()[0]);
    act(() => {
      jest.advanceTimersByTime(DOUBLE_CLICK_WINDOW_MS * 3);
    });
    await rendered.settle();
  });

  it("runs the click handler at least once for a single click", () => {
    expect(fired.filter((name) => name === "click").length).toBeGreaterThanOrEqual(1);
  });

  // COV-DEF-037: a single tag click runs the click handler twice (plans/coverage-defects.md)
  it.failing("COV-DEF-037 runs the click handler exactly once for a single click on a tag", () => {
    console.log(`[tagsCompView] click events after one click: ${JSON.stringify(fired)}`);
    expect(fired.filter((name) => name === "click")).toHaveLength(1);
  });
});

describe("MultiTagsComp rename editor", () => {
  let rendered: Awaited<ReturnType<typeof renderCompView>>;

  beforeEach(async () => {
    jest.useFakeTimers();
    registerRestorer(() => jest.useRealTimers());
    rendered = await renderCompView(MultiTagsComp, { options: OPTIONS, editable: true });
    fireEvent.doubleClick(tags()[0]);
    await rendered.settle();
  });

  it("opens an editor holding the label, focused", () => {
    const editor = document.querySelector("input") as HTMLInputElement;
    expect(editor).toHaveValue("Alpha");
    expect(editor).toHaveFocus();
  });

  // COV-DEF-038: pressing the mouse inside the rename editor closes it at once (plans/coverage-defects.md)
  it.failing("COV-DEF-038 keeps the rename editor open when the mouse is pressed inside it", async () => {
    fireEvent.mouseDown(document.querySelector("input")!);
    await rendered.settle();
    expect(document.querySelector("input")).not.toBeNull();
  });
});

describe("MultiTagsComp property view", () => {
  it.each([
    { mode: "logic" as const, present: [sectionNames.basic, sectionNames.interaction], absent: [sectionNames.style] },
    { mode: "layout" as const, present: [sectionNames.basic, sectionNames.style], absent: [sectionNames.interaction] },
    { mode: "both" as const, present: [sectionNames.basic, sectionNames.interaction, sectionNames.style], absent: [] },
  ])("shows the sections of the $mode editor mode", async ({ mode, present, absent }) => {
    await renderPropertyView(MultiTagsComp, {}, { editorModeStatus: mode });
    present.forEach((name) => expect(screen.getAllByText(name).length).toBeGreaterThan(0));
    absent.forEach((name) => expect(screen.queryByText(name)).toBeNull());
    expect(screen.getAllByText("Editable").length).toBeGreaterThan(0);
  });
});
