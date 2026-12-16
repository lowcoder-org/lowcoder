import { act, fireEvent, renderHook, waitFor } from "@testing-library/react";
import React from "react";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { foldEffect } from "@codemirror/language";
import { startCompletion, currentCompletions, completionStatus } from "@codemirror/autocomplete";
import { diagnosticCount, forceLinting, forEachDiagnostic } from "@codemirror/lint";
import { messageInstance } from "lowcoder-design/src/components/GlobalInstances";
import { trans } from "i18n";
import { QueryContext } from "../../util/context/QueryContext";
import { CodeEditorProps, MetaDataContext } from "./codeEditorTypes";
import {
  esLintSourceFor,
  languageExtension,
  lineNoExtension,
  placeholderExtension,
  themeExtension,
  useAutocompletionExtension,
  useChangeExtension,
  useCompletionSources,
  useExtensions,
  useFocusExtension,
} from "./extensions";
import { contextFor, labelsOf, mountView, stubRangeGeometry, syncResult } from "test/codeEditor/codeEditor.test.helpers";

// antd's global message instance is only filled while the app shell is mounted; the editor only calls error/warning on it
jest.mock("lowcoder-design/src/components/GlobalInstances", () => ({
  __esModule: true,
  default: () => null,
  messageInstance: { error: jest.fn(), warning: jest.fn() },
}));

const COLD_TIMEOUT_MS = 20000; // eslint4b-prebuilt (the linter) is a large lazy module: cold start only

function sourcesFor(props: CodeEditorProps, wrapper?: React.ComponentType<{ children: React.ReactNode }>) {
  return renderHook(() => useCompletionSources(props), { wrapper }).result.current;
}

function offered(sources: ReturnType<typeof sourcesFor>, docWithCursor: string): string[] {
  const { context } = contextFor(docWithCursor);
  return sources.flatMap((source) => labelsOf(syncResult(source(context) as any)));
}

describe("useFocusExtension", () => {
  // CodeMirror reports a focus change from a 10 ms timer, so the assertions wait for it
  it("reports focus and blur of the editor to the callback and the returned flag", async () => {
    stubRangeGeometry();
    const onFocus = jest.fn();
    const hook = renderHook(() => useFocusExtension(onFocus));
    const mounted = mountView("abc", hook.result.current[0]);
    try {
      expect(hook.result.current[1]).toBe(false);
      act(() => mounted.view.focus());
      await waitFor(() => expect(onFocus).toHaveBeenLastCalledWith(true));
      expect(hook.result.current[1]).toBe(true);
      act(() => {
        mounted.view.contentDOM.blur();
      });
      await waitFor(() => expect(onFocus).toHaveBeenLastCalledWith(false));
      expect(hook.result.current[1]).toBe(false);
      expect(onFocus).toHaveBeenCalledTimes(2);
    } finally {
      mounted.destroy();
    }
  });

  it("works without a callback and keeps one extension across renders", () => {
    const hook = renderHook(() => useFocusExtension(undefined));
    const first = hook.result.current[0];
    hook.rerender();
    expect(hook.result.current[0]).toBe(first);
  });

  it("calls the latest callback after a rerender, with no new extension", async () => {
    stubRangeGeometry();
    const first = jest.fn();
    let onFocus = first;
    const hook = renderHook(() => useFocusExtension(onFocus));
    const mounted = mountView("abc", hook.result.current[0]);
    try {
      const later = jest.fn();
      onFocus = later;
      hook.rerender();
      act(() => mounted.view.focus());
      await waitFor(() => expect(later).toHaveBeenCalledWith(true));
      expect(first).not.toHaveBeenCalled();
    } finally {
      mounted.destroy();
    }
  });
});

describe("lineNoExtension and placeholderExtension", () => {
  it("shows a line number gutter only when asked", () => {
    stubRangeGeometry();
    const shown = mountView("a\nb", lineNoExtension(true));
    const hidden = mountView("a\nb", lineNoExtension(false));
    try {
      expect(shown.view.dom.querySelector(".cm-lineNumbers")).not.toBeNull();
      expect(shown.view.dom.querySelector(".cm-foldGutter")).not.toBeNull();
      expect(hidden.view.dom.querySelector(".cm-gutters")).toBeNull();
      expect(lineNoExtension(undefined)).toEqual([]);
    } finally {
      shown.destroy();
      hidden.destroy();
    }
  });

  it("renders the fold gutter markers of an open and a folded range", () => {
    stubRangeGeometry();
    const { view, destroy } = mountView("function a() {\n  1;\n}", [lineNoExtension(true), languageExtension("javascript")]);
    try {
      const marker = view.dom.querySelector(".cm-foldGutter .cm-gutterElement div");
      expect(marker?.querySelector("svg")).not.toBeNull();
    } finally {
      destroy();
    }
  });

  it("replaces a folded range by the placeholder icon", () => {
    stubRangeGeometry();
    const doc = "function a() {\n  1;\n}";
    const { view, destroy } = mountView(doc, [lineNoExtension(true), languageExtension("javascript")]);
    try {
      view.dispatch({ effects: foldEffect.of({ from: "function a() {".length, to: doc.length - 1 }) });
      const icon = view.contentDOM.querySelector("svg");
      expect(icon).not.toBeNull();
      const placeholder = icon!.parentElement as HTMLElement;
      expect(placeholder.style.display).toBe("inline-flex");
      expect(view.contentDOM.textContent).not.toContain("1;"); // the folded body is hidden
      expect(view.state.doc.toString()).toBe(doc);
    } finally {
      destroy();
    }
  });

  it("shows the placeholder text in an empty editor and nothing when none is given", () => {
    stubRangeGeometry();
    const withText = mountView("", placeholderExtension("type here"));
    const without = mountView("", placeholderExtension(""));
    try {
      expect(withText.view.dom.querySelector(".cm-placeholder")?.textContent).toBe("type here");
      expect(without.view.dom.querySelector(".cm-placeholder")).toBeNull();
      expect(placeholderExtension(undefined)).toEqual([]);
    } finally {
      withText.destroy();
      without.destroy();
    }
  });

  it("accepts an element as placeholder", () => {
    stubRangeGeometry();
    const hint = document.createElement("i");
    hint.textContent = "pick";
    const mounted = mountView("", placeholderExtension(hint));
    try {
      expect(mounted.view.dom.querySelector(".cm-placeholder")?.textContent).toBe("pick");
    } finally {
      mounted.destroy();
    }
  });
});

describe("useChangeExtension", () => {
  function typed(onChange?: (s: EditorState) => void, extra?: (s: EditorState) => void) {
    stubRangeGeometry();
    const hook = renderHook(() => useChangeExtension(onChange, extra));
    return mountView("ab", hook.result.current);
  }

  it("calls onChange with the new state when the document changes", () => {
    const onChange = jest.fn();
    const m = typed(onChange);
    try {
      m.view.dispatch({ changes: { from: 2, insert: "c" } });
      expect(onChange).toHaveBeenCalledTimes(1);
      expect((onChange.mock.calls[0][0] as EditorState).doc.toString()).toBe("abc");
    } finally {
      m.destroy();
    }
  });

  it("does not call onChange for a selection-only change", () => {
    const onChange = jest.fn();
    const m = typed(onChange);
    try {
      m.view.dispatch({ selection: { anchor: 1 } });
      expect(onChange).not.toHaveBeenCalled();
    } finally {
      m.destroy();
    }
  });

  it("calls onChange first and then extraOnChange", () => {
    const calls: string[] = [];
    const m = typed(
      () => calls.push("onChange"),
      () => calls.push("extra")
    );
    try {
      m.view.dispatch({ changes: { from: 0, insert: "x" } });
      expect(calls).toEqual(["onChange", "extra"]);
    } finally {
      m.destroy();
    }
  });

  it("calls only extraOnChange when there is no onChange, and nothing when neither is given", () => {
    const extra = jest.fn();
    const withExtra = typed(undefined, extra);
    const none = typed(undefined, undefined);
    try {
      withExtra.view.dispatch({ changes: { from: 0, insert: "x" } });
      expect(extra).toHaveBeenCalledTimes(1);
      expect(() => none.view.dispatch({ changes: { from: 0, insert: "x" } })).not.toThrow();
    } finally {
      withExtra.destroy();
      none.destroy();
    }
  });
});

describe("useCompletionSources", () => {
  const DATA = { input1: { value: 1 } };
  const withQueryContext = (disableJSCompletion: boolean) =>
    function Wrapper({ children }: { children: React.ReactNode }) {
      return <QueryContext.Provider value={{ disableJSCompletion } as any}>{children}</QueryContext.Provider>;
    };

  it("offers the exposed data and the javascript globals inside a binding for the default language", () => {
    const sources = sourcesFor({ exposingData: DATA });
    expect(sources).toHaveLength(2);
    const labels = offered(sources, "{{in");
    expect(labels).toContain("input1");
    expect(offered(sources, "{{par")).toContain("parseInt");
  });

  it("offers no completion for css", () => {
    expect(sourcesFor({ language: "css", exposingData: DATA })).toEqual([]);
  });

  it("leaves out the javascript globals when the query context disables them", () => {
    const sources = sourcesFor({ exposingData: DATA }, withQueryContext(true));
    expect(sources).toHaveLength(1);
    expect(offered(sources, "{{par")).not.toContain("parseInt");
    expect(offered(sources, "{{in")).toContain("input1");
  });

  it("keeps the javascript globals when the query context does not disable them", () => {
    expect(sourcesFor({}, withQueryContext(false))).toHaveLength(2);
  });

  it("adds the sql keywords and the meta data of the context when meta completion is enabled", () => {
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <MetaDataContext.Provider value={{ customers: "table" }}>{children}</MetaDataContext.Provider>
    );
    const sources = sourcesFor({ enableMetaCompletion: true, language: "sql" }, wrapper);
    expect(sources).toHaveLength(3);
    const labels = offered(sources, "cus");
    expect(labels).toContain("customers");
    expect(labels).toContain("CURSOR");
    expect(offered(sourcesFor({ language: "sql" }), "cus")).not.toContain("customers");
  });

  it("makes every source treat the whole text as javascript for Function code", () => {
    const sources = sourcesFor({ codeType: "Function", exposingData: DATA });
    expect(offered(sources, "in")).toContain("input1");
    const notFunction = sourcesFor({ exposingData: DATA });
    expect(offered(notFunction, "in")).toEqual([]);
  });

  it("returns the same functions while the inputs are unchanged", () => {
    const hook = renderHook(() => useCompletionSources({ exposingData: DATA }));
    const first = hook.result.current;
    hook.rerender();
    expect(hook.result.current).toEqual(first);
    first.forEach((source, i) => expect(hook.result.current[i]).toBe(source));
  });
});

describe("useAutocompletionExtension", () => {
  it("opens the completion list in a mounted editor for text inside a binding", async () => {
    stubRangeGeometry();
    const hook = renderHook(() => useAutocompletionExtension({ exposingData: { input1: { value: 1 }, input2: 2 } }));
    const m = mountView("{{in", hook.result.current);
    try {
      m.view.dispatch({ selection: { anchor: 4 } });
      await act(async () => {
        startCompletion(m.view);
      });
      await waitFor(() => expect(completionStatus(m.view.state)).toBe("active"));
      const labels = currentCompletions(m.view.state).map((c) => c.label);
      console.log("[useAutocompletionExtension]", labels);
      expect(labels).toEqual(expect.arrayContaining(["input1", "input2"]));
    } finally {
      m.destroy();
    }
  });
});

describe("languageExtension and themeExtension", () => {
  const press = (view: EditorView, key: string, mods: Record<string, boolean> = {}) =>
    act(() => {
      fireEvent.keyDown(view.contentDOM, { key, ...mods });
    });

  it("formats the document with the formatter of its language on Mod-l", async () => {
    stubRangeGeometry();
    const m = mountView("select a,b from t", languageExtension("sql"));
    try {
      press(m.view, "l", { ctrlKey: true });
      await waitFor(() => expect(m.view.state.doc.toString()).toBe("select\n  a,\n  b\nfrom\n  t"));
      expect(messageInstance.error).not.toHaveBeenCalled();
    } finally {
      m.destroy();
    }
  });

  it("formats javascript code of a Function on Mod-l", async () => {
    stubRangeGeometry();
    const m = mountView("let a=1;let b=2", languageExtension("javascript", "Function"));
    try {
      press(m.view, "l", { ctrlKey: true });
      await waitFor(() => expect(m.view.state.doc.toString()).toBe("let a = 1\nlet b = 2"), { timeout: COLD_TIMEOUT_MS });
    } finally {
      m.destroy();
    }
  }, COLD_TIMEOUT_MS);

  it("shows the error of a formatter that fails", async () => {
    stubRangeGeometry();
    const m = mountView("let a = ;;; (", languageExtension("javascript", "Function"));
    try {
      press(m.view, "l", { ctrlKey: true });
      await waitFor(() => expect(messageInstance.error).toHaveBeenCalledTimes(1), { timeout: COLD_TIMEOUT_MS });
      const shown = (messageInstance.error as jest.Mock).mock.calls[0][0];
      console.log("[languageExtension] formatter error:", String(shown).slice(0, 80));
      expect(typeof shown).toBe("string");
      expect(shown.length).toBeGreaterThan(0);
      expect(m.view.state.doc.toString()).toBe("let a = ;;; (");
    } finally {
      m.destroy();
    }
  }, COLD_TIMEOUT_MS);

  it("warns that the language has no formatter, and leaves the text, for json", () => {
    stubRangeGeometry();
    const m = mountView("{}", languageExtension("json"));
    try {
      press(m.view, "l", { ctrlKey: true });
      expect(messageInstance.warning).toHaveBeenCalledWith(trans("codeEditor.notSupportAutoFormat"));
      expect(m.view.state.doc.toString()).toBe("{}");
    } finally {
      m.destroy();
    }
  });

  it("defaults to javascript and exposes the theme as one extension", () => {
    stubRangeGeometry();
    const m = mountView("const a = 1", languageExtension(undefined, "Function"));
    try {
      expect(m.view.state.facet(EditorState.languageData).length).toBeGreaterThan(0);
    } finally {
      m.destroy();
    }
    expect(themeExtension()).toBe(themeExtension());
  });
});

describe("esLintSourceFor", () => {
  async function lint(doc: string, isAsync: boolean) {
    stubRangeGeometry();
    const m = mountView(doc, languageExtension("javascript", "Function"));
    try {
      const diagnostics = await esLintSourceFor(isAsync)(m.view);
      console.log("[esLintSourceFor]", isAsync, diagnostics.map((d) => d.message));
      return diagnostics.map((d) => d.message);
    } finally {
      m.destroy();
    }
  }

  it("reports undefined names and unused-style errors of the recommended rules", async () => {
    expect(await lint("return missing + 1", false)).toContain("'missing' is not defined.");
  }, COLD_TIMEOUT_MS);

  it("reports nothing for clean code", async () => {
    expect(await lint("const a = 1; return a", false)).toEqual([]);
  }, COLD_TIMEOUT_MS);

  it("accepts a top level await only for an async body", async () => {
    expect(await lint("await Promise.resolve(1)", false)).toEqual([expect.stringMatching(/^Parsing error/)]);
    expect(await lint("await Promise.resolve(1)", true)).toEqual([]);
  }, COLD_TIMEOUT_MS);
});

describe("useExtensions", () => {
  const press = (view: EditorView, key: string, mods: Record<string, boolean> = {}) =>
    act(() => {
      fireEvent.keyDown(view.contentDOM, { key, ...mods });
    });

  function mountWith(props: CodeEditorProps, doc: string) {
    stubRangeGeometry();
    const hook = renderHook((p: CodeEditorProps) => useExtensions(p), { initialProps: props });
    const mounted = mountView(doc, hook.result.current.extensions);
    return { hook, ...mounted };
  }

  it("applies the placeholder, line numbers and onChange of the props to a mounted editor", () => {
    const onChange = jest.fn();
    const m = mountWith({ placeholder: "write", showLineNum: true, onChange }, "");
    try {
      expect(m.view.dom.querySelector(".cm-placeholder")?.textContent).toBe("write");
      expect(m.view.dom.querySelector(".cm-lineNumbers")).not.toBeNull();
      m.view.dispatch({ changes: { from: 0, insert: "x" } });
      expect(onChange).toHaveBeenCalledTimes(1);
    } finally {
      m.destroy();
    }
  });

  it("tracks the focus state of the editor", async () => {
    const onFocus = jest.fn();
    const m = mountWith({ onFocus }, "a");
    try {
      expect(m.hook.result.current.isFocus).toBe(false);
      act(() => m.view.focus());
      await waitFor(() => expect(m.hook.result.current.isFocus).toBe(true));
      expect(onFocus).toHaveBeenCalledWith(true);
    } finally {
      m.destroy();
    }
  });

  it("reconfigures a mounted editor when a prop changes, and only what changed", () => {
    const m = mountWith({ placeholder: "first" }, "");
    try {
      expect(m.view.dom.querySelector(".cm-placeholder")?.textContent).toBe("first");
      m.hook.rerender({ placeholder: "second" });
      act(() => m.hook.result.current.reconfigure(m.view));
      expect(m.view.dom.querySelector(".cm-placeholder")?.textContent).toBe("second");
      const before = m.view.state;
      act(() => m.hook.result.current.reconfigure(m.view));
      expect(m.view.state).toBe(before); // nothing changed: no transaction
      expect(() => m.hook.result.current.reconfigure(undefined)).not.toThrow();
    } finally {
      m.destroy();
    }
  });

  it("indents the selection on Tab and inserts a tab for an empty selection, Shift-Tab outdents", () => {
    const m = mountWith({ indentWithTab: true, language: "javascript" }, "a\nb");
    try {
      m.view.dispatch({ selection: { anchor: 0 } });
      press(m.view, "Tab");
      expect(m.view.state.doc.toString()).toMatch(/^\s+a\nb$/);
      m.view.dispatch({ selection: { anchor: 0, head: m.view.state.doc.length } });
      press(m.view, "Tab");
      const indented = m.view.state.doc.toString().split("\n");
      expect(indented.every((line) => /^\s/.test(line))).toBe(true);
      press(m.view, "Tab", { shiftKey: true });
      expect(m.view.state.doc.toString().split("\n")[1]).not.toBe(indented[1]);
    } finally {
      m.destroy();
    }
  });

  it("does not bind Tab when indentWithTab is turned off", () => {
    const m = mountWith({ indentWithTab: false }, "a");
    try {
      m.view.dispatch({ selection: { anchor: 0 } });
      press(m.view, "Tab");
      expect(m.view.state.doc.toString()).toBe("a");
    } finally {
      m.destroy();
    }
  });

  it("lints PureJSON code as json, and drops the lint of the mounted editor when the code type changes", async () => {
    stubRangeGeometry();
    const hook = renderHook((p: CodeEditorProps) => useExtensions(p), { initialProps: { codeType: "PureJSON", language: "json" } as CodeEditorProps });
    const m = mountView('{"a": }', hook.result.current.extensions);
    try {
      act(() => forceLinting(m.view));
      await waitFor(() => expect(diagnosticCount(m.view.state)).toBeGreaterThan(0));
      hook.rerender({ codeType: "JSON", language: "json" });
      act(() => hook.result.current.reconfigure(m.view));
      expect(diagnosticCount(m.view.state)).toBe(0);
      act(() => m.view.dispatch({ changes: { from: 0, to: m.view.state.doc.length, insert: '{"b": ]' } })); // another invalid edit
      act(() => forceLinting(m.view));
      await act(async () => {}); // a lint cycle that no longer exists has nothing to publish
      expect(diagnosticCount(m.view.state)).toBe(0);
    } finally {
      m.destroy();
    }
  });

  it("filters the 'is not defined' lint of Function code for exposed names and library names, and strips source and actions", async () => {
    stubRangeGeometry();
    const hook = renderHook((p: CodeEditorProps) => useExtensions(p), {
      initialProps: { codeType: "Function", language: "javascript", exposingData: { input1: { value: 1 } } } as CodeEditorProps,
    });
    const m = mountView("return input1.value + uuid + missing", hook.result.current.extensions);
    try {
      act(() => forceLinting(m.view));
      await waitFor(() => expect(diagnosticCount(m.view.state)).toBeGreaterThan(0), { timeout: COLD_TIMEOUT_MS });
      const found: { message: string; source?: string; actions?: unknown }[] = [];
      forEachDiagnostic(m.view.state, (d) => found.push(d));
      console.log("[useExtensions lint]", found.map((d) => d.message));
      const messages = found.map((d) => d.message);
      expect(messages).toContain("'missing' is not defined.");
      expect(messages).not.toContain("'input1' is not defined.");
      expect(messages).not.toContain("'uuid' is not defined.");
      found.forEach((d) => {
        expect(d.source).toBeUndefined();
        expect(d.actions).toBeUndefined();
      });
    } finally {
      m.destroy();
    }
  }, COLD_TIMEOUT_MS);
});
