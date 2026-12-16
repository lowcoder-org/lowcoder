import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import React from "react";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { AIHelperProvider, useAIHelper } from "components/ai-helper/context/AIHelperController";
import { CodeEditor, CodeEditorTooltipContainer } from "./codeEditor";
import { CodeEditorProps } from "./codeEditorTypes";
import { registerRestorer } from "test/teardown.test.helpers";
import { stubRangeGeometry } from "test/codeEditor/codeEditor.test.helpers";

const CHANGE_DEBOUNCE_MS = 500; // codeEditor.tsx: the typing timer before `onChange` is called
const COLD_TIMEOUT_MS = 20000;

function HelperProbe() {
  const helper = useAIHelper();
  return <span data-testid="target">{helper?.open ? helper.target?.id : "closed"}</span>;
}

const viewOf = () => EditorView.findFromDOM(document.querySelector(".cm-editor") as HTMLElement)!;
const docOf = () => viewOf().state.doc.toString();

function renderEditor(props: CodeEditorProps = {}, options: { aiHelper?: boolean } = {}) {
  stubRangeGeometry();
  const element = (p: CodeEditorProps) => {
    const editor = <CodeEditor expandable={false} {...p} />;
    return options.aiHelper ? (
      <AIHelperProvider>
        <HelperProbe />
        {editor}
      </AIHelperProvider>
    ) : (
      editor
    );
  };
  const result = render(element(props));
  return { ...result, rerenderEditor: (next: CodeEditorProps) => result.rerender(element(next)) };
}

function useFakeTimers() {
  jest.useFakeTimers();
  registerRestorer(() => jest.useRealTimers());
}

// the CSS that styled-components wrote for the rules of the element's class, whitespace removed
function cssOf(element: Element): string {
  const css = Array.from(document.querySelectorAll("style"))
    .map((style) => style.textContent ?? "")
    .join("")
    .replace(/\s+/g, "");
  return Array.from(element.classList)
    .map((cls) => (css.match(new RegExp(`\\.${cls}[^{]*\\{[^}]*\\}`, "g")) ?? []).join(""))
    .join("");
}
const editorContainer = () => document.querySelector(".cm-editor")!.parentElement!;

describe("CodeEditor content", () => {
  it("shows the value in a CodeMirror editor", async () => {
    renderEditor({ value: "hello {{world}}" });
    await waitFor(() => expect(document.querySelector(".cm-content")).not.toBeNull());
    expect(document.querySelector(".cm-content")!.textContent).toBe("hello {{world}}");
    expect(docOf()).toBe("hello {{world}}");
  });

  it("starts empty without a value", async () => {
    renderEditor({});
    await waitFor(() => expect(document.querySelector(".cm-editor")).not.toBeNull());
    expect(docOf()).toBe("");
  });

  it("replaces the document when the value prop changes while nobody is typing", async () => {
    const { rerenderEditor } = renderEditor({ value: "one" });
    await waitFor(() => expect(docOf()).toBe("one"));
    rerenderEditor({ value: "two" });
    await waitFor(() => expect(docOf()).toBe("two"));
  });

  it("keeps the document when the same value comes back", async () => {
    const { rerenderEditor } = renderEditor({ value: "one" });
    await waitFor(() => expect(docOf()).toBe("one"));
    const view = viewOf();
    view.dispatch({ selection: { anchor: 1 } });
    const stateBefore = view.state;
    rerenderEditor({ value: "one", placeholder: undefined });
    expect(viewOf().state).toBe(stateBefore);
  });

  it("does not replace what is being typed when the value prop changes meanwhile", async () => {
    useFakeTimers();
    const onChange = jest.fn();
    const { rerenderEditor } = renderEditor({ value: "one", onChange });
    await act(async () => {
      jest.advanceTimersByTime(0);
    });
    act(() => {
      viewOf().dispatch({ changes: { from: 3, insert: "!" } });
    });
    rerenderEditor({ value: "other", onChange });
    expect(docOf()).toBe("one!");
    act(() => {
      jest.advanceTimersByTime(CHANGE_DEBOUNCE_MS);
    });
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it("destroys the editor view on unmount", async () => {
    const { unmount } = renderEditor({ value: "x" });
    await waitFor(() => expect(document.querySelector(".cm-editor")).not.toBeNull());
    const view = viewOf();
    const destroy = jest.spyOn(view, "destroy");
    registerRestorer(() => destroy.mockRestore());
    unmount();
    expect(destroy).toHaveBeenCalledTimes(1);
    expect(document.querySelector(".cm-editor")).toBeNull();
  });
});

describe("CodeEditor onChange", () => {
  it("reports the new state once, 500 ms after the last edit", async () => {
    useFakeTimers();
    const onChange = jest.fn();
    renderEditor({ value: "a", onChange });
    await act(async () => {
      jest.advanceTimersByTime(0);
    });
    act(() => {
      viewOf().dispatch({ changes: { from: 1, insert: "b" } });
    });
    act(() => {
      jest.advanceTimersByTime(CHANGE_DEBOUNCE_MS - 1);
    });
    expect(onChange).not.toHaveBeenCalled();
    act(() => {
      viewOf().dispatch({ changes: { from: 2, insert: "c" } });
    });
    act(() => {
      jest.advanceTimersByTime(CHANGE_DEBOUNCE_MS - 1);
    });
    expect(onChange).not.toHaveBeenCalled(); // the second edit restarted the timer
    act(() => {
      jest.advanceTimersByTime(1);
    });
    expect(onChange).toHaveBeenCalledTimes(1);
    expect((onChange.mock.calls[0][0] as EditorState).doc.toString()).toBe("abc");
  });

  it("also reports to extraOnChange and works without any callback", async () => {
    useFakeTimers();
    const extraOnChange = jest.fn();
    renderEditor({ value: "a", extraOnChange });
    await act(async () => {
      jest.advanceTimersByTime(0);
    });
    act(() => {
      viewOf().dispatch({ changes: { from: 1, insert: "b" } });
    });
    expect(extraOnChange).toHaveBeenCalledTimes(1);
    expect(() =>
      act(() => {
        jest.advanceTimersByTime(CHANGE_DEBOUNCE_MS);
      })
    ).not.toThrow();
  });
});

describe("CodeEditor layout props", () => {
  it.each([
    ["medium", "max-height:440px"],
    ["higher", "max-height:256px"],
    ["window", "max-height:320px"],
    ["fill", "height:100%"],
    [undefined, "max-height:180px"],
  ] as const)("sizes the editor for styleName %s", async (styleName, rule) => {
    renderEditor({ value: "x", styleName });
    await waitFor(() => expect(document.querySelector(".cm-editor")).not.toBeNull());
    expect(cssOf(editorContainer())).toContain(rule);
  });

  it("shows line numbers for the styles that have them and lets showLineNum override", async () => {
    const medium = renderEditor({ value: "x", styleName: "medium" });
    await waitFor(() => expect(document.querySelector(".cm-lineNumbers")).not.toBeNull());
    medium.unmount();
    const higher = renderEditor({ value: "x", styleName: "higher" });
    await waitFor(() => expect(document.querySelector(".cm-editor")).not.toBeNull());
    expect(document.querySelector(".cm-lineNumbers")).toBeNull();
    higher.unmount();
    const forced = renderEditor({ value: "x", styleName: "higher", showLineNum: true });
    await waitFor(() => expect(document.querySelector(".cm-lineNumbers")).not.toBeNull());
    forced.unmount();
    renderEditor({ value: "x", styleName: "medium", showLineNum: false });
    await waitFor(() => expect(document.querySelector(".cm-editor")).not.toBeNull());
    expect(document.querySelector(".cm-lineNumbers")).toBeNull();
  });

  it("draws the border red for an error and rounds it when bordered", async () => {
    renderEditor({ value: "x", hasError: true, bordered: true });
    await waitFor(() => expect(document.querySelector(".cm-editor")).not.toBeNull());
    const css = cssOf(editorContainer());
    expect(css).toContain("border:1pxsolid#f73131");
    expect(css).toContain("border-radius:4px");
  });

  it("draws the neutral border and no radius by default", async () => {
    renderEditor({ value: "x" });
    await waitFor(() => expect(document.querySelector(".cm-editor")).not.toBeNull());
    const css = cssOf(editorContainer());
    expect(css).toContain("border:1pxsolid#d7d9e0");
    expect(css).not.toContain("#f73131");
  });

  it("underlines component names on hover only when click-on-name is enabled", async () => {
    const off = renderEditor({ value: "x" });
    await waitFor(() => expect(document.querySelector(".cm-editor")).not.toBeNull());
    expect(cssOf(editorContainer())).not.toContain("cm-click-comp-name");
    off.unmount();
    renderEditor({ value: "x", enableClickCompName: true });
    await waitFor(() => expect(document.querySelector(".cm-editor")).not.toBeNull());
    expect(cssOf(editorContainer())).toContain(".cm-click-comp-name:hover");
  });

  it("marks the component names of the exposing data inside bindings when click-on-name is enabled", async () => {
    renderEditor({
      value: "{{input1.value}} input1 {{other}}",
      enableClickCompName: true,
      exposingData: { input1: { value: 1 } },
    });
    await waitFor(() => expect(document.querySelector(".cm-click-comp-name")).not.toBeNull());
    const marked = Array.from(document.querySelectorAll(".cm-click-comp-name")).map((el) => el.textContent);
    expect(marked).toEqual(["input1"]);
  });

  it("moves the component name marks when the exposing data or the value changes", async () => {
    const props = { enableClickCompName: true, value: "{{a}} {{b}}", exposingData: { a: 1 } };
    const { rerenderEditor } = renderEditor(props);
    const marked = () => Array.from(document.querySelectorAll(".cm-click-comp-name")).map((el) => el.textContent);
    await waitFor(() => expect(marked()).toEqual(["a"]));
    rerenderEditor({ ...props, exposingData: { a: 1, b: 2 } });
    await waitFor(() => expect(marked()).toEqual(["a", "b"]));
    rerenderEditor({ ...props, value: "{{b}}", exposingData: { a: 1, b: 2 } });
    await waitFor(() => expect(marked()).toEqual(["b"]));
  });

  it("shows the placeholder of an empty editor", async () => {
    renderEditor({ placeholder: "type {{ to bind" });
    await waitFor(() => expect(document.querySelector(".cm-placeholder")).not.toBeNull());
    expect(document.querySelector(".cm-placeholder")!.textContent).toBe("type {{ to bind");
  });

  it("styles the tooltip container for lint and completion popups", () => {
    const { container } = render(<CodeEditorTooltipContainer />);
    const css = cssOf(container.firstElementChild!);
    expect(css).toContain(".cm-tooltip");
    expect(css).toContain(".cm-tooltip-autocomplete");
  });
});

describe("CodeEditor interaction", () => {
  it("calls onClick with the event and the view when the editor area is clicked", async () => {
    const onClick = jest.fn();
    renderEditor({ value: "x", onClick });
    await waitFor(() => expect(document.querySelector(".cm-content")).not.toBeNull());
    await waitFor(() => {
      fireEvent.click(document.querySelector(".cm-content")!);
      expect(onClick).toHaveBeenCalled();
    });
    const [event, view] = onClick.mock.calls[0];
    expect(event.type).toBe("click");
    expect(view).toBe(viewOf());
  });

  it("renders the widget popup of the caller with the view", async () => {
    const widgetPopup = jest.fn((view: EditorView) => <div data-testid="popup">{view.state.doc.length}</div>);
    renderEditor({ value: "abcd", widgetPopup });
    expect((await screen.findByTestId("popup")).textContent).toBe("4");
    expect(widgetPopup.mock.calls[0][0]).toBe(viewOf());
  });

  it("shows the eval card while the editor is focused, with its title, content and tips", async () => {
    renderEditor({ value: "{{1}}", cardTitle: "Result", cardContent: "the content", cardTips: <b>a tip</b> });
    await waitFor(() => expect(document.querySelector(".cm-content")).not.toBeNull());
    expect(screen.queryByText("the content")).toBeNull();
    act(() => viewOf().focus());
    expect(await screen.findByText("the content")).toBeTruthy();
    expect(screen.getByText("Result")).toBeTruthy();
    expect(screen.getByText("a tip")).toBeTruthy();
    act(() => viewOf().contentDOM.blur());
    await waitFor(() => expect(screen.queryByText("the content")).toBeNull());
  });

  it("shows an empty card body when no content is given", async () => {
    renderEditor({ value: "{{1}}", cardTitle: "Only title" });
    await waitFor(() => expect(document.querySelector(".cm-content")).not.toBeNull());
    act(() => viewOf().focus());
    expect(await screen.findByText("Only title")).toBeTruthy();
  });

  it("renders the rich content of the card in place of the plain content", async () => {
    renderEditor({
      value: "{{1}}",
      cardContent: "plain",
      cardRichContent: (content) => <i>rich:{content}</i>,
    });
    await waitFor(() => expect(document.querySelector(".cm-content")).not.toBeNull());
    act(() => viewOf().focus());
    expect(await screen.findByText("rich:plain")).toBeTruthy();
  });

  it("never shows the card when disableCard is set", async () => {
    const onFocus = jest.fn();
    renderEditor({ value: "{{1}}", cardContent: "hidden card", disableCard: true, onFocus });
    await waitFor(() => expect(document.querySelector(".cm-content")).not.toBeNull());
    act(() => viewOf().focus());
    await waitFor(() => expect(onFocus).toHaveBeenCalledWith(true)); // the editor knows it has focus
    await act(async () => {});
    expect(screen.queryByText("hidden card")).toBeNull();
  });

  it("shows the card for Function code only when it has an error", async () => {
    const onFocus = jest.fn();
    const ok = renderEditor({ value: "return 1", codeType: "Function", cardContent: "fn card", hasError: false, onFocus });
    await waitFor(() => expect(document.querySelector(".cm-content")).not.toBeNull());
    act(() => viewOf().focus());
    await waitFor(() => expect(onFocus).toHaveBeenCalledWith(true));
    await act(async () => {});
    expect(screen.queryByText("fn card")).toBeNull();
    ok.unmount();
    renderEditor({ value: "return 1", codeType: "Function", cardContent: "fn card", hasError: true });
    await waitFor(() => expect(document.querySelector(".cm-content")).not.toBeNull());
    act(() => viewOf().focus());
    expect(await screen.findByText("fn card")).toBeTruthy();
  });
});

describe("CodeEditor AI help", () => {
  it("offers the AI help button when enabled inside a provider", async () => {
    renderEditor({ value: "x", enableAIHelp: true, label: "Query body" }, { aiHelper: true });
    expect(await screen.findByRole("button", { name: "Ask AI for help" })).toBeTruthy();
  });

  it("offers no AI help button unless enabled", async () => {
    renderEditor({ value: "x" }, { aiHelper: true });
    await waitFor(() => expect(document.querySelector(".cm-editor")).not.toBeNull());
    expect(screen.queryByRole("button", { name: "Ask AI for help" })).toBeNull();
  });

  it("identifies the target by the aiHelp fields, preferring aiHelp.label over the label prop", async () => {
    renderEditor(
      { value: "select 1", language: "sql", enableAIHelp: true, label: "ignored", aiHelp: { label: "SQL body", queryName: "q1" } },
      { aiHelper: true }
    );
    fireEvent.click(await screen.findByRole("button", { name: "Ask AI for help" }));
    expect(screen.getByTestId("target").textContent).toBe("q1|SQL body|sql");
  });

  it("falls back to the string label prop, and to no label for a node label", async () => {
    const labelled = renderEditor({ value: "1", language: "javascript", enableAIHelp: true, label: "Body" }, { aiHelper: true });
    fireEvent.click(await screen.findByRole("button", { name: "Ask AI for help" }));
    expect(screen.getByTestId("target").textContent).toBe("Body|javascript");
    labelled.unmount();
    renderEditor({ value: "1", language: "javascript", enableAIHelp: true, label: <b>Node</b> }, { aiHelper: true });
    fireEvent.click(await screen.findByRole("button", { name: "Ask AI for help" }));
    expect(screen.getByTestId("target").textContent).toBe("javascript");
  });
});

describe("CodeEditor expandable panel", () => {
  it("offers the open button and opens a second, larger editor with the same value", async () => {
    stubRangeGeometry();
    render(<CodeEditor value="expand me" label="Body" />);
    await waitFor(() => expect(document.querySelector(".cm-editor")).not.toBeNull());
    const open = document.querySelector(".code-editor-panel-open-button") as HTMLElement;
    expect(open).not.toBeNull();
    fireEvent.click(open);
    await waitFor(() => expect(document.querySelectorAll(".cm-editor").length).toBe(2), { timeout: COLD_TIMEOUT_MS });
    const editors = Array.from(document.querySelectorAll(".cm-editor")).map((el) => EditorView.findFromDOM(el as HTMLElement)!.state.doc.toString());
    expect(editors).toEqual(["expand me", "expand me"]);
  }, COLD_TIMEOUT_MS);

  it("opens the panel of an editor that has no label", async () => {
    stubRangeGeometry();
    render(<CodeEditor value="no label" />);
    await waitFor(() => expect(document.querySelector(".code-editor-panel-open-button")).not.toBeNull());
    fireEvent.click(document.querySelector(".code-editor-panel-open-button") as HTMLElement);
    await waitFor(() => expect(document.querySelectorAll(".cm-editor").length).toBe(2), { timeout: COLD_TIMEOUT_MS });
  }, COLD_TIMEOUT_MS);

  it("does not offer the open button when not expandable", async () => {
    renderEditor({ value: "x" });
    await waitFor(() => expect(document.querySelector(".cm-editor")).not.toBeNull());
    expect(document.querySelector(".code-editor-panel-open-button")).toBeNull();
  });
});
