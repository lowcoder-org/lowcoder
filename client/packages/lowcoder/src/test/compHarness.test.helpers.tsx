import "comps";
import { act, render, RenderResult, waitFor } from "@testing-library/react";
import { ReactElement, ReactNode, useEffect, useMemo, useState } from "react";
import { Provider } from "react-redux";
import { MemoryRouter } from "react-router-dom";
import { Store } from "redux";
import { CompAction, CompConstructor, customAction } from "lowcoder-core";
import { loadComps } from "comps/index-test";
import { uiCompRegistry } from "comps/uiCompRegistry";
import { RootComp } from "comps/comps/rootComp";
import { EditorContext, EditorState } from "comps/editorState";
import { createEditorStore, EditorStoreProvider } from "comps/editorStore";
import type { EditorStoreApi } from "comps/editorStore";
import { EditorPropertySectionProvider } from "comps/editorPropertySectionContext";
import { evalAndReduceWithExposing } from "comps/utils";
import { getCompContainer, useCompInstance } from "comps/utils/useCompInstance";
import { AppTypeEnum } from "constants/applicationConstants";
import { ExternalEditorContext } from "util/context/ExternalEditorContext";
import { JSONValue } from "util/jsonTypes";
import { cancelIdleCallback } from "util/scheduleUtils";
import type { EditorModeStatus } from "pages/common/header";
import { reduxStore } from "redux/store/store";
import { registerRestorer, restoreLocalStorageItem } from "test/teardown.test.helpers";

// Importing `RootComp` pulls in `comps/comps/preLoadComp/actions/appConfiguration.ts`, which imports the production store
// (`redux/store/store`); that module starts every real saga and registers itself in `StoreRegistry`. The hoisted mock
// below gives the whole importing suite the test store of `createSingletonStoreModule` instead: one store, no sagas, reset
// after every test by the shared teardown. A suite that needs different singleton state mocks the module itself and does
// not use this helper.
jest.mock("redux/store/store", () => require("test/pageHarness.test.helpers").createSingletonStoreModule());

// Mounting comps and app roots for tests (P0c §3, §3.3 items 1-9). Everything here is the production code path: the real
// container, the real `useCompInstance` hook, the real `RootComp` and `EditorState`. What the helper adds is the
// providers around a view, an observable "settled" condition, and undoing what it changed.
//
// Limits: a `lodash` debounce that the hook has already scheduled (`useCompInstance`, ROOT_VIEW_UPDATE_DEBOUNCE) cannot be
// cancelled from outside, and the container's calm-down timer may still be pending after `settle()`; the container's own
// timers (idle callback, calm-down) are cancelled by the shared teardown, the debounce is not. A test that renders and
// then ends has nothing visible left to update, but under fake timers it should `settle()` before it stops.

export const DEFAULT_APPLICATION_ID = "app-under-test";
/** The smallest DSL a `RootComp` accepts: an empty app page. */
export const EMPTY_APP_DSL = { ui: { items: {}, layout: {} }, hooks: [] } as unknown as JSONValue;

type ContainerOptions = {
  /** One mode for the model (`reduceContext.readOnly`, `useCompInstance.tsx:208`) and for the view (`ExternalEditorContext`). */
  readOnly?: boolean;
  applicationId?: string;
  /** Module definitions by application id, for module instances (`reduceContext.moduleDSL`). */
  moduleDsl?: Record<string, unknown>;
};

function reduceContextOf(options: ContainerOptions) {
  return {
    readOnly: options.readOnly ?? false,
    applicationId: options.applicationId ?? DEFAULT_APPLICATION_ID,
    moduleDSL: options.moduleDsl ?? {},
    parentApplicationPath: [],
  };
}

type Container = NonNullable<ReturnType<typeof getCompContainer>>;

/** Cancels the container's own scheduled work: the idle callback of a deferred queue and the calm-down timer. */
function cancelContainerTimers(container: Container) {
  cancelIdleCallback(container.clearQueueTimerHandle);
  window.clearTimeout(container.appCalmDownTimerHandle);
}

/**
 * Comps are registered in a module-global registry (`comps/uiCompRegistry.tsx`). `loadTestComps()` registers the test
 * set and puts the registry back to what it was after the test, so a second test cannot inherit the first one's entries.
 */
export function loadTestComps() {
  const before = { ...uiCompRegistry };
  registerRestoreOfRegistry(before);
  loadComps();
}

function registerRestoreOfRegistry(before: typeof uiCompRegistry) {
  registerRestorer(() => {
    Object.keys(uiCompRegistry).forEach((key) => {
      delete uiCompRegistry[key];
    });
    Object.assign(uiCompRegistry, before);
  });
}

// ---- model only -------------------------------------------------------------------------------------------------------

export type MountedComp<T extends CompConstructor> = {
  container: Container;
  /** The current comp instance (it changes with every reduction). */
  comp: () => InstanceType<T>;
  /** Dispatches on the container, as a view's event handler does. */
  dispatch: (action: CompAction) => void;
  /**
   * Reduces what the container still holds in its deferred queue and applies it, synchronously. The queue lives in a
   * closure of the container, so this is the observable way to get to a quiet model: `dispatch()` with no action clears it.
   */
  flush: () => void;
  /** The actions of each change, as the container's change listeners receive them. */
  changes: () => CompAction[][];
};

/**
 * Creates and initialises a comp container without rendering: the model-level entry (phases that only dispatch and read
 * exposing values). `initialValue` must be a non-empty JSON value: the container returns `null` for a falsy one
 * (`useCompInstance.tsx:147-149`), which this helper reports as an error; use `buildComp` for a falsy value.
 */
export async function mountComp<T extends CompConstructor>(
  Comp: T,
  initialValue: JSONValue,
  options: ContainerOptions = {}
): Promise<MountedComp<T>> {
  const container = getCompContainer({ Comp, initialValue, reduceContext: reduceContextOf(options) });
  if (!container) {
    throw new Error(
      `mountComp: the container is null for initialValue ${JSON.stringify(initialValue)} (a falsy value is not supported, see buildComp)`
    );
  }
  await container.init();
  registerRestorer(() => cancelContainerTimers(container));
  const changes: CompAction[][] = [];
  const recordChange = (actions?: CompAction[]) => {
    changes.push(actions ?? []);
  };
  container.addChangeListener(recordChange);
  registerRestorer(() => container.removeChangeListener(recordChange));
  return {
    container,
    comp: () => container.comp as InstanceType<T>,
    dispatch: (action) => container.dispatch(action),
    flush: () => container.dispatch(),
    changes: () => changes.map((group) => [...group]),
  };
}

/**
 * A comp built straight from a value, without a container, evaluated like the container does. Unlike `mountComp` it
 * accepts any value, including `false`, `0`, `""` and `null`, and does not coerce it. Dispatches go nowhere.
 */
export function buildComp<T extends CompConstructor>(Comp: T, value: JSONValue): InstanceType<T> {
  const comp = new Comp({ dispatch: () => {}, value }) as InstanceType<T>;
  return evalAndReduceWithExposing(comp) as InstanceType<T>;
}

// ---- rendered through the real hook -------------------------------------------------------------------------------

type ViewOptions = ContainerOptions & {
  appType?: AppTypeEnum;
  /** Wrap the view in a redux `Provider` with this store (see `createTestStore` in pageHarness). */
  reduxStore?: Store;
  /** An editor state and its store, for comps that read `EditorContext` (see `mountAppRoot`). */
  editor?: { state: EditorState; store: EditorStoreApi };
};

export type RenderedComp<T extends CompConstructor> = {
  view: RenderResult;
  container: Container;
  /** The model instance: always the newest. */
  comp: () => InstanceType<T>;
  /** The instance the rendered view was last built from: older than `comp()` until the hook's debounce has run. */
  renderedComp: () => InstanceType<T> | null;
  /** Dispatches a root-level action on the container, inside `act`. */
  dispatch: (action: CompAction) => void;
  /**
   * Applies what the container still holds in its deferred queue (a dispatch with no action clears it), then waits until
   * the rendered view has caught up with the model (`renderedComp() === comp()`), polling with testing-library's
   * `waitFor` (which advances fake timers too). It rejects when that does not happen within `timeoutMs`.
   */
  settle: (timeoutMs?: number) => Promise<void>;
  /** Unmounts the view and cancels the container's own timers; the hook's debounce cannot be cancelled (see the header). */
  unmount: () => void;
};

const SETTLE_TIMEOUT_MS = 2000;

/**
 * Renders `comp.getView()` through the real `useCompInstance` hook, so the hook owns the one container and its debounced
 * view updates are the production ones (a stale view between a dispatch and the debounce is real and observable through
 * `renderedComp()`). Providers: router, `ExternalEditorContext`, an editor store, optionally redux and an editor state.
 */
export async function renderCompView<T extends CompConstructor>(
  Comp: T,
  initialValue: JSONValue,
  options: ViewOptions = {}
): Promise<RenderedComp<T>> {
  let container: Container | null = null;
  let rendered: InstanceType<T> | null = null;
  const editorStore = options.editor?.store ?? createEditorStore();

  function Host() {
    const params = useMemo(() => ({ Comp, initialValue, reduceContext: reduceContextOf(options) }), []);
    const [comp, compContainer] = useCompInstance(params as any);
    container = compContainer as Container;
    rendered = comp as InstanceType<T> | null;
    return comp ? <>{(comp as any).getView()}</> : null;
  }

  const providers = (children: ReactNode) => {
    const external = (
      <ExternalEditorContext.Provider
        value={{
          readOnly: options.readOnly ?? false,
          applicationId: options.applicationId ?? DEFAULT_APPLICATION_ID,
          appType: options.appType ?? AppTypeEnum.Application,
        } as any}
      >
        <EditorStoreProvider store={editorStore}>
          {options.editor ? (
            <EditorContext.Provider value={options.editor.state}>{children}</EditorContext.Provider>
          ) : (
            children
          )}
        </EditorStoreProvider>
      </ExternalEditorContext.Provider>
    );
    const routed = <MemoryRouter>{external}</MemoryRouter>;
    return options.reduxStore ? <Provider store={options.reduxStore}>{routed}</Provider> : routed;
  };

  let view!: RenderResult;
  await act(async () => {
    view = render(providers(<Host />));
  });
  const settle = async (timeoutMs: number = SETTLE_TIMEOUT_MS) => {
    act(() => {
      (container as Container).dispatch();
    });
    await waitFor(
      () => {
        if (!container || rendered !== container.comp) {
          throw new Error("the rendered view is older than the model");
        }
      },
      { timeout: timeoutMs }
    );
  };
  await settle();
  registerRestorer(() => container && cancelContainerTimers(container));
  return {
    view,
    get container() {
      return container as Container;
    },
    comp: () => (container as Container).comp as InstanceType<T>,
    renderedComp: () => rendered,
    dispatch: (action) =>
      act(() => {
        (container as Container).dispatch(action);
      }),
    settle,
    unmount: () => {
      view.unmount();
      cancelContainerTimers(container as Container);
    },
  } as RenderedComp<T>;
}

// ---- an app root ------------------------------------------------------------------------------------------------------

type AppRootOptions = ContainerOptions & {
  /** A module root (`EditorState`'s `isModuleRoot`, `AppTypeEnum.Module`) instead of an app page. */
  isModule?: boolean;
};

export type MountedAppRoot = {
  container: Container;
  store: EditorStoreApi;
  /** The current root comp. */
  root: () => RootComp;
  /** The CURRENT editor state: an accessor, because the state is replaced when the root comp changes. */
  editorState: () => EditorState;
  dispatch: (action: CompAction) => void;
  flush: () => void;
  /**
   * Renders views of the root under the editor providers (redux with the suite's singleton store unless `reduxStore` is given,
   * router, `ExternalEditorContext`, editor store, property section provider, `EditorContext` with the current state),
   * re-rendering when the root changes. `views(root)` says
   * which views: the default is the `ui` child and every hook (`moduleEditorCanvas.test.tsx` keeps only the drawer and
   * modal hooks: pass `views` for that);
   * it is not `RootComp.getView()`, which is `null` before preload and builds its own editor state.
   */
  render: (options?: { views?: (root: RootComp) => ReactNode; reduxStore?: Store }) => RenderResult;
  /** Wraps a node, or a function that builds one on every render, in the same providers (used by `renderPropertyView`). */
  wrap: (content: ReactNode | (() => ReactNode), reduxStore?: Store) => ReactElement;
};

/**
 * A `RootComp` from a DSL with an `EditorState` that follows it. Registers the test comps first (and undoes that),
 * writes nothing permanent: `localStorage["disableCollision"]`, which an application `EditorState` writes, and
 * `editor_mode_status` are restored after the test, including their absence.
 */
export async function mountAppRoot(dsl: JSONValue, options: AppRootOptions = {}): Promise<MountedAppRoot> {
  loadTestComps();
  restoreLocalStorageItem("disableCollision");
  restoreLocalStorageItem("editor_mode_status");
  const container = getCompContainer({ Comp: RootComp, initialValue: dsl, reduceContext: reduceContextOf(options) });
  if (!container) {
    throw new Error("mountAppRoot: the root container could not be created");
  }
  await container.init();
  registerRestorer(() => cancelContainerTimers(container));
  const store = createEditorStore();
  const listeners = new Set<() => void>();
  let current: EditorState;
  const setEditorState = (change: (state: EditorState) => EditorState) => {
    current = change(current);
    listeners.forEach((listener) => listener());
  };
  current = new EditorState(container.comp as RootComp, setEditorState, options.isModule ?? false, store);
  const followRoot = () => current.setComp(() => container.comp as RootComp);
  container.addChangeListener(followRoot);
  registerRestorer(() => container.removeChangeListener(followRoot));

  const appType = options.isModule ? AppTypeEnum.Module : AppTypeEnum.Application;

  /** `content` is called on every render of the providers, so a view that reads the root sees the newest one. */
  /** Calls `content` inside the providers, so a view that reads a context sees the provider's value. */
  function ContentSlot({ content }: { content: ReactNode | (() => ReactNode) }) {
    return <>{typeof content === "function" ? content() : content}</>;
  }

  function Providers({ content, reduxStore: givenStore }: { content: ReactNode | (() => ReactNode); reduxStore?: Store }) {
    const [state, setState] = useState(current);
    useEffect(() => {
      const listener = () => setState(current);
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    }, []);
    const tree = (
      <MemoryRouter>
        <ExternalEditorContext.Provider
          value={{
            readOnly: options.readOnly ?? false,
            applicationId: options.applicationId ?? DEFAULT_APPLICATION_ID,
            appType,
          } as any}
        >
          <EditorStoreProvider store={store}>
            <EditorPropertySectionProvider editorState={state}>
              <EditorContext.Provider value={state}>
                <ContentSlot content={content} />
              </EditorContext.Provider>
            </EditorPropertySectionProvider>
          </EditorStoreProvider>
        </ExternalEditorContext.Provider>
      </MemoryRouter>
    );
    // views of the real comps read the redux state (for example `useCurrentUser`), so a store is always provided: the
    // singleton of the mock above unless the caller gives another
    return <Provider store={givenStore ?? reduxStore}>{tree}</Provider>;
  }

  const rootNow = () => container.comp as RootComp;
  const defaultViews = (root: RootComp) => (
    <>
      <div id="ui-host">{root.children.ui.getView()}</div>
      <div id="hooks-host">
        {Object.values(root.children.hooks.children).map((hook: any, index) => (
          <div key={index}>{hook.getView()}</div>
        ))}
      </div>
    </>
  );

  return {
    container,
    store,
    root: rootNow,
    editorState: () => current,
    dispatch: (action) =>
      act(() => {
        container.dispatch(action);
      }),
    flush: () => container.dispatch(),
    render: (renderOptions = {}) =>
      render(
        <Providers
          reduxStore={renderOptions.reduxStore}
          content={() => (renderOptions.views ?? defaultViews)(rootNow())}
        />
      ),
    wrap: (content, reduxStore) => <Providers reduxStore={reduxStore} content={content} />,
  };
}

/**
 * Starts a module instance as its view does when it mounts (an `init` action) and waits until it is ready, which is when
 * its definition has been loaded from `moduleDsl`. Rejects after `timeoutMs`; without the definition in `moduleDsl` the
 * instance falls back to fetching it through `ApplicationApi.getApplicationDetail`, so stub that or expect the timeout.
 */
export async function startModuleInstance(getInstance: () => any, timeoutMs: number = MODULE_READY_TIMEOUT_MS) {
  getInstance().dispatch(customAction({ type: "init" }, false));
  await waitFor(
    () => {
      if (!getInstance().isReady) {
        throw new Error("the module instance is not ready");
      }
    },
    { timeout: timeoutMs }
  );
}

const MODULE_READY_TIMEOUT_MS = 5000;

// ---- a property panel -------------------------------------------------------------------------------------------------

/**
 * Renders `comp.getPropertyView()` of a comp built from `initialValue`, inside the providers of a real editor: one editor
 * store feeds both the panel (`useEditorStore`, which throws without a provider) and the `EditorState`, the production
 * property-section provider is in place, and the editor mode is `editorModeStatus` (written to localStorage by the
 * store, and restored after the test). The comp is not part of the root, so selecting it by name finds nothing.
 */
export async function renderPropertyView<T extends CompConstructor>(
  Comp: T,
  initialValue: JSONValue,
  options: ContainerOptions & { editorModeStatus?: EditorModeStatus } = {}
) {
  const app = await mountAppRoot(EMPTY_APP_DSL, options);
  app.store.getState().setEditorModeStatus(options.editorModeStatus ?? "both");
  const mounted = await mountComp(Comp, initialValue, options);
  // the panel follows the model: an edit made in it, or a dispatch from the test, shows in the next render
  function PropertyPanel() {
    const [, setVersion] = useState(0);
    useEffect(() => {
      const refresh = () => setVersion((version) => version + 1);
      mounted.container.addChangeListener(refresh);
      return () => mounted.container.removeChangeListener(refresh);
    }, []);
    return <>{(mounted.comp() as any).getPropertyView()}</>;
  }
  const view = render(app.wrap(() => <PropertyPanel />));
  return { app, mounted, view };
}
