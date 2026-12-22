import { CompletionContext, CompletionResult, Completion } from "@codemirror/autocomplete";
import { EditorState, Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { registerRestorer, restoreProperty } from "test/teardown.test.helpers";

// Phase 30 helpers (code editor). They build CodeMirror pieces for jsdom and stub only the layout API jsdom lacks.

export const CURSOR = "|";

/**
 * A completion context over `doc`; the cursor sits where CURSOR (`|`) stands in `doc` (the marker is removed),
 * or at the end of the text when the marker is absent.
 */
export function contextFor(
  docWithCursor: string,
  options: { explicit?: boolean; extensions?: Extension } = {}
): { context: CompletionContext; state: EditorState; pos: number } {
  const marker = docWithCursor.indexOf(CURSOR);
  const doc = marker < 0 ? docWithCursor : docWithCursor.replace(CURSOR, "");
  const pos = marker < 0 ? doc.length : marker;
  const state = EditorState.create({ doc, extensions: options.extensions });
  return { context: new CompletionContext(state, pos, options.explicit ?? false), state, pos };
}

/** The synchronous result of a completion source (every source of this phase answers synchronously). */
export function syncResult(result: CompletionResult | Promise<CompletionResult | null> | null): CompletionResult | null {
  if (result instanceof Promise) {
    throw new Error("completion source answered asynchronously; the helper only handles synchronous sources");
  }
  return result;
}

export function labelsOf(result: CompletionResult | null): string[] {
  return result ? result.options.map((option) => option.label) : [];
}

export function optionNamed(result: CompletionResult | null, label: string): Completion {
  const option = result?.options.find((candidate) => candidate.label === label);
  if (!option) {
    throw new Error(`no completion labelled ${label}; offered: ${JSON.stringify(labelsOf(result))}`);
  }
  return option;
}

/**
 * jsdom has no layout: CodeMirror measures text through Range.getClientRects / getBoundingClientRect, which jsdom lacks
 * (same stub as comps/comps/jsonComp/jsonEditorComp.test.tsx). Restored by the shared teardown.
 */
export function stubRangeGeometry() {
  const empty = { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON: () => ({}) };
  restoreProperty(Range.prototype, "getClientRects", Object.getOwnPropertyDescriptor(Range.prototype, "getClientRects"));
  restoreProperty(Range.prototype, "getBoundingClientRect", Object.getOwnPropertyDescriptor(Range.prototype, "getBoundingClientRect"));
  Object.defineProperty(Range.prototype, "getClientRects", { configurable: true, writable: true, value: () => [] });
  Object.defineProperty(Range.prototype, "getBoundingClientRect", { configurable: true, writable: true, value: () => empty });
}

/**
 * Mounts an EditorView in the document body. The view is destroyed and its parent removed by the shared teardown at the
 * end of the test at the latest; `destroy` may be called earlier and any number of times.
 */
export function mountView(doc: string, extensions: Extension): { view: EditorView; destroy: () => void } {
  const parent = document.createElement("div");
  document.body.appendChild(parent);
  let destroyed = false;
  const destroy = () => {
    if (destroyed) {
      return;
    }
    destroyed = true;
    view?.destroy();
    parent.remove();
  };
  registerRestorer(destroy);
  let view: EditorView | undefined;
  view = new EditorView({ state: EditorState.create({ doc, extensions }), parent });
  return { view, destroy };
}
