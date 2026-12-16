import { act, screen, waitFor, within } from "@testing-library/react";
import { sectionNames } from "lowcoder-design";
import { trans } from "i18n";
import { DropdownComp } from "comps/comps/buttonComp/dropdownComp";
import { mountComp, renderCompView, renderPropertyView } from "test/compHarness.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { firedEvents, recordedEvent, recordedEvents } from "test/displayComps/displayComps.test.helpers";
import { JSONObject } from "util/jsonTypes";

jest.mock("copy-to-clipboard");

const TRIGGER_TEXT = "Actions";
const DOUBLE_CLICK_WINDOW_MS = 300;
const optionsOf = (...options: JSONObject[]) => ({ optionType: "manual", manual: { manual: options } });
const OPTIONS = optionsOf(
  { label: "Edit", onEvent: [recordedEvent("click", "edit")] },
  { label: "Remove", onEvent: [recordedEvent("click", "remove")] },
  { label: "Archive", hidden: "true" },
  { label: "Locked", disabled: "true" }
);

describe("DropdownComp view", () => {
  it("opens the menu on hover by default, listing only the visible options", async () => {
    const user = setupUser();
    await renderCompView(DropdownComp, { text: TRIGGER_TEXT, options: OPTIONS, onlyMenu: true });

    await user.hover(screen.getByRole("button", { name: TRIGGER_TEXT }));

    const menu = await screen.findByRole("menu");
    const labels = within(menu).getAllByRole("menuitem").map((item) => item.textContent);
    expect(labels).toEqual(["Edit", "Remove", "Locked"]);
    expect(within(menu).getByRole("menuitem", { name: "Locked" })).toHaveAttribute("aria-disabled", "true");
  });

  it("runs the click handler of the chosen option and no other", async () => {
    const user = setupUser();
    await renderCompView(DropdownComp, { text: TRIGGER_TEXT, options: OPTIONS, onlyMenu: true, triggerMode: "click" });

    await user.click(screen.getByRole("button", { name: TRIGGER_TEXT }));
    await user.click(await screen.findByRole("menuitem", { name: "Remove" }));

    expect(firedEvents()).toEqual(["remove"]);
  });

  it("does not open on hover when the trigger mode is click", async () => {
    const user = setupUser();
    await renderCompView(DropdownComp, { text: TRIGGER_TEXT, options: OPTIONS, onlyMenu: true, triggerMode: "click" });

    await user.hover(screen.getByRole("button", { name: TRIGGER_TEXT }));

    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("renders only an icon trigger (no text) with the configured size when onlyIcon is set", async () => {
    await renderCompView(DropdownComp, { text: TRIGGER_TEXT, options: OPTIONS, onlyMenu: true, onlyIcon: true, triggerIconSize: 30 });

    const button = screen.getByRole("button");
    expect(button).not.toHaveTextContent(TRIGGER_TEXT);
    expect(button.querySelector(".ant-btn-icon > span")).toHaveStyle({ fontSize: "30px" });
  });

  it("falls back to 20px for an invalid trigger icon size", async () => {
    await renderCompView(DropdownComp, { text: TRIGGER_TEXT, options: OPTIONS, onlyIcon: true, triggerIconSize: -4 });

    const button = screen.getByRole("button");
    expect(button.parentElement).toHaveStyle({ minWidth: "32px" });
    expect(button.querySelector(".ant-btn-icon > span")).toHaveStyle({ fontSize: "20px" });
  });

  it("widens the icon-only trigger for a big icon (size + 12 px)", async () => {
    await renderCompView(DropdownComp, { text: TRIGGER_TEXT, options: OPTIONS, onlyIcon: true, triggerIconSize: 40 });

    expect(screen.getByRole("button").parentElement).toHaveStyle({ minWidth: "52px" });
  });

  it("fires the component's click event from the left half of the split button", async () => {
    jest.useFakeTimers();
    try {
      const user = setupUser({ fakeTimers: true });
      await renderCompView(DropdownComp, { text: TRIGGER_TEXT, options: OPTIONS, onEvent: recordedEvents("click") });

      await user.click(screen.getByRole("button", { name: TRIGGER_TEXT }));
      act(() => {
        jest.advanceTimersByTime(DOUBLE_CLICK_WINDOW_MS);
      });

      expect(firedEvents()).toEqual(["click"]);
    } finally {
      jest.useRealTimers();
    }
  });

  it("disables both halves of the split button", async () => {
    await renderCompView(DropdownComp, { text: TRIGGER_TEXT, options: OPTIONS, disabled: "true" });

    const buttons = screen.getAllByRole("button");
    expect(buttons).toHaveLength(2);
    buttons.forEach((button) => expect(button).toBeDisabled());
  });

  it("shows a blank label instead of nothing for an empty text", async () => {
    await renderCompView(DropdownComp, { text: "", options: OPTIONS });

    expect(screen.getAllByRole("button")[0].textContent).toBe(" ");
  });
});

describe("DropdownComp model and property view", () => {
  it("exposes the text", async () => {
    const mounted = await mountComp(DropdownComp, { text: "label", options: OPTIONS });
    expect(mounted.comp().exposingValues.text).toBe("label");
  });

  it.each([
    { mode: "logic" as const, shown: [sectionNames.interaction], hidden: [sectionNames.layout, sectionNames.style] },
    { mode: "layout" as const, shown: [sectionNames.layout, sectionNames.style], hidden: [sectionNames.interaction] },
  ])("shows $shown in the $mode editor mode", async ({ mode, shown, hidden }) => {
    await renderPropertyView(DropdownComp, { options: OPTIONS }, { editorModeStatus: mode });
    shown.forEach((name) => expect(screen.getAllByText(name).length).toBeGreaterThan(0));
    hidden.forEach((name) => expect(screen.queryByText(name)).toBeNull());
  });

  it("offers the trigger icon settings only when onlyIcon is on, and the click event only for the split button", async () => {
    const split = await renderPropertyView(DropdownComp, { options: OPTIONS }, { editorModeStatus: "both" });
    expect(screen.queryByText(trans("dropdown.triggerIcon"))).toBeNull();
    expect(screen.getAllByText(trans("eventHandler.eventHandlers")).length).toBeGreaterThan(0);
    split.view.unmount();

    await renderPropertyView(DropdownComp, { options: OPTIONS, onlyIcon: true }, { editorModeStatus: "both" });
    await waitFor(() => expect(screen.getAllByText(trans("dropdown.triggerIcon")).length).toBeGreaterThan(0));
    expect(screen.queryByText(trans("eventHandler.eventHandlers"))).toBeNull();
  });
});
