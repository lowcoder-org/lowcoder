import { javascript } from "@codemirror/lang-javascript";
import { json } from "@codemirror/lang-json";
import { Extension } from "@codemirror/state";
import { highlightSyntaxExtension } from "./highlightSyntax";
import { mountView, stubRangeGeometry } from "test/codeEditor/codeEditor.test.helpers";
import type { Language } from "../codeEditorTypes";
import type { CodeType } from "lowcoder-core";

const LANGUAGES: Record<string, Extension> = { javascript: javascript(), json: json() };

// the text of every element that carries a highlight class of the default style (`ͼ` prefixed classes)
function highlighted(doc: string, language: Language, codeType?: CodeType, parser = LANGUAGES[language]) {
  stubRangeGeometry();
  const mounted = mountView(doc, [parser, highlightSyntaxExtension(language, codeType)]);
  const spans = Array.from(mounted.view.dom.querySelectorAll(".cm-line span[class]")).map((el) => el.textContent);
  return { ...mounted, spans };
}

describe("highlightSyntaxExtension", () => {
  it("highlights the tokens of a javascript document when a code type is set", () => {
    const m = highlighted("const a = 1", "javascript", "Function");
    try {
      console.log("[highlightSyntax] Function", m.spans);
      expect(m.spans).toEqual(expect.arrayContaining(["const"]));
      expect(m.spans).toEqual(expect.arrayContaining(["1"]));
    } finally {
      m.destroy();
    }
  });

  it("highlights only the binding interiors of a javascript string document (no code type)", () => {
    const m = highlighted("const x {{ 1 }} const y", "javascript", undefined);
    try {
      console.log("[highlightSyntax] bindings", m.spans);
      // text outside {{ }} is not tokenised as javascript; the `1` inside the binding is
      expect(m.spans).toContain("1");
      expect(m.spans).not.toContain("const");
    } finally {
      m.destroy();
    }
  });

  it("highlights nothing for a javascript string document without any binding", () => {
    const m = highlighted("const a = 1", "javascript", undefined);
    try {
      expect(m.spans).toEqual([]);
    } finally {
      m.destroy();
    }
  });

  it("highlights a whole json document for json language and codeType set to JSON", () => {
    const m = highlighted('{"a": 1, "b": true}', "json", "JSON");
    try {
      console.log("[highlightSyntax] json", m.spans);
      expect(m.spans).toEqual(expect.arrayContaining(["1", "true"]));
    } finally {
      m.destroy();
    }
  });

  it("highlights all the text for json language without a code type, as the filter applies to javascript only", () => {
    const m = highlighted('{"a": 1}', "json", undefined);
    try {
      expect(m.spans).toContain("1");
    } finally {
      m.destroy();
    }
  });

  it("rebuilds the marks when the document changes", () => {
    stubRangeGeometry();
    const m = mountView("a = 1", [javascript(), highlightSyntaxExtension("javascript", "Function")]);
    try {
      const before = Array.from(m.view.dom.querySelectorAll(".cm-line span[class]")).map((el) => el.textContent);
      m.view.dispatch({ changes: { from: 0, to: 5, insert: "const b = 2" } });
      const after = Array.from(m.view.dom.querySelectorAll(".cm-line span[class]")).map((el) => el.textContent);
      console.log("[highlightSyntax] update", before, after);
      expect(before).not.toContain("const");
      expect(after).toContain("const");
      expect(after).toContain("2");
    } finally {
      m.destroy();
    }
  });

  it("highlights nothing when no language parses the document (empty syntax tree)", () => {
    stubRangeGeometry();
    const m = mountView("const a = 1", [highlightSyntaxExtension("javascript", "Function")]);
    try {
      expect(m.view.dom.querySelectorAll(".cm-line span[class]")).toHaveLength(0);
    } finally {
      m.destroy();
    }
  });
});
