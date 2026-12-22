import { fireEvent, screen, cleanup } from "@testing-library/react";
import { sectionNames } from "lowcoder-design";
import { trans } from "i18n";
import { ToggleButtonComp } from "comps/comps/buttonComp/toggleButtonComp";
import { mountComp, renderCompView, renderPropertyView } from "test/compHarness.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { firedEvents, recordedEvents } from "test/displayComps/displayComps.test.helpers";

jest.mock("copy-to-clipboard");

const TRUE_TEXT = "On";
const FALSE_TEXT = "Off";
const BASE = { trueText: TRUE_TEXT, falseText: FALSE_TEXT };

describe("ToggleButtonComp view", () => {
  it("shows the false text, then flips value and text on click and fires change", async () => {
    const user = setupUser();
    const rendered = await renderCompView(ToggleButtonComp, { ...BASE, onEvent: recordedEvents("change") });
    expect(screen.getByRole("button")).toHaveTextContent(FALSE_TEXT);
    expect(rendered.comp().exposingValues.value).toBe(false);

    await user.click(screen.getByRole("button"));
    await rendered.settle();

    expect(rendered.comp().exposingValues.value).toBe(true);
    expect(screen.getByRole("button")).toHaveTextContent(TRUE_TEXT);
    expect(firedEvents()).toEqual(["change"]);
  });

  it("starts on the true text when the default value is true", async () => {
    await renderCompView(ToggleButtonComp, { ...BASE, value: { defaultValue: "true" } });
    expect(screen.getByRole("button")).toHaveTextContent(TRUE_TEXT);
  });

  it("draws no text when showText is off, but still toggles", async () => {
    const user = setupUser();
    const rendered = await renderCompView(ToggleButtonComp, { ...BASE, showText: false });
    expect(screen.getByRole("button").textContent).toBe("");

    await user.click(screen.getByRole("button"));
    await rendered.settle();
    expect(rendered.comp().exposingValues.value).toBe(true);
  });

  // `iconPosition` names the side the ICON is on: with "right" the text comes first in the button, with "left" it comes last
  it.each([
    { iconPosition: "right", textFirst: true },
    { iconPosition: "left", textFirst: false },
  ])("puts the text first: $textFirst for iconPosition=$iconPosition", async ({ iconPosition, textFirst }) => {
    await renderCompView(ToggleButtonComp, { ...BASE, iconPosition });
    const nodes = Array.from(screen.getByRole("button").childNodes);
    const textIndex = nodes.findIndex((node) => node.textContent === FALSE_TEXT);
    const iconIndex = nodes.findIndex((node) => node instanceof HTMLElement && node.tagName === "DIV");
    expect(textIndex).toBeGreaterThanOrEqual(0);
    expect(iconIndex).toBeGreaterThanOrEqual(0);
    expect(textIndex < iconIndex).toBe(textFirst);
  });

  it("does not flip when disabled and pressed", async () => {
    const rendered = await renderCompView(ToggleButtonComp, { ...BASE, disabled: "true", onEvent: recordedEvents("change") });
    expect(screen.getByRole("button")).toBeDisabled();

    fireEvent.click(screen.getByRole("button"));
    await rendered.settle();

    expect(rendered.comp().exposingValues.value).toBe(false);
    expect(screen.getByRole("button")).toHaveTextContent(FALSE_TEXT);
    expect(firedEvents()).toEqual([]);
  });

  it("removes the border when showBorder is off", async () => {
    await renderCompView(ToggleButtonComp, { ...BASE, showBorder: false });
    expect(screen.getByRole("button")).toHaveStyle({ border: "none" });
  });
});

describe("ToggleButtonComp model and property view", () => {
  it("exposes its value and loading flag", async () => {
    const mounted = await mountComp(ToggleButtonComp, { value: { defaultValue: "true" } });
    expect(mounted.comp().exposingValues.value).toBe(true);
    expect(mounted.comp().exposingValues.loading).toBe(false);
  });

  it("shows the true/false text editors only while showText is on", async () => {
    await renderPropertyView(ToggleButtonComp, { showText: true }, { editorModeStatus: "logic" });
    expect(screen.getByText(trans("toggleButton.trueLabel"))).toBeInTheDocument();
    expect(screen.getByText(trans("toggleButton.iconPosition"))).toBeInTheDocument();
    cleanup();

    await renderPropertyView(ToggleButtonComp, { showText: false }, { editorModeStatus: "logic" });
    expect(screen.queryByText(trans("toggleButton.trueLabel"))).toBeNull();
    expect(screen.queryByText(trans("toggleButton.iconPosition"))).toBeNull();
  });

  it.each([
    { mode: "logic" as const, shown: sectionNames.interaction, hidden: sectionNames.animationStyle },
    { mode: "layout" as const, shown: sectionNames.animationStyle, hidden: sectionNames.interaction },
  ])("shows only the $shown section in $mode mode", async ({ mode, shown, hidden }) => {
    await renderPropertyView(ToggleButtonComp, {}, { editorModeStatus: mode });
    expect(screen.getAllByText(shown).length).toBeGreaterThan(0);
    expect(screen.queryByText(hidden)).toBeNull();
  });
});
