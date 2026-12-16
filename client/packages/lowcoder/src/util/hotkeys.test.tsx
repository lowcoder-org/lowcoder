import { act, fireEvent, render } from "@testing-library/react";
import Hotkeys from "hotkeys-js";
import React from "react";
import ReactHotkeys, { IReactHotkeysProps } from "util/hotkeys";
import { registerRestorer } from "test/teardown.test.helpers";

const KEY_K = { key: "k", code: "KeyK", keyCode: 75, which: 75 };
const KEY_J = { key: "j", code: "KeyJ", keyCode: 74, which: 74 };
const KEY_ENTER = { key: "Enter", code: "Enter", keyCode: 13, which: 13 };
const BOUND_KEY = "k";
const WRAPPER_ID = "hotkeys-wrapper";

// `componentDidMount` replaces the global `Hotkeys.filter` and binds on the document (hotkeys.tsx:77-81): both are put
// back so that no other test file in this worker sees them
function guardHotkeysGlobals() {
  const originalFilter = Hotkeys.filter;
  registerRestorer(() => {
    Hotkeys.filter = originalFilter;
    Hotkeys.unbind(BOUND_KEY);
  });
}

beforeEach(guardHotkeysGlobals);

function mount(props: Partial<IReactHotkeysProps> = {}) {
  const onKeyDown = jest.fn();
  const onKeyUp = jest.fn();
  const view = render(
    <ReactHotkeys keyName={BOUND_KEY} onKeyDown={onKeyDown} onKeyUp={onKeyUp} {...props}>
      <button data-testid={WRAPPER_ID}>inside</button>
    </ReactHotkeys>
  );
  const wrapper = view.container.firstElementChild as HTMLElement;
  return { ...view, wrapper, onKeyDown, onKeyUp };
}

const press = (init: object, target: Element | Document = document.body) => fireEvent.keyDown(target, init);
const release = (init: object, target: Element | Document = document.body) => fireEvent.keyUp(target, init);

describe("default filter", () => {
  const { filter } = ReactHotkeys.defaultProps as Required<Pick<IReactHotkeysProps, "filter">>;
  const eventOn = (target: Element, init: Partial<KeyboardEvent> = {}) =>
    ({ target, metaKey: false, code: "", ...init }) as unknown as KeyboardEvent;

  it.each(["input", "select", "textarea"])("blocks keys typed into a <%s>", (tag) => {
    expect(filter(eventOn(document.createElement(tag)))).toBe(false);
  });

  it("blocks keys typed into a content-editable element", () => {
    const editable = document.createElement("div");
    Object.defineProperty(editable, "isContentEditable", { value: true }); // jsdom does not compute it
    expect(filter(eventOn(editable))).toBe(false);
  });

  it("lets keys through on other elements", () => {
    expect(filter(eventOn(document.createElement("div")))).toBe(true);
    expect(filter(eventOn(document.createElement("button")))).toBe(true);
  });

  it("allows Cmd+Enter even inside an input (query editor shortcut)", () => {
    expect(filter(eventOn(document.createElement("input"), { metaKey: true, code: "Enter" }))).toBe(true);
  });

  it("does not allow Cmd+another key or Enter alone inside an input", () => {
    const input = document.createElement("input");
    expect(filter(eventOn(input, { metaKey: true, code: "KeyK" }))).toBe(false);
    expect(filter(eventOn(input, { metaKey: false, code: "Enter" }))).toBe(false);
  });

  it("falls back to srcElement when the event has no target", () => {
    const input = document.createElement("input");
    expect(filter({ target: null, srcElement: input, metaKey: false } as unknown as KeyboardEvent)).toBe(false);
  });
});

describe("enabling by focus", () => {
  it("ignores the key until the wrapper has focus", () => {
    const { onKeyDown, wrapper } = mount();
    press(KEY_K);
    expect(onKeyDown).not.toHaveBeenCalled();

    act(() => wrapper.focus());
    press(KEY_K);
    expect(onKeyDown).toHaveBeenCalledTimes(1);
    expect(onKeyDown.mock.calls[0][0]).toBe(BOUND_KEY);
    expect(onKeyDown.mock.calls[0][1]).toMatchObject({ type: "keydown", keyCode: 75 });
    expect(onKeyDown.mock.calls[0][2]).toMatchObject({ shortcut: BOUND_KEY });
  });

  it("ignores the key again after the wrapper loses focus", () => {
    const { onKeyDown, wrapper } = mount();
    act(() => wrapper.focus());
    act(() => wrapper.blur());
    press(KEY_K);
    expect(onKeyDown).not.toHaveBeenCalled();
  });

  it("a global instance is enabled from the start and focus changes do not disable it", () => {
    const { onKeyDown, wrapper } = mount({ global: true });
    press(KEY_K);
    expect(onKeyDown).toHaveBeenCalledTimes(1);
    act(() => wrapper.focus());
    act(() => wrapper.blur());
    release(KEY_K);
    press(KEY_K);
    expect(onKeyDown).toHaveBeenCalledTimes(2);
  });

  it("does not react to other keys", () => {
    const { onKeyDown } = mount({ global: true });
    press(KEY_J);
    expect(onKeyDown).not.toHaveBeenCalled();
  });
});

describe("repeat suppression", () => {
  it("drops a repeated keydown of the same shortcut until the key is released", () => {
    const { onKeyDown, onKeyUp } = mount({ global: true });
    press(KEY_K);
    press(KEY_K);
    press(KEY_K);
    expect(onKeyDown).toHaveBeenCalledTimes(1);
    release(KEY_K);
    expect(onKeyUp).toHaveBeenCalledTimes(1);
    press(KEY_K);
    expect(onKeyDown).toHaveBeenCalledTimes(2);
  });

  it("passes every repeat through when allowRepeat is set", () => {
    const { onKeyDown } = mount({ global: true, allowRepeat: true });
    press(KEY_K);
    press(KEY_K);
    press(KEY_K);
    expect(onKeyDown).toHaveBeenCalledTimes(3);
  });
});

describe("key up", () => {
  it("reports the shortcut that went down, once, with the original handle", () => {
    const { onKeyDown, onKeyUp } = mount({ global: true });
    press(KEY_K);
    release(KEY_K);
    expect(onKeyUp).toHaveBeenCalledTimes(1);
    expect(onKeyUp.mock.calls[0][0]).toBe(BOUND_KEY);
    expect(onKeyUp.mock.calls[0][1]).toMatchObject({ type: "keyup" });
    expect(onKeyUp.mock.calls[0][2]).toBe(onKeyDown.mock.calls[0][2]);
    release(KEY_K);
    expect(onKeyUp).toHaveBeenCalledTimes(1); // a second release without a press is ignored
  });

  it("is not reported for a key that never went down", () => {
    const { onKeyUp } = mount({ global: true });
    release(KEY_K);
    expect(onKeyUp).not.toHaveBeenCalled();
  });

  it("is not reported while the wrapper is not enabled", () => {
    const { onKeyUp, wrapper } = mount();
    act(() => wrapper.focus());
    press(KEY_K);
    act(() => wrapper.blur());
    release(KEY_K);
    expect(onKeyUp).not.toHaveBeenCalled();
  });

  it("is not reported when keyName no longer contains the shortcut that went down", () => {
    // the binding is made once on mount, the keyup check reads the current prop (hotkeys.tsx:117)
    const { onKeyDown, onKeyUp, rerender } = mount({ global: true });
    press(KEY_K);
    expect(onKeyDown).toHaveBeenCalledTimes(1);
    rerender(
      <ReactHotkeys keyName="x" global onKeyDown={onKeyDown} onKeyUp={onKeyUp}>
        <button>inside</button>
      </ReactHotkeys>
    );
    release(KEY_K);
    expect(onKeyUp).not.toHaveBeenCalled();
    // the key counts as released: pressing it again is not taken for a repeat
    press(KEY_K);
    expect(onKeyDown).toHaveBeenCalledTimes(2);
  });

  it("matches one of several bound shortcuts", () => {
    const { onKeyDown, onKeyUp } = mount({ global: true, keyName: "k,j" });
    press(KEY_J);
    release(KEY_J);
    expect(onKeyDown.mock.calls[0][0]).toBe("j");
    expect(onKeyUp.mock.calls[0][0]).toBe("j");
  });
});

describe("disabled", () => {
  it("calls neither handler, down or up", () => {
    const { onKeyDown, onKeyUp } = mount({ global: true, disabled: true });
    press(KEY_K);
    release(KEY_K);
    expect(onKeyDown).not.toHaveBeenCalled();
    expect(onKeyUp).not.toHaveBeenCalled();
  });

  it("works without any handler", () => {
    mount({ global: true, onKeyDown: undefined, onKeyUp: undefined });
    expect(() => {
      press(KEY_K);
      release(KEY_K);
    }).not.toThrow();
  });
});

describe("filter prop and the library's global filter", () => {
  it("installs the default filter on mount: keys typed into an input do not trigger", () => {
    const { onKeyDown } = mount({ global: true });
    const input = document.body.appendChild(document.createElement("input"));
    press(KEY_K, input);
    expect(onKeyDown).not.toHaveBeenCalled();
    press(KEY_K, document.body);
    expect(onKeyDown).toHaveBeenCalledTimes(1);
    input.remove();
  });

  it("lets Cmd+Enter through an input with the default filter", () => {
    const { onKeyDown } = mount({ global: true, keyName: "command+enter" });
    const input = document.body.appendChild(document.createElement("input"));
    press({ ...KEY_ENTER, metaKey: true }, input);
    expect(onKeyDown).toHaveBeenCalledTimes(1);
    input.remove();
  });

  it("a custom filter replaces the default one", () => {
    const filter = jest.fn(() => true);
    const { onKeyDown } = mount({ global: true, filter });
    const input = document.body.appendChild(document.createElement("input"));
    press(KEY_K, input);
    expect(filter).toHaveBeenCalled();
    expect(onKeyDown).toHaveBeenCalledTimes(1);
    input.remove();
  });

  it("without a filter the library's own filter stays in place", () => {
    const sentinel = jest.fn(() => false);
    Hotkeys.filter = sentinel;
    const { onKeyDown } = mount({ global: true, filter: null as unknown as undefined }); // null skips defaultProps, undefined would not
    press(KEY_K);
    expect(Hotkeys.filter).toBe(sentinel);
    expect(sentinel).toHaveBeenCalled();
    expect(onKeyDown).not.toHaveBeenCalled();
  });
});

describe("unmount", () => {
  it("unbinds the shortcut: with repeats allowed, a key press after unmount reaches nobody", () => {
    const { onKeyDown, unmount } = mount({ global: true, allowRepeat: true });
    press(KEY_K);
    press(KEY_K);
    expect(onKeyDown).toHaveBeenCalledTimes(2);
    unmount();
    press(KEY_K);
    press(KEY_K);
    expect(onKeyDown).toHaveBeenCalledTimes(2);
  });

  it("removes the very key up listener it added to the body", () => {
    const added = jest.spyOn(document.body, "addEventListener");
    const removed = jest.spyOn(document.body, "removeEventListener");
    const { unmount } = mount({ global: true });
    const keyUpListeners = added.mock.calls.filter(([type]) => type === "keyup").map(([, listener]) => listener);
    expect(keyUpListeners).toHaveLength(1);
    expect(removed.mock.calls.filter(([type]) => type === "keyup")).toHaveLength(0);
    unmount();
    const removedKeyUp = removed.mock.calls.filter(([type]) => type === "keyup").map(([, listener]) => listener);
    expect(removedKeyUp).toEqual(keyUpListeners);
    added.mockRestore();
    removed.mockRestore();
  });

  it("a second instance for the same key replaces the first binding", () => {
    const first = mount({ global: true });
    const second = mount({ global: true });
    press(KEY_K);
    expect(second.onKeyDown).toHaveBeenCalledTimes(1);
    expect(first.onKeyDown).not.toHaveBeenCalled();
  });
});

describe("rendering", () => {
  it("renders its children inside a focusable wrapper with the given style", () => {
    const { wrapper } = mount({ wrapperStyle: { height: "42px" } });
    expect(wrapper).toHaveAttribute("tabindex", "-1");
    expect(wrapper).toHaveStyle({ height: "42px" });
    expect(wrapper).toHaveTextContent("inside");
  });

  it("renders an empty wrapper without children", () => {
    const { container } = render(<ReactHotkeys keyName={BOUND_KEY} />);
    expect(container.firstElementChild).toBeEmptyDOMElement();
  });
});
