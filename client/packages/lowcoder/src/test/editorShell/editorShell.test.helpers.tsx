import { render } from "@testing-library/react";
import { default as App } from "antd/es/app";
import GlobalInstances from "lowcoder-design/src/components/GlobalInstances";
import { ReactNode } from "react";
import { MemoryRouter, Route } from "react-router-dom";
import { ExternalEditorContext } from "util/context/ExternalEditorContext";
import { EditorHistory } from "util/editoryHistory";
import { AppTypeEnum } from "constants/applicationConstants";
import { DefaultPanelStatus, getPanelStyle } from "util/localStorageUtil";
import { Store } from "redux";
import { registerRestorer, restoreLocalStorageItem, restoreProperty } from "test/teardown.test.helpers";
import { useEditorLayoutStore } from "pages/editor/editorLayoutStore";
import { MountedAppRoot } from "test/compHarness.test.helpers";

// Phase 13 (editor page shell) local helpers, kept out of the shared `src/test/` files (P0c §4).

export const SHELL_APP_ID = "app-shell";

/** An app page with two text components `text1` (key t1) and `text2` (key t2), side by side. */
export const TWO_TEXTS_DSL = {
  ui: {
    items: {
      t1: { compType: "text", comp: { text: "first" }, name: "text1" },
      t2: { compType: "text", comp: { text: "second" }, name: "text2" },
    },
    layout: {
      t1: { i: "t1", x: 0, y: 0, w: 6, h: 5 },
      t2: { i: "t2", x: 6, y: 0, w: 6, h: 5 },
    },
  },
  hooks: [],
};

/** The editor layout store is a module singleton persisted in localStorage: every test starts from the default layout. */
export function resetEditorLayoutStore() {
  restoreLocalStorageItem("editor_panel_status");
  restoreLocalStorageItem("editor_panel_style");
  localStorage.removeItem("editor_panel_status");
  localStorage.removeItem("editor_panel_style");
  // nothing is stored any more, so this reads the default sizes: a resize of an earlier test does not carry over
  useEditorLayoutStore.setState({
    panelStatus: { ...DefaultPanelStatus },
    prePanelStatus: { ...DefaultPanelStatus },
    panelStyle: getPanelStyle(),
  });
}

/**
 * Wraps `children` the way the editor page does for the parts that read the route and the history: a router at
 * `/<applicationId>` so `useParams` finds the id, and an `ExternalEditorContext` that carries `history`.
 */
export function WithEditorHistory(props: {
  history?: EditorHistory;
  applicationId?: string;
  readOnly?: boolean;
  children: ReactNode;
}) {
  const { history, applicationId = SHELL_APP_ID, readOnly = false, children } = props;
  return (
    <MemoryRouter initialEntries={[`/${applicationId}`]}>
      <Route path="/:applicationId">
        <ExternalEditorContext.Provider value={{ readOnly, applicationId, appType: AppTypeEnum.Application, history } as any}>
          {children}
        </ExternalEditorContext.Provider>
      </Route>
    </MemoryRouter>
  );
}

/** An undo history over the root of `app`, as `useAppHistory` builds it, with the current root as the baseline. */
export function createHistory(app: MountedAppRoot) {
  const history = new EditorHistory((comp) => app.container.setComp(comp as any));
  history.dslChanged(app.root());
  return history;
}

/** Records the current root as one undo step, like the debounced listener of `useAppHistory` does after an edit. */
export function recordHistoryStep(history: EditorHistory, app: MountedAppRoot) {
  history.dslChanged(app.root());
  history.add(app.root());
}

export const FETCH_APPLICATION_DETAIL = "FETCH_APPLICATION_DETAIL";

/**
 * Stands in for the saga that answers `fetchApplicationInfo`: every dispatched `FETCH_APPLICATION_DETAIL` is recorded and
 * answered at once with `info` (through `onSuccess`) or with `error` (through `onError`), or held until `release()` when
 * `answer.hold` is set; any other action reaches the real store. `answer` can be swapped between renders. Restored by the shared teardown.
 */
export function interceptApplicationFetch(store: Store<any>, answer: { info?: any; error?: string; hold?: boolean }) {
  const requests: any[] = [];
  const pending: any[] = [];
  const original = store.dispatch.bind(store);
  const respond = (payload: any) => {
    if (answer.error !== undefined) {
      payload.onError?.(answer.error);
    } else {
      payload.onSuccess?.(answer.info);
    }
  };
  const spy = jest.spyOn(store, "dispatch").mockImplementation(((action: any) => {
    if (action?.type !== FETCH_APPLICATION_DETAIL) {
      return original(action);
    }
    requests.push(action.payload);
    if (answer.hold) {
      pending.push(action.payload);
    } else {
      respond(action.payload);
    }
    return action;
  }) as any);
  registerRestorer(() => spy.mockRestore());
  return {
    requests,
    answer,
    /** With `hold` set, the held requests are answered now. */
    release: () => pending.splice(0).forEach(respond),
    otherActions: () => spy.mock.calls.map(([a]: any) => a).filter((a: any) => a?.type !== FETCH_APPLICATION_DETAIL),
  };
}

/**
 * Mounts what gives the app its global `message`, `modal` and `notification` APIs (`lowcoder-design`'s `GlobalInstances`
 * inside an antd `App`): code that calls `messageInstance.info(...)` or `CustomModal.confirm(...)` needs it, before that the
 * instances are undefined. What they show is real DOM.
 */
export function mountGlobalInstances() {
  return render(
    <App>
      <GlobalInstances />
    </App>
  );
}

// ---- the draggable tree boundary --------------------------------------------------------------------------------------

/**
 * A stand-in for `components/DraggableTree/DraggableTree` (a `jest.mock` factory body:
 * `jest.mock("components/DraggableTree/DraggableTree", () => require("test/editorShell/editorShell.test.helpers").draggableTreeStandIn())`).
 * The real tree decides where a dragged row lands from element rectangles (dnd-kit), and jsdom has no layout. This one keeps the
 * contract the panels depend on (`onDelete` removes the node from its parent, as the tree does): it renders every node through `renderItemContent` with the render props of
 * `DroppableMenuItem` (path, fold state by node id, `unfoldAll`, `hasChildren`), nests the children of an unfolded node, and
 * records the props it was given so a test can call the node's drop predicates and its `addItem`/`deleteItem`/`moveItem`
 * exactly as a finished drag would (`treeProps()`).
 */
export function draggableTreeStandIn() {
  const React = require("react");
  const captured: { props?: any } = {};
  function DraggableTree(props: any) {
    captured.props = props;
    const [folded, setFolded] = React.useState({} as Record<string, boolean>);
    const renderNode = (node: any, path: number[], parent: any): any => {
      const id = node.id ?? path.join("-");
      const isFolded = !!folded[id] && !props.unfoldAll;
      return React.createElement(
        "div",
        { key: path.join("-"), "data-tree-path": path.join("-") },
        props.renderItemContent({
          node,
          path,
          dragging: false,
          isOver: false,
          isOverlay: false,
          isFolded,
          hasChildren: node.items.length > 0,
          onDelete: () => parent.deleteItem(path[path.length - 1]),
          onToggleFold: () => setFolded((previous: Record<string, boolean>) => ({ ...previous, [id]: !previous[id] })),
        }),
        !isFolded && node.items.length > 0
          ? React.createElement(
              "div",
              { className: "sub-menu-list" },
              node.items.map((child: any, index: number) => renderNode(child, [...path, index], node))
            )
          : null
      );
    };
    return React.createElement(
      "div",
      { "data-testid": "draggable-tree", "data-disabled": String(!!props.disable), "data-unfold-all": String(!!props.unfoldAll) },
      props.node.items.map((node: any, index: number) => renderNode(node, [index], props.node))
    );
  }
  return { DraggableTree, treeProps: () => captured.props };
}

/**
 * jsdom's `performance` has no `clearMarks` / `clearMeasures`, which `perfClear()` (called when an editor page first
 * renders) needs. Gives it counting stand-ins for one test; the original descriptors come back at teardown.
 */
export function stubPerformanceClearing() {
  const clearMarks = jest.fn();
  const clearMeasures = jest.fn();
  for (const [key, fn] of [["clearMarks", clearMarks], ["clearMeasures", clearMeasures]] as const) {
    restoreProperty(performance, key, Object.getOwnPropertyDescriptor(performance, key));
    Object.defineProperty(performance, key, { value: fn, configurable: true, writable: true });
  }
  return { clearMarks, clearMeasures };
}

/**
 * Stands in for sagas: a dispatched action whose type has a handler is recorded and given to `handlers[type](payload)` and
 * does not reach the store; every other action reaches the real store. Restored by the shared teardown.
 */
export function interceptActions(store: Store<any>, handlers: Record<string, (payload: any) => void>) {
  const taken: any[] = [];
  const original = store.dispatch.bind(store);
  const spy = jest.spyOn(store, "dispatch").mockImplementation(((action: any) => {
    const handler = handlers[action?.type];
    if (!handler) {
      return original(action);
    }
    taken.push(action);
    handler(action.payload);
    return action;
  }) as any);
  registerRestorer(() => spy.mockRestore());
  return { taken, ofType: (type: string) => taken.filter((a) => a.type === type), passed: () => spy.mock.calls.map(([a]: any) => a).filter((a: any) => !handlers[a?.type]) };
}

/**
 * Points the address of the page at `path` for one test (code that reads `window.location` sees it). The full original
 * address and history state come back at teardown; no history entry is added.
 */
export function setLocationPath(path: string) {
  const previousUrl = window.location.href;
  const previousState = window.history.state;
  window.history.replaceState({}, "", path);
  registerRestorer(() => window.history.replaceState(previousState, "", previousUrl));
}
