import "comps";
import "comps/queries/queryComp";
import React from "react";
import { act, render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { customAction } from "lowcoder-core";
import { RootComp } from "comps/comps/rootComp";
import { getCompContainer } from "comps/utils/useCompInstance";

/** Helpers of the tests about queries that wait for the modules they use. Only tests import this file. */

export const MODULE_APP_ID = "123";
export const MODULE_ITEM_ID = "2e2d4bf2";
export const HOST_APP_ID = "host";
/** The most the module of a test needs to load from its inline definition (measured: about 65 ms). */
export const MODULE_LOAD_TIMEOUT_MS = 5000;
const POLL_MS = 10;

/** A module with one input, one method that sets it, and one output that reads it. */
export const moduleDsl = {
  ui: {
    compType: "module",
    comp: {
      methods: [
        {
          name: "method1",
          action: {
            compType: "executeComp",
            comp: {
              name: "input1",
              methodName: "setValue",
              params: [{ compType: "string", comp: "hello method1", name: "value" }],
            },
          },
        },
      ],
      io: { inputs: [], outputs: [{ description: "", value: "{{input1.value}}", name: "out" }] },
      containerSize: { height: 20, width: 24 },
      container: { items: { "2010af2a": { compType: "input", comp: { value: "hello" }, name: "input1" } } },
    },
  },
  queries: [],
};

export const CALL_MODULE_SCRIPT =
  'return (async () => { try { await module1.method1(); return "called"; } catch (e) { return "ERR " + String(e); } })();';
export const READ_OUTPUT_SCRIPT = "return module1.out";
export const PLAIN_SCRIPT = "return 5";
export const READ_QUERY_SCRIPT = "return depq.data";

/** A JavaScript query that runs on page load. */
export const pageLoadQuery = (name: string, script: string) => ({
  compType: "js",
  comp: { script },
  id: `id-${name}`,
  name,
  triggerType: "automatic",
});

export const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Polls `done` until it is true or `timeoutMs` has passed; returns whether it became true. */
export async function waitUntil(done: () => boolean, timeoutMs: number): Promise<boolean> {
  const start = Date.now();
  while (!done() && Date.now() - start < timeoutMs) {
    await act(async () => {
      await sleep(POLL_MS);
    });
  }
  return done();
}

/**
 * The host app of a test: one module instance (`module1`, app id {@link MODULE_APP_ID}, the definition inline unless
 * `moduleDefinitions` says otherwise) and the given queries. `moduleEvents` are the instance's event handlers.
 */
export async function openHost(
  queries: object[],
  options: { moduleAppId?: string; moduleDefinitions?: Record<string, unknown>; moduleEvents?: object[] } = {}
) {
  const {
    moduleAppId = MODULE_APP_ID,
    moduleDefinitions = { [MODULE_APP_ID]: moduleDsl },
    moduleEvents = [],
  } = options;
  const hostDsl = {
    ui: {
      items: {
        [MODULE_ITEM_ID]: { compType: "module", comp: { appId: moduleAppId, events: moduleEvents }, name: "module1" },
      },
    },
    queries,
  };
  const container = getCompContainer({
    Comp: RootComp,
    initialValue: hostDsl as any,
    reduceContext: {
      readOnly: false,
      applicationId: HOST_APP_ID,
      moduleDSL: moduleDefinitions as any,
      parentApplicationPath: [],
    },
  });
  if (!container) {
    throw new Error("the host app has no container");
  }
  await container.init();

  const root = () => container.comp as any;
  const queryNamed = (name: string) =>
    root()
      .children.queries.getView()
      .find((query: any) => query.children.name.getView() === name);
  const moduleComp = () => root().children.ui.getAllCompItems()[MODULE_ITEM_ID].children.comp;

  /** What the module's view does when it is mounted: start loading the module. */
  const startModule = () => moduleComp().dispatch(customAction({ type: "init" }, false));
  const loadModule = async () => {
    startModule();
    const ready = await waitUntil(() => moduleComp().isReady, MODULE_LOAD_TIMEOUT_MS);
    if (!ready) {
      throw new Error("the module did not become ready");
    }
  };

  /** The state of a query as the tests print and assert it. */
  const stateOf = (name: string) => {
    const query = queryNamed(name);
    return {
      isDepReady: query.isDepReady as boolean,
      lastQueryStartTime: query.children.lastQueryStartTime.getView() as number,
      data: query.children.data.getView(),
    };
  };

  /** Mounts the views of all queries, as the app does, and mounts them again with the current queries after every change. */
  const mountQueryViews = () => {
    const ui = () => (
      <MemoryRouter>
        {root()
          .children.queries.getView()
          .map((query: any) => (
            <React.Fragment key={query.children.id.getView()}>{query.getView()}</React.Fragment>
          ))}
      </MemoryRouter>
    );
    const rendered = render(ui());
    const onChange = () => act(() => rendered.rerender(ui()));
    container.addChangeListener(onChange);
    return {
      unmount: () => {
        container.removeChangeListener(onChange);
        rendered.unmount();
      },
    };
  };

  return { container, root, queryNamed, moduleComp, startModule, loadModule, stateOf, mountQueryViews };
}
