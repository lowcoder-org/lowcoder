import { fireEvent, screen, waitFor, cleanup } from "@testing-library/react";
import { sectionNames } from "lowcoder-design";
import { trans } from "i18n";
import { SwitchComp } from "comps/comps/switchComp";
import { mountAppRoot, renderCompView, renderPropertyView } from "test/compHarness.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { executeMethodAction, firedEvents, recordedEvents } from "test/displayComps/displayComps.test.helpers";

jest.mock("copy-to-clipboard");

const toggle = () => screen.getByRole("switch");
const CHECKED_COLOR = "rgb(255, 0, 0)";
const UNCHECKED_COLOR = "rgb(0, 255, 0)";

describe("SwitchComp view", () => {
  it("is off by default and on when the value starts true", async () => {
    await renderCompView(SwitchComp, {});
    expect(toggle()).toHaveAttribute("aria-checked", "false");
    cleanup();

    await renderCompView(SwitchComp, { value: { defaultValue: "true" } });
    expect(toggle()).toHaveAttribute("aria-checked", "true");
  });

  it("toggles the value on click and fires change then open, then change then close", async () => {
    const user = setupUser();
    const rendered = await renderCompView(SwitchComp, { onEvent: recordedEvents("change", "true", "false") });

    await user.click(toggle());
    await rendered.settle();
    expect(rendered.comp().exposingValues.value).toBe(true);
    await waitFor(() => expect(firedEvents()).toEqual(["change", "true"]));

    await user.click(toggle());
    await rendered.settle();
    expect(rendered.comp().exposingValues.value).toBe(false);
    await waitFor(() => expect(firedEvents()).toEqual(["change", "true", "change", "false"]));
  });

  it("does not toggle when disabled", async () => {
    const rendered = await renderCompView(SwitchComp, { disabled: "true", onEvent: recordedEvents("change") });

    fireEvent.click(toggle());

    expect(toggle()).toBeDisabled();
    expect(rendered.comp().exposingValues.value).toBe(false);
    expect(firedEvents()).toEqual([]);
  });

  it("passes the tab index to the switch only when it is a number", async () => {
    await renderCompView(SwitchComp, { tabIndex: 4 });
    expect(toggle()).toHaveAttribute("tabindex", "4");
  });

  it("falls back to the default tab index of the switch", async () => {
    await renderCompView(SwitchComp, {});
    expect(toggle()).toHaveAttribute("tabindex", "0");
  });

  it("colours the switch with the checked and unchecked style", async () => {
    const style = { checked: CHECKED_COLOR, unchecked: UNCHECKED_COLOR };
    await renderCompView(SwitchComp, { inputFieldStyle: style });
    expect(toggle()).toHaveStyle({ background: UNCHECKED_COLOR });
    cleanup();

    await renderCompView(SwitchComp, { inputFieldStyle: style, value: { defaultValue: "true" } });
    expect(toggle()).toHaveStyle({ background: CHECKED_COLOR });
  });

  it("reads the old 'unChecked' style name as 'unchecked'", async () => {
    await renderCompView(SwitchComp, { inputFieldStyle: { label: "x", handle: "#111111", unChecked: UNCHECKED_COLOR, checked: CHECKED_COLOR } });
    expect(toggle()).toHaveStyle({ background: UNCHECKED_COLOR });
  });

  it("draws the label", async () => {
    await renderCompView(SwitchComp, { label: { text: "Notify me" } });
    expect(screen.getByText("Notify me")).toBeInTheDocument();
  });
});

describe("SwitchComp model and property view", () => {
  it("follows the default value set in the property panel when it lives in an app", async () => {
    const app = await mountAppRoot({
      ui: {
        items: { s1: { compType: "switch", name: "switch1", comp: { defaultValue: "true" } } },
        layout: { s1: { i: "s1", x: 0, y: 0, w: 6, h: 5 } },
      },
      hooks: [],
    });
    const comp = app.root().children.ui.getAllCompItems()["s1"].children.comp as any;
    expect(comp.children.value.getView().value).toBe(true);
    expect(comp.exposingValues.hidden).toBe(false);
  });

  it("clicks the switch through the click method", async () => {
    const rendered = await renderCompView(SwitchComp, {});
    rendered.dispatch(executeMethodAction("click"));
    await rendered.settle();
    expect(rendered.comp().exposingValues.value).toBe(true);
  });

  it.each([
    { mode: "logic" as const, shown: sectionNames.interaction, hidden: sectionNames.style },
    { mode: "layout" as const, shown: sectionNames.style, hidden: sectionNames.interaction },
  ])("shows $shown and not $hidden in $mode mode", async ({ mode, shown, hidden }) => {
    await renderPropertyView(SwitchComp, {}, { editorModeStatus: mode });
    expect(screen.getAllByText(shown).length).toBeGreaterThan(0);
    expect(screen.queryByText(hidden)).toBeNull();
  });

  it("always offers the default value in the basic section", async () => {
    await renderPropertyView(SwitchComp, {}, { editorModeStatus: "logic" });
    expect(screen.getByText(trans("switchComp.defaultValue"))).toBeInTheDocument();
  });
});
