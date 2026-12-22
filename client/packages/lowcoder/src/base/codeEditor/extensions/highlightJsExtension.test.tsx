import { renderHook } from "@testing-library/react";
import { CodeType } from "lowcoder-core";
import { highlightJsTheme, useHighlightJsExtension } from "./highlightJsExtension";
import { mountView, stubRangeGeometry } from "test/codeEditor/codeEditor.test.helpers";

type Segment = { value: string; success: boolean };

function marksOf(doc: string, codeType: CodeType, segments?: Segment[]) {
  stubRangeGeometry();
  const { result } = renderHook(() => useHighlightJsExtension(codeType, segments));
  const mounted = mountView(doc, result.current);
  const read = (cls: string) => Array.from(mounted.view.dom.querySelectorAll(`.${cls}`)).map((el) => el.textContent);
  return { ...mounted, success: read("cm-success-highlight"), error: read("cm-error-highlight"), read };
}

describe("useHighlightJsExtension", () => {
  it("marks the successful and the failed segments of the value with their classes", () => {
    const m = marksOf("ab {{1}} cd {{x}}", "JSON", [
      { value: "ab ", success: true },
      { value: "{{x}}", success: false },
    ]);
    try {
      console.log("[highlightJs]", m.success, m.error);
      expect(m.success).toEqual(["ab "]);
      expect(m.error).toEqual(["{{x}}"]);
    } finally {
      m.destroy();
    }
  });

  it("searches each segment after the end of the previous one, so a repeated value marks its second occurrence", () => {
    const m = marksOf("aa aa", "JSON", [
      { value: "aa", success: true },
      { value: "aa", success: false },
    ]);
    try {
      expect(m.success).toEqual(["aa"]);
      expect(m.error).toEqual(["aa"]);
      expect(m.view.dom.querySelector(".cm-success-highlight")!.nextSibling?.nodeValue ?? "").toBe(" ");
    } finally {
      m.destroy();
    }
  });

  it("skips a segment that is not found in the text", () => {
    const m = marksOf("abc", "JSON", [
      { value: "zzz", success: true },
      { value: "abc", success: false },
    ]);
    try {
      expect(m.success).toEqual([]);
      expect(m.error).toEqual(["abc"]);
    } finally {
      m.destroy();
    }
  });

  it.each([
    ["no segments", undefined],
    ["an empty segment list", [] as Segment[]],
  ])("marks nothing for %s", (_name, segments) => {
    const m = marksOf("abc", "JSON", segments);
    try {
      expect(m.success).toEqual([]);
      expect(m.error).toEqual([]);
    } finally {
      m.destroy();
    }
  });

  it("marks nothing for an empty document even when segments exist", () => {
    const m = marksOf("", "JSON", [{ value: "x", success: true }]);
    try {
      expect(m.success).toEqual([]);
    } finally {
      m.destroy();
    }
  });

  it("is an empty extension for Function code, which is linted instead", () => {
    const { result } = renderHook(() => useHighlightJsExtension("Function", [{ value: "a", success: true }]));
    expect(result.current).toEqual([]);
  });

  it("updates the marks from the latest segments when the document changes", () => {
    stubRangeGeometry();
    let segments: Segment[] = [{ value: "ab", success: true }];
    const { result, rerender } = renderHook(() => useHighlightJsExtension("JSON", segments));
    const m = mountView("ab", result.current);
    try {
      expect(m.view.dom.querySelectorAll(".cm-success-highlight")).toHaveLength(1);
      segments = [{ value: "abc", success: false }];
      rerender();
      m.view.dispatch({ changes: { from: 2, insert: "c" } });
      expect(m.view.dom.querySelectorAll(".cm-success-highlight")).toHaveLength(0);
      expect(Array.from(m.view.dom.querySelectorAll(".cm-error-highlight")).map((el) => el.textContent)).toEqual(["abc"]);
    } finally {
      m.destroy();
    }
  });

  it("keeps one extension instance while the code type stays the same", () => {
    const { result, rerender } = renderHook(() => useHighlightJsExtension("JSON", undefined));
    const first = result.current;
    rerender();
    expect(result.current).toBe(first);
  });

  it("styles the two highlight classes", () => {
    expect(Object.keys(highlightJsTheme)).toEqual([".cm-success-highlight", ".cm-error-highlight"]);
  });
});
