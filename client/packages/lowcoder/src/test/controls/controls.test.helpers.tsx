import { act, render, RenderResult, waitFor } from "@testing-library/react";
import { EditorView } from "base/codeEditor/codeMirror";
import { ReactNode, useEffect, useState } from "react";
import { Comp, CompAction } from "lowcoder-core";
import { EditorContext } from "comps/editorState";
import { createEditorStore, EditorStoreProvider } from "comps/editorStore";
import { evalAndReduce } from "comps/utils";
import { restoreProperty } from "test/teardown.test.helpers";
import { CompNameContext } from "comps/editorState";

// Phase-local helper of the property-control tests (client coverage phase 10). A control is a comp whose property view
// is rendered by its own `propertyView(...)`, not through a comp container, and whose value can be anything, falsy values
// included (which `mountComp` refuses). The host below owns the one comp instance, reduces every dispatched action into it
// and evaluates it the way the container does (`evalAndReduce`), then re-renders the node the test builds from the new
// instance. Limits: no deferred action queue and no debounce (a control's own `handleChange` debounces are the tests' business);
// the editor state is whatever the test passes (a fake object with the methods the control reads, or a real `EditorState`).

type ControlConstructor = new (params: any) => Comp<any, any, any>;

export type RenderedControl<C extends Comp<any, any, any>> = {
  view: RenderResult;
  /** The current instance (a new one after every dispatched action). */
  comp: () => C;
  /** Every action the control dispatched, in order. */
  actions: () => CompAction[];
  /** Reduces `action` as the host's own dispatch does (inside `act`). */
  dispatch: (action: CompAction) => void;
};

type HostOptions = {
  /** Value of `EditorContext` (a fake with the reads of the control under test, or a real state). */
  editorState?: unknown;
  /** Value of `CompNameContext`. */
  compName?: string;
  exposingNodes?: Parameters<typeof evalAndReduce>[1];
  /** Wraps the whole tree (for example in a redux `Provider` and a router), outside the editor providers. */
  wrap?: (tree: ReactNode) => ReactNode;
};

/**
 * Renders `toNode(comp)` for a control built from `value`, inside an editor store, and keeps it in step with the actions the
 * control dispatches.
 */
export function renderControl<T extends ControlConstructor>(
  Control: T,
  value: unknown,
  toNode: (comp: InstanceType<T>) => ReactNode,
  options: HostOptions = {}
): RenderedControl<InstanceType<T>> {
  let current: InstanceType<T>;
  const listeners = new Set<() => void>();
  const dispatched: CompAction[] = [];
  const dispatch = (action: CompAction) => {
    dispatched.push(action);
    current = evalAndReduce(current.reduce(action) as InstanceType<T>, options.exposingNodes);
    listeners.forEach((listener) => listener());
  };
  // no `value` key at all for `undefined`: a key holding `undefined` would override the control's default value (`withDefault`)
  current = evalAndReduce(new Control(value === undefined ? { dispatch } : { value, dispatch }) as InstanceType<T>, options.exposingNodes);

  function Host() {
    const [, setVersion] = useState(0);
    useEffect(() => {
      const refresh = () => setVersion((version) => version + 1);
      listeners.add(refresh);
      return () => {
        listeners.delete(refresh);
      };
    }, []);
    return <>{toNode(current)}</>;
  }

  const tree = (
    <EditorStoreProvider store={createEditorStore()}>
      <EditorContext.Provider value={options.editorState as any}>
        <CompNameContext.Provider value={options.compName as any}>
          <Host />
        </CompNameContext.Provider>
      </EditorContext.Provider>
    </EditorStoreProvider>
  );
  const view = render(<>{options.wrap ? options.wrap(tree) : tree}</>);
  return {
    view,
    comp: () => current,
    actions: () => [...dispatched],
    dispatch: (action) =>
      act(() => {
        dispatch(action);
      }),
  };
}

const CODE_EDITOR_TIMEOUT_MS = 5000;

/**
 * The code editors (`.cm-editor`) a property view has drawn, once `count` of them exist. The editor is a lazily loaded
 * module, so it appears after the first render: this waits for the condition, not for a fixed time.
 */
export async function findCodeEditors(count: number = 1): Promise<HTMLElement[]> {
  await waitFor(() => expect(document.querySelectorAll(".cm-editor").length).toBeGreaterThanOrEqual(count), {
    timeout: CODE_EDITOR_TIMEOUT_MS,
  });
  return Array.from(document.querySelectorAll<HTMLElement>(".cm-editor"));
}

/** What a code editor holds, read from its CodeMirror state. */
export function editorText(editor: HTMLElement): string {
  return EditorView.findFromDOM(editor)!.state.doc.toString();
}

/**
 * Replaces the whole text of a code editor through CodeMirror's own dispatch, as typing does. The editor reports the
 * change to its control after its typing debounce (`codeEditor.tsx`, 500 ms), so a test then waits for the dispatched action.
 */
export function replaceEditorText(editor: HTMLElement, text: string) {
  const view = EditorView.findFromDOM(editor)!;
  act(() => {
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } });
  });
}

const DRAG_ROW_HEIGHT_PX = 32;

/**
 * jsdom lays nothing out: every rect is empty, so dnd-kit finds no row under a dragged one (the same stand-in as
 * `test/lowcoder-design/option.test.tsx`). Rows that carry a drag handle (`[role=button]` child) get stacked 32px rects in DOM
 * order; every other element keeps an empty rect. The original `getBoundingClientRect` is put back after the test. The drag
 * itself then runs through dnd-kit's keyboard sensor: focus a handle, press space, arrow down, space.
 */
export function stackDragRows() {
  restoreProperty(Element.prototype, "getBoundingClientRect", Object.getOwnPropertyDescriptor(Element.prototype, "getBoundingClientRect"));
  Object.defineProperty(Element.prototype, "getBoundingClientRect", {
    configurable: true,
    writable: true,
    value(this: Element) {
      const handle = this.querySelector(":scope > [role='button']");
      const parent = this.parentElement;
      if (handle && parent) {
        const index = Array.from(parent.children).filter((c) => c.querySelector(":scope > [role='button']")).indexOf(this);
        const top = index * DRAG_ROW_HEIGHT_PX;
        return { x: 0, y: top, top, bottom: top + DRAG_ROW_HEIGHT_PX, left: 0, right: 200, width: 200, height: DRAG_ROW_HEIGHT_PX, toJSON: () => ({}) };
      }
      return { x: 0, y: 0, top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0, toJSON: () => ({}) };
    },
  });
}
