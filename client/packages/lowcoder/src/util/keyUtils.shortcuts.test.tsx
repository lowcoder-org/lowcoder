import { fireEvent, render } from "@testing-library/react";
import React from "react";
import { restoreProperty } from "test/teardown.test.helpers";

type KeyUtils = typeof import("util/keyUtils");

const MAC_PLATFORM = "MacIntel";
const WINDOWS_PLATFORM = "Win32";

// `isMac` is computed once at import from `navigator.platform` (commonUtils.ts:24), and so are `undoKey` / `pasteKey`
// (keyUtils.tsx:14-15): the platform is set first, then a fresh copy of the module graph is loaded.
function loadKeyUtils(platform: string): KeyUtils {
  restoreProperty(navigator, "platform", Object.getOwnPropertyDescriptor(navigator, "platform"));
  Object.defineProperty(navigator, "platform", { configurable: true, writable: true, value: platform });
  let loaded: KeyUtils | undefined;
  jest.isolateModules(() => {
    loaded = require("util/keyUtils");
  });
  return loaded as KeyUtils;
}

// the parts of an event the module reads; `code` is what the browser reports for the physical key
const keyEvent = (init: Partial<KeyboardEvent>) =>
  ({ key: "", code: "", metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, ...init }) as KeyboardEvent;

describe("on a Mac", () => {
  let keys: KeyUtils;
  beforeEach(() => {
    keys = loadKeyUtils(MAC_PLATFORM);
  });

  it("uses the command key as the modifier and shows the command symbol in hints", () => {
    expect(keys.modKeyPressed(keyEvent({ metaKey: true }))).toBe(true);
    expect(keys.modKeyPressed(keyEvent({ ctrlKey: true }))).toBe(false);
    expect(keys.undoKey).toBe("⌘ Z");
    expect(keys.pasteKey).toBe("⌘ V");
  });

  it("turns the command key into Mod in a recorded shortcut", () => {
    expect(keys.eventToShortcut(keyEvent({ metaKey: true, code: "KeyZ", key: "z" }))).toBe("Mod Z");
    expect(keys.eventToShortcut(keyEvent({ metaKey: true, shiftKey: true, code: "KeyZ", key: "Z" }))).toBe("Mod Shift Z");
  });

  it("keeps the control key as Ctrl", () => {
    expect(keys.eventToShortcut(keyEvent({ ctrlKey: true, code: "KeyC", key: "c" }))).toBe("Ctrl C");
  });

  it("maps Mod to Meta in the key string handed to the hotkey library", () => {
    expect(keys.shortcutToKeyString("Mod Shift Z")).toBe("Meta Shift Z");
  });

  it("configKeyString turns mod into Meta", () => {
    expect(keys.configKeyString({ mod: true, key: "A" })).toBe("Meta A");
    expect(keys.configKeyString({ mod: true, ctrl: true, shift: true, key: "A" })).toBe("Meta Ctrl Shift A");
  });

  it("eventKeyString never produces Mod, only the pressed modifiers", () => {
    expect(keys.eventKeyString(keyEvent({ metaKey: true, code: "KeyZ" }))).toBe("Meta Z");
  });

  it("renders the command key as a symbol without a trailing gap", () => {
    expect(keys.readableShortcut("Meta Shift A")).toBe("⌘⇧A");
  });
});

describe("on another platform", () => {
  let keys: KeyUtils;
  beforeEach(() => {
    keys = loadKeyUtils(WINDOWS_PLATFORM);
  });

  it("uses the control key as the modifier and Ctrl in hints", () => {
    expect(keys.modKeyPressed(keyEvent({ ctrlKey: true }))).toBe(true);
    expect(keys.modKeyPressed(keyEvent({ metaKey: true }))).toBe(false);
    expect(keys.undoKey).toBe("Ctrl Z");
    expect(keys.pasteKey).toBe("Ctrl V");
  });

  it("records control as Ctrl and the meta key as Meta (never Mod)", () => {
    expect(keys.eventToShortcut(keyEvent({ ctrlKey: true, code: "KeyZ", key: "z" }))).toBe("Ctrl Z");
    expect(keys.eventToShortcut(keyEvent({ metaKey: true, code: "KeyZ", key: "z" }))).toBe("Meta Z");
  });

  it("maps Mod to Ctrl in the key string", () => {
    expect(keys.shortcutToKeyString("Mod Shift Z")).toBe("Ctrl Shift Z");
    expect(keys.shortcutToKeyString("Alt Enter")).toBe("Alt Enter");
    expect(keys.shortcutToKeyString("")).toBe("");
  });

  it("configKeyString turns mod into Ctrl, and a mod plus ctrl is still one Ctrl", () => {
    expect(keys.configKeyString({ mod: true, key: "A" })).toBe("Ctrl A");
    expect(keys.configKeyString({ mod: true, ctrl: true, key: "A" })).toBe("Ctrl A");
  });

  it("renders Meta with a gap and the other modifiers as symbols", () => {
    expect(keys.readableShortcut("Meta Shift A")).toBe("Meta ⇧A");
    expect(keys.readableShortcut("Ctrl Alt Enter")).toBe("⌃⌥⏎");
  });
});

describe("selectCompModifierKeyPressed", () => {
  it("is true for the platform modifier or for shift, false for neither", () => {
    const keys = loadKeyUtils(WINDOWS_PLATFORM);
    expect(keys.selectCompModifierKeyPressed(keyEvent({ ctrlKey: true }))).toBe(true);
    expect(keys.selectCompModifierKeyPressed(keyEvent({ shiftKey: true }))).toBe(true);
    expect(keys.selectCompModifierKeyPressed(keyEvent({ metaKey: true, altKey: true }))).toBe(false);
    expect(keys.selectCompModifierKeyPressed(keyEvent({}))).toBe(false);
  });
});

describe("key normalisation through eventKeyString", () => {
  let keys: KeyUtils;
  beforeEach(() => {
    keys = loadKeyUtils(WINDOWS_PLATFORM);
  });

  it("shift plus one ASCII character is the upper-case character alone, without Shift", () => {
    expect(keys.eventKeyString(keyEvent({ shiftKey: true, key: "a", code: "KeyA" }))).toBe("A");
    expect(keys.eventKeyString(keyEvent({ shiftKey: true, key: "!", code: "Digit1" }))).toBe("!");
  });

  it("the ASCII range ends at 126 (~) and starts after the space", () => {
    expect(keys.eventKeyString(keyEvent({ shiftKey: true, key: "~", code: "Backquote" }))).toBe("~");
    // space (32) is not "a character" here: the physical key name is used and Shift is shown
    expect(keys.eventKeyString(keyEvent({ shiftKey: true, key: " ", code: "Space" }))).toBe("Shift Space");
    // 127 (DEL) is outside the range as well
    expect(keys.eventKeyString(keyEvent({ shiftKey: true, key: "\u007f", code: "Delete" }))).toBe("Shift Delete");
  });

  it("converts a fullwidth character typed through a CJK input method to its halfwidth form", () => {
    expect(keys.eventKeyString(keyEvent({ shiftKey: true, key: "Ａ", code: "KeyA" }))).toBe("A"); // fullwidth A
    expect(keys.eventKeyString(keyEvent({ shiftKey: true, key: "！", code: "Digit1" }))).toBe("!"); // fullwidth !
  });

  it("the fullwidth range excludes its two outer neighbours", () => {
    expect(keys.eventKeyString(keyEvent({ shiftKey: true, key: "＀", code: "KeyQ" }))).toBe("Q");
    expect(keys.eventKeyString(keyEvent({ shiftKey: true, key: "｟", code: "KeyQ" }))).toBe("Q");
  });

  it("another non-ASCII character falls back to the physical key", () => {
    expect(keys.eventKeyString(keyEvent({ shiftKey: true, key: "é", code: "KeyE" }))).toBe("E");
  });

  it("with any other modifier the physical key is used and Shift is kept", () => {
    expect(keys.eventKeyString(keyEvent({ ctrlKey: true, shiftKey: true, key: "Z", code: "KeyZ" }))).toBe("Ctrl Shift Z");
    expect(keys.eventKeyString(keyEvent({ altKey: true, shiftKey: true, key: "Z", code: "KeyZ" }))).toBe("Alt Shift Z");
  });

  it("Shift on a multi-character key name is kept", () => {
    expect(keys.eventKeyString(keyEvent({ shiftKey: true, key: "Enter", code: "Enter" }))).toBe("Shift Enter");
  });

  it("a modifier key on its own reports an empty key", () => {
    expect(keys.eventKeyString(keyEvent({ ctrlKey: true, key: "Control", code: "ControlLeft" }))).toBe("Ctrl");
    expect(keys.eventKeyString(keyEvent({ shiftKey: true, key: "Shift", code: "ShiftRight" }))).toBe("Shift");
    expect(keys.eventKeyString(keyEvent({ metaKey: true, key: "Meta", code: "OSLeft" }))).toBe("Meta");
  });

  it.each([
    ["Backquote", "`"],
    ["Minus", "-"],
    ["Equal", "="],
    ["BracketLeft", "["],
    ["BracketRight", "]"],
    ["Backslash", "\\"],
    ["Semicolon", ";"],
    ["Quote", "'"],
    ["Comma", ","],
    ["Period", "."],
    ["Slash", "/"],
    ["NumpadAdd", "+"],
    ["NumpadSubtract", "-"],
    ["NumpadMultiply", "*"],
    ["NumpadDivide", "/"],
    ["NumpadEqual", "="],
    ["NumpadDecimal", "."],
    ["NumpadComma", ","],
    ["NumpadEnter", "Enter"],
  ])("maps the physical key %s to %p", (code, expected) => {
    expect(keys.eventKeyString(keyEvent({ ctrlKey: true, code, key: "?" }))).toBe(`Ctrl ${expected}`);
  });

  it.each([
    ["KeyA", "A"],
    ["KeyZ", "Z"],
    ["Digit0", "0"],
    ["Digit9", "9"],
    ["Numpad5", "5"],
  ])("strips the Key / Digit / Numpad prefix of %s", (code, expected) => {
    expect(keys.eventKeyString(keyEvent({ ctrlKey: true, code }))).toBe(`Ctrl ${expected}`);
  });

  it("only strips a prefix that leaves exactly one character", () => {
    expect(keys.eventKeyString(keyEvent({ ctrlKey: true, code: "KeyAB" }))).toBe("Ctrl KeyAB");
    expect(keys.eventKeyString(keyEvent({ ctrlKey: true, code: "Key" }))).toBe("Ctrl Key");
    expect(keys.eventKeyString(keyEvent({ ctrlKey: true, code: "Digit10" }))).toBe("Ctrl Digit10");
  });

  it("passes other codes through and survives a missing code", () => {
    expect(keys.eventKeyString(keyEvent({ ctrlKey: true, code: "F5" }))).toBe("Ctrl F5");
    expect(keys.eventKeyString(keyEvent({ ctrlKey: true, code: "ArrowLeft" }))).toBe("Ctrl ArrowLeft");
    expect(keys.eventKeyString(keyEvent({ ctrlKey: true, code: undefined as unknown as string }))).toBe("Ctrl");
  });

  it("orders modifiers Meta, Ctrl, Alt, Shift and joins with spaces", () => {
    expect(
      keys.eventKeyString(keyEvent({ metaKey: true, ctrlKey: true, altKey: true, shiftKey: true, code: "KeyK" }))
    ).toBe("Meta Ctrl Alt Shift K");
  });
});

describe("readableShortcut", () => {
  let keys: KeyUtils;
  beforeEach(() => {
    keys = loadKeyUtils(WINDOWS_PLATFORM);
  });

  it("replaces named keys with symbols and keeps unknown keys as written", () => {
    expect(keys.readableShortcut("Escape")).toBe("ESC");
    expect(keys.readableShortcut("Delete")).toBe("DEL");
    expect(keys.readableShortcut("ArrowLeft")).toBe("←");
    expect(keys.readableShortcut("ArrowRight")).toBe("→");
    expect(keys.readableShortcut("ArrowUp")).toBe("↑");
    expect(keys.readableShortcut("ArrowDown")).toBe("↓");
    expect(keys.readableShortcut("F5")).toBe("F5");
  });

  it("shows Mod with a trailing gap and the localized name for Space", () => {
    expect(keys.readableShortcut("Mod K")).toBe("Mod K");
    expect(keys.readableShortcut("Space")).toBe("Space");
  });

  it("trims the result", () => {
    expect(keys.readableShortcut("Mod")).toBe("Mod");
    expect(keys.readableShortcut("")).toBe("");
  });
});

describe("isFilterInputTarget", () => {
  let keys: KeyUtils;
  beforeEach(() => {
    keys = loadKeyUtils(WINDOWS_PLATFORM);
  });
  const eventOn = (target: Element) => ({ target }) as unknown as KeyboardEvent;

  it.each(["input", "select", "textarea"])("filters a <%s> target", (tag) => {
    expect(keys.isFilterInputTarget(eventOn(document.createElement(tag)))).toBe(true);
  });

  it("filters a content-editable target", () => {
    const editable = document.createElement("div");
    // jsdom does not compute isContentEditable, so the browser's answer is set by hand
    Object.defineProperty(editable, "isContentEditable", { value: true });
    expect(keys.isFilterInputTarget(eventOn(editable))).toBe(true);
  });

  it.each(["div", "button", "span", "canvas"])("lets a <%s> target through", (tag) => {
    expect(keys.isFilterInputTarget(eventOn(document.createElement(tag)))).toBeFalsy();
  });
});

describe("isDirectionKey", () => {
  let isDirectionKey: KeyUtils["isDirectionKey"];
  beforeEach(() => {
    isDirectionKey = loadKeyUtils(WINDOWS_PLATFORM).isDirectionKey;
  });
  it.each(["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"])("%s is a direction key", (key) => {
    expect(isDirectionKey({ key } as React.KeyboardEvent)).toBe(true);
  });
  it.each(["Left", "Home", "a", "", "arrowleft"])("%p is not", (key) => {
    expect(isDirectionKey({ key } as React.KeyboardEvent)).toBe(false);
  });
});

describe("ShortcutsWrapper", () => {
  let ShortcutsWrapper: KeyUtils["ShortcutsWrapper"];
  beforeEach(() => {
    ShortcutsWrapper = loadKeyUtils(WINDOWS_PLATFORM).ShortcutsWrapper;
  });

  it("passes its props to the div and makes it focusable programmatically", () => {
    const onKeyDown = jest.fn();
    const { getByTestId } = render(
      <ShortcutsWrapper data-testid="wrap" onKeyDown={onKeyDown}>
        <span>child</span>
      </ShortcutsWrapper>
    );
    const wrap = getByTestId("wrap");
    expect(wrap).toHaveAttribute("tabindex", "-1");
    expect(wrap).toHaveTextContent("child");
    fireEvent.keyDown(wrap, { key: "a" });
    expect(onKeyDown).toHaveBeenCalledTimes(1);
  });

  it("when disabled drops every prop but the children", () => {
    const onKeyDown = jest.fn();
    const { container } = render(
      <ShortcutsWrapper disabled data-testid="wrap" className="marker" onKeyDown={onKeyDown}>
        <span>child</span>
      </ShortcutsWrapper>
    );
    const wrap = container.firstElementChild as HTMLElement;
    expect(wrap).toHaveTextContent("child");
    expect(wrap).not.toHaveAttribute("data-testid");
    expect(wrap).not.toHaveClass("marker");
    expect(wrap).toHaveAttribute("tabindex", "-1");
    fireEvent.keyDown(wrap, { key: "a" });
    expect(onKeyDown).not.toHaveBeenCalled();
  });
});

describe("GlobalShortcutsWrapper", () => {
  let GlobalShortcutsWrapper: KeyUtils["GlobalShortcutsWrapper"];
  beforeEach(() => {
    GlobalShortcutsWrapper = loadKeyUtils(WINDOWS_PLATFORM).GlobalShortcutsWrapper;
  });

  const handlers = () => ({
    onKeyDownCapture: jest.fn(),
    onKeyUpCapture: jest.fn(),
    onMouseMoveCapture: jest.fn(),
    onMouseDownCapture: jest.fn(),
  });
  const fireAll = (target: Element | Document) => {
    fireEvent.keyDown(target, { key: "a" });
    fireEvent.keyUp(target, { key: "a" });
    fireEvent.mouseMove(target);
    fireEvent.mouseDown(target);
  };

  it("routes each document event to its own handler, during capture, from anywhere in the page", () => {
    const h = handlers();
    render(<GlobalShortcutsWrapper {...h} />);
    const outside = document.body.appendChild(document.createElement("button"));
    fireAll(outside);
    expect(h.onKeyDownCapture).toHaveBeenCalledTimes(1);
    expect(h.onKeyUpCapture).toHaveBeenCalledTimes(1);
    expect(h.onMouseMoveCapture).toHaveBeenCalledTimes(1);
    expect(h.onMouseDownCapture).toHaveBeenCalledTimes(1);
    expect(h.onKeyDownCapture.mock.calls[0][0]).toMatchObject({ type: "keydown", key: "a" });
    expect(h.onMouseDownCapture.mock.calls[0][0]).toMatchObject({ type: "mousedown" });
    outside.remove();
  });

  it("sees an event before the element's own handler (capture phase)", () => {
    const order: string[] = [];
    render(<GlobalShortcutsWrapper onKeyDownCapture={() => order.push("global")} />);
    const button = document.body.appendChild(document.createElement("button"));
    button.addEventListener("keydown", () => order.push("target"));
    fireEvent.keyDown(button, { key: "a" });
    expect(order).toEqual(["global", "target"]);
    button.remove();
  });

  it("ignores every event while disabled and resumes when enabled again", () => {
    const h = handlers();
    const { rerender } = render(<GlobalShortcutsWrapper disabled {...h} />);
    fireAll(document.body);
    expect(h.onKeyDownCapture).not.toHaveBeenCalled();
    expect(h.onKeyUpCapture).not.toHaveBeenCalled();
    expect(h.onMouseMoveCapture).not.toHaveBeenCalled();
    expect(h.onMouseDownCapture).not.toHaveBeenCalled();

    rerender(<GlobalShortcutsWrapper {...h} />);
    fireAll(document.body);
    expect(h.onKeyDownCapture).toHaveBeenCalledTimes(1);
    expect(h.onMouseDownCapture).toHaveBeenCalledTimes(1);
  });

  it("works without handlers", () => {
    render(<GlobalShortcutsWrapper />);
    expect(() => fireAll(document.body)).not.toThrow();
  });

  it("removes all four listeners on unmount", () => {
    const h = handlers();
    const { unmount } = render(<GlobalShortcutsWrapper {...h} />);
    unmount();
    fireAll(document.body);
    expect(h.onKeyDownCapture).not.toHaveBeenCalled();
    expect(h.onKeyUpCapture).not.toHaveBeenCalled();
    expect(h.onMouseMoveCapture).not.toHaveBeenCalled();
    expect(h.onMouseDownCapture).not.toHaveBeenCalled();
  });

  it("renders its children in a full-height focusable box", () => {
    const { container } = render(
      <GlobalShortcutsWrapper>
        <i>inside</i>
      </GlobalShortcutsWrapper>
    );
    const box = container.firstElementChild as HTMLElement;
    expect(box).toHaveStyle({ height: "100%" });
    expect(box).toHaveAttribute("tabindex", "-1");
    expect(box).toHaveTextContent("inside");
  });
});
