import { css } from "@codemirror/lang-css";
import { CssCompletionSource } from "./cssCompletionSource";
import { contextFor, labelsOf, syncResult } from "test/codeEditor/codeEditor.test.helpers";

// COV-DEAD-014: nothing registers CssCompletionSource (extensions.tsx:361 is commented out); it is tested as a unit only.
describe("CssCompletionSource", () => {
  it("offers css property names for a property being typed in a rule", () => {
    const { context } = contextFor("a { colo", { extensions: css() });
    const result = syncResult(new CssCompletionSource().completionSource(context));
    console.log("[cssCompletionSource]", labelsOf(result).slice(0, 5));
    expect(result?.from).toBe("a { ".length);
    expect(labelsOf(result)).toContain("color");
  });

  it("answers nothing in plain text outside a rule's property position", () => {
    const { context } = contextFor("{{", { extensions: css() });
    expect(syncResult(new CssCompletionSource().completionSource(context))).toBeNull();
  });
});
