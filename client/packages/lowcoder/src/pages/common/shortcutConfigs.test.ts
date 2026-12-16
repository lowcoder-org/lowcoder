import { allShortcutGroups, getShortcutAction } from "./shortcutConfigs";

const keyEvent = (init: KeyboardEventInit & { target?: HTMLElement }) => {
  const { target, ...eventInit } = init;
  const event = new KeyboardEvent("keydown", { bubbles: true, ...eventInit });
  if (target) {
    Object.defineProperty(event, "target", { value: target });
  }
  return event;
};

const plainDiv = () => document.createElement("div");
const inputElement = () => document.createElement("input");

describe("allShortcutGroups", () => {
  it("has non empty groups whose shortcuts all carry a name and at least one key", () => {
    expect(allShortcutGroups.length).toBeGreaterThan(0);
    allShortcutGroups.forEach((group) => {
      expect(group.name).not.toEqual("");
      expect(group.shortcuts.length).toBeGreaterThan(0);
      group.shortcuts.forEach((shortcut) => {
        expect(shortcut.name).not.toEqual("");
        expect(shortcut.keys.length).toBeGreaterThan(0);
      });
    });
  });

  it("gives every shortcut that has an action a target and the other way round", () => {
    allShortcutGroups
      .flatMap((group) => group.shortcuts)
      .forEach((shortcut) => {
        expect(Boolean(shortcut.action)).toBe(Boolean(shortcut.target));
      });
  });
});

describe("getShortcutAction", () => {
  it("maps the '?' character of the global target to toggleShortcutList", () => {
    // shift + "?" is the only way to type it; the char itself is the key, the shift is ignored for one character
    const event = keyEvent({ key: "?", code: "Slash", shiftKey: true, target: plainDiv() });
    expect(getShortcutAction(event, "global")).toBe("toggleShortcutList");
  });

  it("maps ctrl+B (the mod key outside a Mac) of the global target to toggleLeftPanel", () => {
    const event = keyEvent({ key: "b", code: "KeyB", ctrlKey: true, target: plainDiv() });
    expect(getShortcutAction(event, "global")).toBe("toggleLeftPanel");
  });

  it("distinguishes ctrl+Z (undo) from ctrl+shift+Z (redo)", () => {
    const undo = keyEvent({ key: "z", code: "KeyZ", ctrlKey: true, target: plainDiv() });
    const redo = keyEvent({ key: "Z", code: "KeyZ", ctrlKey: true, shiftKey: true, target: plainDiv() });
    expect(getShortcutAction(undo, "global")).toBe("undo");
    expect(getShortcutAction(redo, "global")).toBe("redo");
  });

  it("looks the key up only in the map of the asked target", () => {
    const selectAll = keyEvent({ key: "a", code: "KeyA", ctrlKey: true, target: plainDiv() });
    expect(getShortcutAction(selectAll, "editor")).toBe("selectAllComps");
    expect(getShortcutAction(selectAll, "global")).toBe("");
  });

  it("maps both Delete and Backspace to deleteComps", () => {
    const del = keyEvent({ key: "Delete", code: "Delete", target: plainDiv() });
    const backspace = keyEvent({ key: "Backspace", code: "Backspace", target: plainDiv() });
    expect(getShortcutAction(del, "global")).toBe("deleteComps");
    expect(getShortcutAction(backspace, "global")).toBe("deleteComps");
  });

  it("returns an empty string for a key that is not a shortcut", () => {
    const event = keyEvent({ key: "q", code: "KeyQ", target: plainDiv() });
    expect(getShortcutAction(event, "global")).toBe("");
  });

  it("ignores a shortcut typed into an input unless the shortcut is marked notFilterInput", () => {
    const backspaceInInput = keyEvent({ key: "Backspace", code: "Backspace", target: inputElement() });
    expect(getShortcutAction(backspaceInInput, "global")).toBe("");

    const executeQueryInInput = keyEvent({ key: "Enter", code: "Enter", ctrlKey: true, target: inputElement() });
    expect(getShortcutAction(executeQueryInInput, "global")).toBe("executeQuery");
  });
});
