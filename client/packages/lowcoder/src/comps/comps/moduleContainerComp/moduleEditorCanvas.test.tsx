import "comps";
import React from "react";
import { act, cleanup, render } from "@testing-library/react";
import { Provider } from "react-redux";
import { MemoryRouter } from "react-router-dom";
import { customAction } from "lowcoder-core";
import { loadComps } from "comps/index-test";
import { getCompContainer } from "comps/utils/useCompInstance";
import { RootComp } from "comps/comps/rootComp";
import { EditorContext, EditorState } from "comps/editorState";
import { createEditorStore, EditorStoreProvider } from "comps/editorStore";
import { ExternalEditorContext } from "util/context/ExternalEditorContext";
import { AppTypeEnum } from "constants/applicationConstants";
import { CanvasContainerID } from "constants/domLocators";
import { reduxStore } from "redux/store/store";

const MODULE_CANVAS_ID_PREFIX = "module-canvas-";
/** The class of the root container of every canvas (`CNRootContainer`), the element the screen info hook falls back to. */
const ROOT_CONTAINER_CLASS = "lowcoder-app-canvas";
const MODULE_APP_ID = "module-app";
const HOST_APP_ID = "host-app";
const MODULE_INSTANCE_APP_ID = "123";
/** Time for the first render and the overlays' open animation to reach the DOM. */
const RENDER_SETTLE_MS = 100;
/** Time for a module instance to load its definition and render. */
const INSTANCE_SETTLE_MS = 3000;
const INSTANCE_TEST_TIMEOUT_MS = 20000;

const OVERLAYS = [
  { name: "drawer", selector: ".ant-drawer" },
  { name: "modal", selector: ".ant-modal-root" },
] as const;

const moduleDsl = {
  ui: {
    compType: "module",
    comp: {
      container: {
        items: {
          t1: { compType: "text", comp: { text: "module text" }, name: "text1" },
        },
        layout: { t1: { i: "t1", x: 0, y: 0, w: 6, h: 5 } },
      },
    },
  },
  hooks: [
    { compType: "drawer", name: "drawer1", comp: { visible: "true" } },
    { compType: "modal", name: "modal1", comp: { visible: "true" } },
  ],
};

const hostAppDsl = {
  ui: {
    items: {
      m1: { compType: "module", comp: { appId: MODULE_INSTANCE_APP_ID }, name: "module1" },
    },
    layout: { m1: { i: "m1", x: 0, y: 0, w: 12, h: 20 } },
  },
  hooks: [],
};

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

beforeAll(async () => {
  await loadComps();
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
});

/** The ids of the canvas elements the page holds: the shared canvas id, and any id of the form `module-canvas-*`. */
function canvasIds(): string[] {
  return Array.from(document.querySelectorAll("[id]"))
    .map((element) => element.id)
    .filter((id) => id === CanvasContainerID || id.startsWith(MODULE_CANVAS_ID_PREFIX));
}

/** The parent chain of the first element matching the selector, for the log of each test. */
function parentChain(selector: string): string {
  const element = document.querySelector(selector) as HTMLElement | null;
  if (!element) return "none";
  const chain: string[] = [];
  for (let parent = element.parentElement; parent && chain.length < 4; parent = parent.parentElement) {
    chain.push(parent.tagName + (parent.id ? `#${parent.id}` : ""));
  }
  return chain.join(" < ");
}

function isInsideCanvas(selector: string): boolean {
  return !!document.querySelector(selector)?.closest(`#${CanvasContainerID}`);
}

/** Renders a module as its own editor (or read-only page) does: its `ui` view and its drawer and modal hooks. */
async function renderModuleRoot(readOnly: boolean) {
  const container = getCompContainer({
    Comp: RootComp,
    initialValue: moduleDsl as any,
    reduceContext: { readOnly, applicationId: MODULE_APP_ID, moduleDSL: {}, parentApplicationPath: [] },
  });
  if (!container) throw new Error("the module root could not be created");
  await container.init();
  const root = container.comp as any;
  const store = createEditorStore();
  const editorState = new EditorState(root, () => {}, true, store);
  const hooks = Object.values(root.children.hooks.children)
    .filter((hook: any) => OVERLAYS.some((overlay) => overlay.name === hook.children.compType.getView()))
    .map((hook: any, index) => <div key={index}>{hook.getView()}</div>);
  render(
    <MemoryRouter>
      <ExternalEditorContext.Provider value={{ readOnly, applicationId: MODULE_APP_ID, appType: AppTypeEnum.Module } as any}>
        <EditorStoreProvider store={store}>
          <EditorContext.Provider value={editorState}>
            <div id="ui-host">{root.children.ui.getView()}</div>
            <div id="hooks-host">{hooks}</div>
          </EditorContext.Provider>
        </EditorStoreProvider>
      </ExternalEditorContext.Provider>
    </MemoryRouter>
  );
  await act(async () => {
    await sleep(RENDER_SETTLE_MS);
  });
}

/** Renders a module instance (its definition holds both overlays open) as an app page shows it. */
async function renderModuleInstance(appCanvas: boolean) {
  const container = getCompContainer({
    Comp: RootComp,
    initialValue: hostAppDsl as any,
    reduceContext: {
      readOnly: false,
      applicationId: HOST_APP_ID,
      moduleDSL: { [MODULE_INSTANCE_APP_ID]: moduleDsl },
      parentApplicationPath: [],
    },
  });
  if (!container) throw new Error("the host app could not be created");
  await container.init();
  const instance = () => (container.comp as any).children.ui.getAllCompItems()["m1"].children.comp;
  instance().dispatch(customAction({ type: "init" }, false));
  await act(async () => {
    await sleep(INSTANCE_SETTLE_MS / 2);
  });
  if (appCanvas) {
    // the canvas of the app editor the instance sits in
    const canvas = document.createElement("div");
    canvas.id = CanvasContainerID;
    document.body.appendChild(canvas);
  }
  const store = createEditorStore();
  const editorState = new EditorState(container.comp as any, () => {}, false, store);
  render(
    <Provider store={reduxStore}>
      <MemoryRouter>
        <ExternalEditorContext.Provider
          value={{ readOnly: !appCanvas, applicationId: HOST_APP_ID, appType: AppTypeEnum.Application } as any}
        >
          <EditorStoreProvider store={store}>
            <EditorContext.Provider value={editorState}>
              <div id="instance-host">{instance().getView()}</div>
            </EditorContext.Provider>
          </EditorStoreProvider>
        </ExternalEditorContext.Provider>
      </MemoryRouter>
    </Provider>
  );
  await act(async () => {
    await sleep(INSTANCE_SETTLE_MS);
  });
}

describe("the editable canvas of a module", () => {
  test.each([
    { page: "module editor", readOnly: false, shared: 1, own: 0 },
    { page: "module shown read-only", readOnly: true, shared: 0, own: 0 },
  ])("$page: $shared canvas with the shared id, $own with an id of its own", async ({ page, readOnly, shared, own }) => {
    await renderModuleRoot(readOnly);
    const ids = canvasIds();
    console.log(`[moduleEditorCanvas] ${page}: canvas ids ${JSON.stringify(ids)}`);
    expect(ids.filter((id) => id === CanvasContainerID)).toHaveLength(shared);
    expect(ids.filter((id) => id.startsWith(MODULE_CANVAS_ID_PREFIX))).toHaveLength(own);
  });
});

describe("the canvas elements the screen info hook measures in the editor of a module", () => {
  test("the root container class is on the canvas in both the editor and the read-only view, and inside the shared canvas id in the editor", async () => {
    await renderModuleRoot(false);
    const sharedCanvas = document.getElementById(CanvasContainerID);
    const rootContainers = document.getElementsByClassName(ROOT_CONTAINER_CLASS);
    console.log(`[moduleEditorCanvas] editor: shared canvas ${!!sharedCanvas}, root containers ${rootContainers.length}`);
    expect(rootContainers.length).toBeGreaterThan(0);
    expect(sharedCanvas?.contains(rootContainers[0])).toBe(true);

    cleanup();
    document.body.innerHTML = "";
    await renderModuleRoot(true);
    console.log(`[moduleEditorCanvas] read-only: root containers ${document.getElementsByClassName(ROOT_CONTAINER_CLASS).length}`);
    expect(document.getElementsByClassName(ROOT_CONTAINER_CLASS).length).toBeGreaterThan(0);
  });
});

describe("an open drawer or modal in the editor of a module", () => {
  test.each(OVERLAYS)("the $name is drawn inside the canvas of the editor", async ({ name, selector }) => {
    await renderModuleRoot(false);
    console.log(`[moduleEditorCanvas] module editor ${name}: ${parentChain(selector)}`);
    expect(document.querySelector(selector)).not.toBeNull();
    expect(isInsideCanvas(selector)).toBe(true);
  });
});

describe("an open drawer or modal of a module instance", () => {
  test(
    "in an app editor they are drawn inside the canvas of that app",
    async () => {
      await renderModuleInstance(true);
      for (const { name, selector } of OVERLAYS) {
        console.log(`[moduleEditorCanvas] instance in an app editor, ${name}: ${parentChain(selector)}`);
        expect(document.querySelector(selector)).not.toBeNull();
        expect(isInsideCanvas(selector)).toBe(true);
      }
      expect(canvasIds().filter((id) => id.startsWith(MODULE_CANVAS_ID_PREFIX))).toHaveLength(0);
    },
    INSTANCE_TEST_TIMEOUT_MS
  );

  test(
    "on a read-only page they are drawn into the page",
    async () => {
      await renderModuleInstance(false);
      for (const { name, selector } of OVERLAYS) {
        console.log(`[moduleEditorCanvas] instance on a read-only page, ${name}: ${parentChain(selector)}`);
        expect(document.querySelector(selector)).not.toBeNull();
        expect(document.querySelector(selector)?.parentElement).toBe(document.body);
      }
      expect(canvasIds()).toHaveLength(0);
    },
    INSTANCE_TEST_TIMEOUT_MS
  );
});
