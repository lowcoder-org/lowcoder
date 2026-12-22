import "@testing-library/jest-dom";
import copy from "copy-to-clipboard";
import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { ReactNode } from "react";
import { mountAppRoot, MountedAppRoot } from "test/compHarness.test.helpers";
import { registerRestorer } from "test/teardown.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { stubClipboard } from "test/browser.test.helpers";
import {
  createHistory,
  mountGlobalInstances,
  recordHistoryStep,
  resetEditorLayoutStore,
  SHELL_APP_ID,
  TWO_TEXTS_DSL,
  WithEditorHistory,
} from "test/editorShell/editorShell.test.helpers";
import { APPLICATION_VIEW_URL } from "constants/routesURL";
import { clickCompNameClass } from "base/codeEditor/clickCompName";
import { useEditorLayoutStore } from "pages/editor/editorLayoutStore";
import { CustomShortcutWrapper, EditorGlobalHotKeys, EditorHotKeys } from "pages/editor/editorHotKeys";
import { EditorHistory } from "util/editoryHistory";
import { JS_CODE_ID } from "constants/datasourceConstants";
import { BottomResTypeEnum } from "types/bottomRes";

jest.mock("copy-to-clipboard", () => jest.fn());

const LOG_TAG = "[editorHotKeys]";
/** The cold first render of the real comps is slow under a loaded full run. */
const COLD_TEST_TIMEOUT_MS = 20000;
const FOCUS_TARGET_ID = "focus-target";
const TEXT_INPUT_ID = "plain-input";
const CLIPBOARD_TYPE = "lowcoder-components";

const ctrl = (key: string, code: string, extra: KeyboardEventInit = {}): KeyboardEventInit => ({
  key,
  code,
  ctrlKey: true,
  bubbles: true,
  cancelable: true,
  ...extra,
});

/** `fireEvent` answers false when a handler called `preventDefault`. */
const wasSwallowed = (dispatched: boolean) => dispatched === false;

type Harness = {
  app: MountedAppRoot;
  history: EditorHistory;
  toggleShortcutList: jest.Mock;
  focusTarget: () => HTMLElement;
  names: () => string[];
  selected: () => string[];
};

async function mountEditorKeys(options: {
  dsl?: unknown;
  disabled?: boolean;
  withHistory?: boolean;
  extraLocal?: ReactNode;
} = {}): Promise<Harness> {
  resetEditorLayoutStore();
  mountGlobalInstances();
  const app = await mountAppRoot((options.dsl ?? TWO_TEXTS_DSL) as any);
  const history = createHistory(app);
  const toggleShortcutList = jest.fn();
  app.render({
    views: () => (
      <WithEditorHistory history={options.withHistory === false ? undefined : history}>
        <EditorGlobalHotKeys disabled={options.disabled} toggleShortcutList={toggleShortcutList}>
          <EditorHotKeys disabled={options.disabled}>
            <button id={FOCUS_TARGET_ID} data-testid={FOCUS_TARGET_ID}>
              canvas
            </button>
            <input id={TEXT_INPUT_ID} data-testid={TEXT_INPUT_ID} />
            {options.extraLocal}
          </EditorHotKeys>
        </EditorGlobalHotKeys>
      </WithEditorHistory>
    ),
  });
  return {
    app,
    history,
    toggleShortcutList,
    focusTarget: () => screen.getByTestId(FOCUS_TARGET_ID),
    names: () => Object.keys(app.editorState().getUIComp().getTopCompItems()),
    selected: () => Array.from(app.editorState().selectedCompNames).sort(),
  };
}

const EDITED_TEXT = "edited text";
const textOf = (h: Harness, key: string) =>
  (h.app.editorState().getUIComp().getTopCompItems() as any)[key].children.comp.children.text.getView().value;

const select = (h: Harness, ...names: string[]) => act(() => h.app.editorState().setSelectedCompNames(new Set(names)));

describe("global hot keys: layout and navigation", () => {
  beforeEach(() => {
    jest.spyOn(window, "open").mockImplementation(() => null);
    registerRestorer(() => (window.open as jest.Mock).mockRestore?.());
  });

  it.each([
    ["Ctrl B", ctrl("b", "KeyB"), { left: false, bottom: true, right: true }],
    ["Ctrl J", ctrl("j", "KeyJ"), { left: true, bottom: false, right: true }],
    ["Ctrl U", ctrl("u", "KeyU"), { left: true, bottom: true, right: false }],
  ])(
    "%s toggles exactly its panel and keeps the browser from handling the key",
    async (_label, init, expected) => {
      const h = await mountEditorKeys();
      const swallowed = wasSwallowed(fireEvent.keyDown(h.focusTarget(), init));
      console.log(LOG_TAG, _label, "panels", useEditorLayoutStore.getState().panelStatus, "swallowed", swallowed);
      expect(useEditorLayoutStore.getState().panelStatus).toEqual(expected);
      expect(swallowed).toBe(true);
    },
    COLD_TEST_TIMEOUT_MS
  );

  it("Ctrl . collapses all panels, and the same key brings the earlier layout back", async () => {
    const h = await mountEditorKeys();
    fireEvent.keyDown(h.focusTarget(), ctrl("b", "KeyB"));
    fireEvent.keyDown(h.focusTarget(), ctrl(".", "Period"));
    expect(useEditorLayoutStore.getState().panelStatus).toEqual({ left: false, bottom: false, right: false });
    fireEvent.keyDown(h.focusTarget(), ctrl(".", "Period"));
    expect(useEditorLayoutStore.getState().panelStatus).toEqual({ left: false, bottom: true, right: true });
  }, COLD_TEST_TIMEOUT_MS);

  it("Ctrl Shift P opens the preview of the current application", async () => {
    const h = await mountEditorKeys();
    fireEvent.keyDown(h.focusTarget(), ctrl("P", "KeyP", { shiftKey: true }));
    expect(window.open).toHaveBeenCalledTimes(1);
    expect(window.open).toHaveBeenCalledWith(APPLICATION_VIEW_URL(SHELL_APP_ID, "preview"));
  }, COLD_TEST_TIMEOUT_MS);

  it("? asks for the shortcut list, outside a text field only", async () => {
    const h = await mountEditorKeys();
    const questionMark: KeyboardEventInit = { key: "?", code: "Slash", shiftKey: true, bubbles: true, cancelable: true };
    const swallowedOnCanvas = wasSwallowed(fireEvent.keyDown(h.focusTarget(), questionMark));
    expect(h.toggleShortcutList).toHaveBeenCalledTimes(1);
    // the handler returns before the common "swallow" step for this one
    expect(swallowedOnCanvas).toBe(false);

    fireEvent.keyDown(screen.getByTestId(TEXT_INPUT_ID), questionMark);
    expect(h.toggleShortcutList).toHaveBeenCalledTimes(1);
  }, COLD_TEST_TIMEOUT_MS);

  it("a disabled hot key area ignores every key", async () => {
    const h = await mountEditorKeys({ disabled: true });
    fireEvent.keyDown(h.focusTarget(), ctrl("b", "KeyB"));
    fireEvent.keyDown(h.focusTarget(), ctrl("P", "KeyP", { shiftKey: true }));
    expect(useEditorLayoutStore.getState().panelStatus).toEqual({ left: true, bottom: true, right: true });
    expect(window.open).not.toHaveBeenCalled();
  }, COLD_TEST_TIMEOUT_MS);

  it("an unrelated key is not swallowed", async () => {
    const h = await mountEditorKeys();
    const swallowed = wasSwallowed(fireEvent.keyDown(h.focusTarget(), { key: "q", code: "KeyQ", bubbles: true, cancelable: true }));
    expect(swallowed).toBe(false);
  }, COLD_TEST_TIMEOUT_MS);

  it("stops listening to the document after unmount", async () => {
    const added = jest.spyOn(document, "addEventListener");
    const removed = jest.spyOn(document, "removeEventListener");
    registerRestorer(() => {
      added.mockRestore();
      removed.mockRestore();
    });
    const h = await mountEditorKeys();
    const target = h.focusTarget();
    fireEvent.keyDown(target, ctrl("b", "KeyB"));
    expect(useEditorLayoutStore.getState().panelStatus.left).toBe(false);
    const keyListeners = added.mock.calls.filter(([type]) => type === "keydown").map(([, listener]) => listener);
    expect(keyListeners.length).toBeGreaterThan(0);
    // unmount the rendered tree
    cleanup();
    const removedKeyListeners = removed.mock.calls.filter(([type]) => type === "keydown").map(([, listener]) => listener);
    keyListeners.forEach((listener) => expect(removedKeyListeners).toContain(listener));
    fireEvent.keyDown(document.body, ctrl("b", "KeyB"));
    expect(useEditorLayoutStore.getState().panelStatus.left).toBe(false);
  }, COLD_TEST_TIMEOUT_MS);
});

describe("global hot keys: undo, redo, query", () => {
  it("Ctrl Z restores the previous version of the app and Ctrl Shift Z applies the edit again", async () => {
    const h = await mountEditorKeys();
    expect(h.names().sort()).toEqual(["t1", "t2"]);
    expect(textOf(h, "t1")).toBe("first");
    // the edit: change the text of text1
    act(() => (h.app.editorState().getUIComp().getTopCompItems() as any).t1.children.comp.children.text.dispatchChangeValueAction(EDITED_TEXT));
    recordHistoryStep(h.history, h.app);
    console.log(LOG_TAG, "after the edit", textOf(h, "t1"));
    expect(textOf(h, "t1")).toBe(EDITED_TEXT);

    fireEvent.keyDown(h.focusTarget(), ctrl("z", "KeyZ"));
    console.log(LOG_TAG, "after undo", textOf(h, "t1"));
    expect(textOf(h, "t1")).toBe("first");

    fireEvent.keyDown(h.focusTarget(), ctrl("Z", "KeyZ", { shiftKey: true }));
    console.log(LOG_TAG, "after redo", textOf(h, "t1"));
    expect(textOf(h, "t1")).toBe(EDITED_TEXT);
  }, COLD_TEST_TIMEOUT_MS);

  it("undo and redo do nothing when the editor has no history", async () => {
    const h = await mountEditorKeys({ withHistory: false });
    const before = h.app.root();
    expect(() => fireEvent.keyDown(h.focusTarget(), ctrl("z", "KeyZ"))).not.toThrow();
    expect(() => fireEvent.keyDown(h.focusTarget(), ctrl("Z", "KeyZ", { shiftKey: true }))).not.toThrow();
    expect(h.app.root()).toBe(before);
  }, COLD_TEST_TIMEOUT_MS);

  it("Ctrl Enter with no query selected is swallowed and runs nothing", async () => {
    const h = await mountEditorKeys();
    const swallowed = wasSwallowed(fireEvent.keyDown(h.focusTarget(), ctrl("Enter", "Enter")));
    expect(swallowed).toBe(true);
    expect(h.app.editorState().selectedQueryComp()).toBeUndefined();
  }, COLD_TEST_TIMEOUT_MS);
});

describe("global hot keys: deleting and deselecting", () => {
  it("Delete removes the selected component and clears the selection", async () => {
    const h = await mountEditorKeys();
    select(h, "text1");
    const swallowed = wasSwallowed(fireEvent.keyDown(h.focusTarget(), { key: "Delete", code: "Delete", bubbles: true, cancelable: true }));
    console.log(LOG_TAG, "after Delete", h.names(), h.selected());
    expect(swallowed).toBe(false); // deleteComps returns before the common swallow step
    // the delete is a deferred action: the container applies it when its queue is flushed
    act(() => h.app.flush());
    expect(h.names()).toEqual(["t2"]);
    expect(h.selected()).toEqual([]);
  }, COLD_TEST_TIMEOUT_MS);

  it("Backspace deletes too, but not while typing in a text field", async () => {
    const h = await mountEditorKeys();
    select(h, "text2");
    fireEvent.keyDown(screen.getByTestId(TEXT_INPUT_ID), { key: "Backspace", code: "Backspace", bubbles: true, cancelable: true });
    // the delete is deferred: flush the queue first, so a delete that was queued by the key in the field would show now
    act(() => h.app.flush());
    expect(h.names().sort()).toEqual(["t1", "t2"]);
    expect(h.selected()).toEqual(["text2"]);
    fireEvent.keyDown(h.focusTarget(), { key: "Backspace", code: "Backspace", bubbles: true, cancelable: true });
    act(() => h.app.flush());
    expect(h.names()).toEqual(["t1"]);
  }, COLD_TEST_TIMEOUT_MS);

  it("Delete with several components selected asks first and deletes only after the confirmation", async () => {
    const h = await mountEditorKeys();
    select(h, "text1", "text2");
    fireEvent.keyDown(h.focusTarget(), { key: "Delete", code: "Delete", bubbles: true, cancelable: true });
    expect(h.names().sort()).toEqual(["t1", "t2"]);
    const confirm = await screen.findByRole("button", { name: /delete/i });
    fireEvent.click(confirm);
    await waitFor(() => expect(h.names()).toEqual([]));
  }, COLD_TEST_TIMEOUT_MS);

  it("Delete with nothing selected changes nothing", async () => {
    const h = await mountEditorKeys();
    fireEvent.keyDown(h.focusTarget(), { key: "Delete", code: "Delete", bubbles: true, cancelable: true });
    expect(h.names().sort()).toEqual(["t1", "t2"]);
  }, COLD_TEST_TIMEOUT_MS);

  it("Escape clears the selection", async () => {
    const h = await mountEditorKeys();
    select(h, "text1");
    expect(h.selected()).toEqual(["text1"]);
    fireEvent.keyDown(h.focusTarget(), { key: "Escape", code: "Escape", bubbles: true, cancelable: true });
    expect(h.selected()).toEqual([]);
  }, COLD_TEST_TIMEOUT_MS);
});

describe("global hot keys: grid and interaction state follows the modifier keys", () => {
  it("holding the modifier shows the grid, releasing it hides the grid", async () => {
    const h = await mountEditorKeys();
    const store = h.app.store;
    expect(store.getState().forceShowGrid).toBe(false);
    fireEvent.keyDown(h.focusTarget(), { key: "Control", code: "ControlLeft", ctrlKey: true, bubbles: true });
    expect(store.getState().forceShowGrid).toBe(true);
    fireEvent.keyUp(h.focusTarget(), { key: "Control", code: "ControlLeft", ctrlKey: false, bubbles: true });
    expect(store.getState().forceShowGrid).toBe(false);
  }, COLD_TEST_TIMEOUT_MS);

  it("shift disables interaction with the components, a mouse move without it enables it again", async () => {
    const h = await mountEditorKeys();
    const store = h.app.store;
    fireEvent.keyDown(h.focusTarget(), { key: "Shift", code: "ShiftLeft", shiftKey: true, bubbles: true });
    expect(store.getState().disableInteract).toBe(true);
    fireEvent.mouseMove(h.focusTarget(), { bubbles: true });
    expect(store.getState().disableInteract).toBe(false);
  }, COLD_TEST_TIMEOUT_MS);
});

describe("global hot keys: running the selected query", () => {
  const QUERY_DSL = {
    ...TWO_TEXTS_DSL,
    queries: [{ id: "q1", name: "query1", compType: "js", datasourceId: JS_CODE_ID, comp: { script: "return 1" }, triggerType: "manual" }],
  };

  it("Ctrl Enter runs the selected query and shows its result", async () => {
    const h = await mountEditorKeys({ dsl: QUERY_DSL });
    const query = h.app.editorState().getQueriesComp().getView()[0];
    const dispatched = jest.spyOn(query, "dispatch");
    act(() => h.app.editorState().setSelectedBottomRes("query1", BottomResTypeEnum.Query));
    fireEvent.keyDown(h.focusTarget(), ctrl("Enter", "Enter"));
    const executions = dispatched.mock.calls.map(([a]: any) => a).filter((a: any) => a.type === "EXECUTE_QUERY");
    expect(executions).toHaveLength(1);
    // the result panel is opened for the query once its run is over
    expect(h.app.editorState().showResultCompName).not.toBe("query1");
    executions[0].afterExecFunc();
    expect(h.app.editorState().showResultCompName).toBe("query1");
  }, COLD_TEST_TIMEOUT_MS);

  it("Ctrl click on the name of a query selects that query", async () => {
    const h = await mountEditorKeys({ dsl: QUERY_DSL });
    const chip = document.createElement("span");
    chip.className = clickCompNameClass;
    Object.defineProperty(chip, "innerText", { value: "query1", configurable: true });
    document.body.appendChild(chip);
    registerRestorer(() => chip.remove());
    fireEvent.mouseDown(chip, { ctrlKey: true, bubbles: true });
    expect(h.app.editorState().selectedBottomResName).toBe("query1");
    expect(h.app.editorState().selectedBottomResType).toBe(BottomResTypeEnum.Query);
  }, COLD_TEST_TIMEOUT_MS);
});

describe("global hot keys: mouse down on a component name", () => {
  /** jsdom has no `innerText`; the editor reads it from the clicked name chip. */
  function nameChip(text: string, wrapped = false) {
    const chip = document.createElement("span");
    chip.className = clickCompNameClass;
    Object.defineProperty(chip, "innerText", { value: text, configurable: true });
    document.body.appendChild(chip);
    registerRestorer(() => chip.remove());
    if (wrapped) {
      const inner = document.createElement("b");
      Object.defineProperty(inner, "innerText", { value: text, configurable: true });
      chip.appendChild(inner);
      return inner;
    }
    return chip;
  }

  it("Ctrl click on a component name selects that component and opens the left panel", async () => {
    const h = await mountEditorKeys();
    act(() => useEditorLayoutStore.getState().setPanel("left", false));
    const chip = nameChip("text2");
    fireEvent.mouseDown(chip, { ctrlKey: true, bubbles: true });
    console.log(LOG_TAG, "selected after click on a name", h.selected(), useEditorLayoutStore.getState().panelStatus);
    expect(h.selected()).toEqual(["text2"]);
    expect(useEditorLayoutStore.getState().panelStatus.left).toBe(true);
  }, COLD_TEST_TIMEOUT_MS);

  it("a click on a child of the name chip counts as a click on the chip", async () => {
    const h = await mountEditorKeys();
    fireEvent.mouseDown(nameChip("text1", true), { ctrlKey: true, bubbles: true });
    expect(h.selected()).toEqual(["text1"]);
  }, COLD_TEST_TIMEOUT_MS);

  it("without the modifier, or on another element, nothing is selected", async () => {
    const h = await mountEditorKeys();
    fireEvent.mouseDown(nameChip("text1"), { bubbles: true });
    fireEvent.mouseDown(h.focusTarget(), { ctrlKey: true, bubbles: true });
    expect(h.selected()).toEqual([]);
  }, COLD_TEST_TIMEOUT_MS);

  it("a name that is no component and no query changes nothing", async () => {
    const h = await mountEditorKeys();
    select(h, "text1");
    fireEvent.mouseDown(nameChip("nobody"), { ctrlKey: true, bubbles: true });
    expect(h.selected()).toEqual(["text1"]);
  }, COLD_TEST_TIMEOUT_MS);
});

describe("editor hot keys: selection and the clipboard", () => {
  let clipboard: ReturnType<typeof stubClipboard>;
  let user: ReturnType<typeof setupUser>;

  beforeEach(() => {
    user = setupUser();
    clipboard = stubClipboard();
  });

  it("Ctrl A selects every top level component", async () => {
    const h = await mountEditorKeys();
    const swallowed = wasSwallowed(fireEvent.keyDown(h.focusTarget(), ctrl("a", "KeyA")));
    expect(h.selected()).toEqual(["text1", "text2"]);
    expect(swallowed).toBe(true);
  }, COLD_TEST_TIMEOUT_MS);

  it("Ctrl A inside a text field is left to the field", async () => {
    const h = await mountEditorKeys();
    fireEvent.keyDown(screen.getByTestId(TEXT_INPUT_ID), ctrl("a", "KeyA"));
    // the editor shortcut table skips input targets
    expect(h.selected()).toEqual([]);
  }, COLD_TEST_TIMEOUT_MS);

  it("Escape on the canvas clears a selection made by Ctrl A", async () => {
    const h = await mountEditorKeys();
    fireEvent.keyDown(h.focusTarget(), ctrl("a", "KeyA"));
    fireEvent.keyDown(h.focusTarget(), { key: "Escape", code: "Escape", bubbles: true, cancelable: true });
    expect(h.selected()).toEqual([]);
  }, COLD_TEST_TIMEOUT_MS);

  it("Ctrl C writes the selected component to the clipboard in the lowcoder format", async () => {
    const h = await mountEditorKeys();
    select(h, "text1");
    await act(async () => {
      fireEvent.keyDown(h.focusTarget(), ctrl("c", "KeyC"));
    });
    await waitFor(() => expect(clipboard.writes()).toHaveLength(1));
    const payload = JSON.parse(clipboard.writes()[0]);
    console.log(LOG_TAG, "copied payload", payload);
    expect(payload.type).toBe(CLIPBOARD_TYPE);
    expect(payload.gridItems).toHaveLength(1);
    expect(payload.gridItems[0]).toMatchObject({ compType: "text", name: "text1", comp: { text: "first" } });
    expect(h.names().sort()).toEqual(["t1", "t2"]);
  }, COLD_TEST_TIMEOUT_MS);

  it("Ctrl C with nothing selected copies nothing", async () => {
    const h = await mountEditorKeys();
    await act(async () => {
      fireEvent.keyDown(h.focusTarget(), ctrl("c", "KeyC"));
    });
    expect(clipboard.writes()).toEqual([]);
  }, COLD_TEST_TIMEOUT_MS);

  it("Ctrl C in a text field is left to the browser even when a component is selected", async () => {
    const h = await mountEditorKeys();
    select(h, "text1");
    await act(async () => {
      fireEvent.keyDown(screen.getByTestId(TEXT_INPUT_ID), ctrl("c", "KeyC"));
    });
    expect(clipboard.writes()).toEqual([]);
  }, COLD_TEST_TIMEOUT_MS);

  it("Ctrl C leaves the text the user has selected to the browser", async () => {
    const h = await mountEditorKeys();
    select(h, "text1");
    const spy = jest.spyOn(window, "getSelection").mockReturnValue({ toString: () => "some selected words" } as Selection);
    registerRestorer(() => spy.mockRestore());
    await act(async () => {
      fireEvent.keyDown(h.focusTarget(), ctrl("c", "KeyC"));
    });
    expect(clipboard.writes()).toEqual([]);
  }, COLD_TEST_TIMEOUT_MS);

  it("Ctrl X puts the component on the clipboard and removes it", async () => {
    const h = await mountEditorKeys();
    select(h, "text2");
    await act(async () => {
      fireEvent.keyDown(h.focusTarget(), ctrl("x", "KeyX"));
    });
    await waitFor(() => expect(h.names()).toEqual(["t1"]));
    expect(JSON.parse(clipboard.writes()[0]).gridItems[0]).toMatchObject({ name: "text2", comp: { text: "second" } });
  }, COLD_TEST_TIMEOUT_MS);

  it("Ctrl V adds a copy of what Ctrl C put on the clipboard, with a new name, and selects it", async () => {
    const h = await mountEditorKeys();
    select(h, "text1");
    await act(async () => {
      fireEvent.keyDown(h.focusTarget(), ctrl("c", "KeyC"));
    });
    await waitFor(() => expect(clipboard.writes()).toHaveLength(1));
    await act(async () => {
      fireEvent.keyDown(h.focusTarget(), ctrl("v", "KeyV"));
    });
    await waitFor(() => expect(h.names()).toHaveLength(3));
    const pasted = h.selected();
    console.log(LOG_TAG, "after paste", h.names(), pasted);
    expect(pasted).toHaveLength(1);
    expect(pasted[0]).not.toBe("text1");
    const pastedComp = Object.values(h.app.editorState().getUIComp().getTopCompItems()).find(
      (item: any) => item.children.name.getView() === pasted[0]
    ) as any;
    expect(pastedComp.children.comp.children.text.getView().value).toBe("first");
  }, COLD_TEST_TIMEOUT_MS);

  it("Ctrl C and Ctrl V on a selected hook component add a copy of the hook with a new name", async () => {
    const h = await mountEditorKeys({ dsl: { ...TWO_TEXTS_DSL, hooks: [{ compType: "modal", comp: {}, name: "modal1" }] } });
    const hookNames = () => h.app.editorState().getHooksComp().getView().map((c: any) => c.children.name.getView());
    expect(hookNames()).toContain("modal1");
    select(h, "modal1");
    await act(async () => {
      fireEvent.keyDown(h.focusTarget(), ctrl("c", "KeyC"));
    });
    await waitFor(() => expect(clipboard.writes()).toHaveLength(1));
    expect(JSON.parse(clipboard.writes()[0]).hookItems[0]).toMatchObject({ compType: "modal", name: "modal1" });
    await act(async () => {
      fireEvent.keyDown(h.focusTarget(), ctrl("v", "KeyV"));
    });
    await waitFor(() => expect(hookNames().filter((n: string) => n.startsWith("modal"))).toHaveLength(2));
    // the components of the page are not touched by pasting a hook
    expect(h.names().sort()).toEqual(["t1", "t2"]);
  }, COLD_TEST_TIMEOUT_MS);

  it("Ctrl V ignores a clipboard that does not hold components", async () => {
    const h = await mountEditorKeys();
    await act(async () => {
      await navigator.clipboard.writeText("just a sentence");
    });
    await act(async () => {
      fireEvent.keyDown(h.focusTarget(), ctrl("v", "KeyV"));
    });
    expect(h.names().sort()).toEqual(["t1", "t2"]);
  }, COLD_TEST_TIMEOUT_MS);

  it("Ctrl V in a text field pastes text and not components", async () => {
    const h = await mountEditorKeys();
    select(h, "text1");
    await act(async () => {
      fireEvent.keyDown(h.focusTarget(), ctrl("c", "KeyC"));
    });
    await act(async () => {
      fireEvent.keyDown(screen.getByTestId(TEXT_INPUT_ID), ctrl("v", "KeyV"));
    });
    expect(h.names().sort()).toEqual(["t1", "t2"]);
  }, COLD_TEST_TIMEOUT_MS);

  it("the user can select with the keyboard end to end: Ctrl A, then Delete asks and removes both", async () => {
    const h = await mountEditorKeys();
    await user.click(h.focusTarget());
    await user.keyboard("{Control>}a{/Control}");
    expect(h.selected()).toEqual(["text1", "text2"]);
    await user.keyboard("{Delete}");
    const confirm = await screen.findByRole("button", { name: /delete/i });
    await user.click(confirm);
    await waitFor(() => expect(h.names()).toEqual([]));
  }, COLD_TEST_TIMEOUT_MS);
});

describe("custom shortcuts", () => {
  const SAVED_TEXT = "saved-by-shortcut";
  const customDsl = {
    ...TWO_TEXTS_DSL,
    settings: {
      customShortcuts: [{ shortcut: "Ctrl S", action: { compType: "copyToClipboard", comp: { value: SAVED_TEXT } } }],
    },
  };

  it("runs the configured action when its keys are pressed inside the editor hot keys", async () => {
    const h = await mountEditorKeys({ dsl: customDsl });
    fireEvent.keyDown(h.focusTarget(), ctrl("s", "KeyS"));
    await waitFor(() => expect(copy).toHaveBeenCalledWith(SAVED_TEXT));
  }, COLD_TEST_TIMEOUT_MS);

  it("the standalone wrapper runs it as well, and not when the key does not match", async () => {
    resetEditorLayoutStore();
    const app = await mountAppRoot(customDsl as any);
    app.render({
      views: () => (
        <CustomShortcutWrapper>
          <button data-testid={FOCUS_TARGET_ID}>read-only view</button>
        </CustomShortcutWrapper>
      ),
    });
    fireEvent.keyDown(screen.getByTestId(FOCUS_TARGET_ID), ctrl("q", "KeyQ"));
    expect(copy).not.toHaveBeenCalled();
    fireEvent.keyDown(screen.getByTestId(FOCUS_TARGET_ID), ctrl("s", "KeyS"));
    await waitFor(() => expect(copy).toHaveBeenCalledWith(SAVED_TEXT));
  }, COLD_TEST_TIMEOUT_MS);
});
