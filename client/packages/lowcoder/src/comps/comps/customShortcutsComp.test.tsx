import { fireEvent, screen, waitFor } from "@testing-library/react";
import { trans } from "i18n";
import { CustomShortcutsComp } from "comps/comps/customShortcutsComp";
import { mountComp, renderPropertyView } from "test/compHarness.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { firedEvents } from "test/displayComps/displayComps.test.helpers";

jest.mock("copy-to-clipboard");

const copyAction = (value: string) => ({ compType: "copyToClipboard", comp: { value } });
const SAVE = { shortcut: "Ctrl S", action: copyAction("save") };
const OPEN = { shortcut: "Ctrl Alt O", action: copyAction("open") };

/** A keydown at `target`, which the comp's handler gets as the global shortcut wrapper passes it. */
function keydown(init: KeyboardEventInit, target: HTMLElement = document.body) {
  const event = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init });
  Object.defineProperty(event, "target", { value: target });
  jest.spyOn(event, "preventDefault");
  jest.spyOn(event, "stopPropagation");
  return event;
}

const ctrl = (code: string, key: string, extra: KeyboardEventInit = {}) => ({ code, key, ctrlKey: true, ...extra });

describe("CustomShortcutsComp key handling", () => {
  it("runs the action of the shortcut that matches the pressed keys and swallows the event", async () => {
    const mounted = await mountComp(CustomShortcutsComp, [SAVE, OPEN]);
    const event = keydown(ctrl("KeyS", "s"));

    mounted.comp().handleKeyEvent(event);

    await waitFor(() => expect(firedEvents()).toEqual(["save"]));
    expect(event.preventDefault).toHaveBeenCalled();
    expect(event.stopPropagation).toHaveBeenCalled();
  });

  it("matches a shortcut with several modifiers", async () => {
    const mounted = await mountComp(CustomShortcutsComp, [SAVE, OPEN]);

    mounted.comp().handleKeyEvent(keydown(ctrl("KeyO", "o", { altKey: true })));

    await waitFor(() => expect(firedEvents()).toEqual(["open"]));
  });

  it("leaves the event alone when no shortcut matches", async () => {
    const mounted = await mountComp(CustomShortcutsComp, [SAVE]);
    const event = keydown(ctrl("KeyX", "x"));

    mounted.comp().handleKeyEvent(event);

    expect(firedEvents()).toEqual([]);
    expect(event.preventDefault).not.toHaveBeenCalled();
    expect(event.stopPropagation).not.toHaveBeenCalled();
  });

  it("does not match when an extra modifier is held", async () => {
    const mounted = await mountComp(CustomShortcutsComp, [SAVE]);
    const event = keydown(ctrl("KeyS", "s", { altKey: true }));

    mounted.comp().handleKeyEvent(event);

    expect(firedEvents()).toEqual([]);
    expect(event.preventDefault).not.toHaveBeenCalled();
  });

  it("does nothing without shortcuts", async () => {
    const mounted = await mountComp(CustomShortcutsComp, []);
    const event = keydown(ctrl("KeyS", "s"));

    mounted.comp().handleKeyEvent(event);

    expect(event.preventDefault).not.toHaveBeenCalled();
  });

  it.each([
    { tag: "input", make: () => document.createElement("input") },
    { tag: "textarea", make: () => document.createElement("textarea") },
    { tag: "select", make: () => document.createElement("select") },
  ])("ignores keys typed into a $tag", async ({ make }) => {
    const mounted = await mountComp(CustomShortcutsComp, [SAVE]);
    const event = keydown(ctrl("KeyS", "s"), make());

    mounted.comp().handleKeyEvent(event);

    expect(firedEvents()).toEqual([]);
    expect(event.preventDefault).not.toHaveBeenCalled();
  });

  it("ignores keys typed into an editable element", async () => {
    const mounted = await mountComp(CustomShortcutsComp, [SAVE]);
    const editable = document.createElement("div");
    Object.defineProperty(editable, "isContentEditable", { value: true });
    const event = keydown(ctrl("KeyS", "s"), editable);

    mounted.comp().handleKeyEvent(event);

    expect(firedEvents()).toEqual([]);
  });

  it("still swallows the event of a matching shortcut whose action is empty, since every action runs as a promise", async () => {
    const mounted = await mountComp(CustomShortcutsComp, [{ shortcut: "Ctrl S", action: { compType: "empty", comp: {} } }]);
    const event = keydown(ctrl("KeyS", "s"));

    mounted.comp().handleKeyEvent(event);

    expect(firedEvents()).toEqual([]);
    expect(event.preventDefault).toHaveBeenCalledTimes(1);
    expect(event.stopPropagation).toHaveBeenCalledTimes(1);
  });

  it("reads Mod as Ctrl outside Mac", async () => {
    const mounted = await mountComp(CustomShortcutsComp, [{ shortcut: "Mod K", action: copyAction("mod") }]);

    mounted.comp().handleKeyEvent(keydown(ctrl("KeyK", "k")));

    await waitFor(() => expect(firedEvents()).toEqual(["mod"]));
  });
});

describe("CustomShortcutsComp property view", () => {
  it("shows the empty text without shortcuts", async () => {
    await renderPropertyView(CustomShortcutsComp, []);
    expect(screen.getByText(trans("customShortcut.title"))).toBeInTheDocument();
    expect(screen.getByText(trans("customShortcut.empty"))).toBeInTheDocument();
  });

  it("lists each shortcut in readable form next to its action", async () => {
    await renderPropertyView(CustomShortcutsComp, [SAVE]);
    expect(screen.getByText("⌃S")).toBeInTheDocument();
    expect(screen.queryByText(trans("customShortcut.empty"))).toBeNull();
  });

  it("adds an empty shortcut when the add link is pressed and opens its editor", async () => {
    const user = setupUser();
    const { mounted } = await renderPropertyView(CustomShortcutsComp, []);

    await user.click(screen.getByText(trans("addItem")));

    await waitFor(() => expect(mounted.comp().getView()).toHaveLength(1));
    expect(await screen.findByPlaceholderText(trans("customShortcut.placeholder"))).toBeInTheDocument();
  });

  it("records the pressed keys as the shortcut instead of typing them", async () => {
    const user = setupUser();
    const { mounted } = await renderPropertyView(CustomShortcutsComp, []);
    await user.click(screen.getByText(trans("addItem")));
    const input = await screen.findByPlaceholderText(trans("customShortcut.placeholder"));

    const notCancelled = fireEvent.keyDown(input, ctrl("KeyK", "k", { shiftKey: true }));

    expect(notCancelled).toBe(false);
    await waitFor(() => expect(mounted.comp().toJsonValue()[0].shortcut).toBe("Ctrl Shift K"));
    expect(input).toHaveValue("⌃⇧K");
  });

  it("deletes a shortcut from its menu", async () => {
    const user = setupUser();
    const { mounted } = await renderPropertyView(CustomShortcutsComp, [SAVE, OPEN]);

    await user.click(document.querySelectorAll(".item-op-btn > *")[0]);
    await user.click(await screen.findByText(trans("delete")));

    await waitFor(() => expect(mounted.comp().toJsonValue().map((item: any) => item.shortcut)).toEqual(["Ctrl Alt O"]));
  });
});
