import { act, screen, waitFor } from "@testing-library/react";
import { changeChildAction, routeByNameAction } from "lowcoder-core";
import { ModuleLayoutCompName } from "constants/compConstants";
import { RootComp } from "comps/comps/rootComp";
import { getPromiseAfterDispatch } from "util/promiseUtils";
import { registerRestorer, restoreLocalStorageItem } from "test/teardown.test.helpers";
import { EMPTY_APP_DSL, mountAppRoot } from "test/compHarness.test.helpers";
import { executeMethodAction } from "test/displayComps/displayComps.test.helpers";

jest.mock("copy-to-clipboard");
// the editor view is the whole editor workbench; the root only has to hand it the editor state and the ui comp
jest.mock("pages/editor/editorView", () => {
  const { useContext: useCtx } = jest.requireActual("react");
  const { EditorContext: Ctx } = jest.requireActual("comps/editorState");
  return {
    __esModule: true,
    default: function EditorViewStub(props: { uiComp: unknown; preloadComp: unknown }) {
      const editorState = useCtx(Ctx);
      return (
        <div
          data-testid="editor-view"
          data-root-matches={String(editorState.rootComp.children.ui === props.uiComp)}
          data-preload-matches={String(editorState.rootComp.children.preload === props.preloadComp)}
        />
      );
    },
  };
});

const APP_DSL = {
  ui: {
    items: {
      b1: { compType: "button", name: "button1", comp: { text: "Press" } },
    },
    layout: { b1: { i: "b1", x: 0, y: 0, w: 6, h: 5 } },
  },
  hooks: [],
  tempStates: [{ name: "state1", value: "" }],
  transformers: [{ name: "transformer1", script: "return 1" }],
} as any;

async function app(dsl = APP_DSL, options: { isModule?: boolean } = {}) {
  return mountAppRoot(dsl, options);
}

/** Routes an action to a comp by its name, as the editor does, and waits for the promise of the action. */
const routeTo = (mounted: Awaited<ReturnType<typeof app>>, name: string, action: any) =>
  act(() => getPromiseAfterDispatch(mounted.container.dispatch.bind(mounted.container), routeByNameAction(name, action), { autoHandleAfterReduce: true }));

describe("RootComp routing by name", () => {
  it("sends the action to a ui comp", async () => {
    const mounted = await app();
    await routeTo(mounted, "button1", changeChildAction("text", "Changed", false));
    const button = mounted.root().children.ui.getAllCompItems()["b1"].children.comp as any;
    expect(button.children.text.getView()).toBe("Changed");
  });

  it("sends the action to a temporary state", async () => {
    const mounted = await app();
    await routeTo(mounted, "state1", executeMethodAction("setValue", [42]));
    expect((mounted.root().children.tempStates as any).items()[0].children.value.getView().value).toBe(42);
  });

  it("sends the action to a transformer", async () => {
    const mounted = await app();
    await routeTo(mounted, "transformer1", changeChildAction("script", "return 7", false));
    expect((mounted.root().children.transformers as any).items()[0].children.script.toJsonValue()).toBe("return 7");
  });

  it("sends the action to a hook comp such as the local storage", async () => {
    restoreLocalStorageItem("lowcoder_app_local_storage");
    const mounted = await app();
    await routeTo(mounted, "localStorage", executeMethodAction("setItem", ["answer", 42]));
    expect(JSON.parse(localStorage.getItem("lowcoder_app_local_storage")!)).toEqual({ answer: 42 });
  });

  it("sends the action to a root child by its path, starting with a slash", async () => {
    const mounted = await app();
    await routeTo(mounted, "/settings", changeChildAction("title", "My app", false));
    expect(mounted.root().children.settings.children.title.getView()).toBe("My app");
  });

  it("ignores an action for a name nothing has, leaving the root as it was", async () => {
    const mounted = await app();
    const before = mounted.root();

    mounted.container.dispatch(routeByNameAction("nobody", changeChildAction("text", "x", false)));

    expect(mounted.root().toJsonValue()).toEqual(before.toJsonValue());
  });

  it("ignores an internal name when the app is not a module", async () => {
    const mounted = await app();
    const before = mounted.root().toJsonValue();

    mounted.container.dispatch(routeByNameAction(ModuleLayoutCompName, changeChildAction("text", "x", false)));
    mounted.container.dispatch(routeByNameAction("@other", changeChildAction("text", "x", false)));

    expect(mounted.root().toJsonValue()).toEqual(before);
  });

  it("finds the layout of a module by its internal name", async () => {
    const mounted = await app({ ui: { compType: "module", comp: {} }, hooks: [] } as any, { isModule: true });
    const layout = mounted.root().children.ui.getModuleLayoutComp()!;
    const spy = jest.spyOn(layout, "dispatch");
    registerRestorer(() => spy.mockRestore());

    mounted.container.dispatch(routeByNameAction(ModuleLayoutCompName, changeChildAction("autoScaleCompHeight", false, false)));

    expect(spy).toHaveBeenCalledTimes(1);
  });

  it("finds an input of a module by its name", async () => {
    const mounted = await app(
      { ui: { compType: "module", comp: { io: { inputs: [{ name: "moduleInput", compType: "string", comp: "" }], outputs: [] } } }, hooks: [] } as any,
      { isModule: true }
    );
    const input = mounted.root().children.ui.getModuleLayoutComp()!.getInputs()[0];
    const spy = jest.spyOn(input, "dispatch");
    registerRestorer(() => spy.mockRestore());

    mounted.container.dispatch(routeByNameAction("moduleInput", changeChildAction("name", "x", false)));

    expect(spy).toHaveBeenCalledTimes(1);
  });
});

describe("RootComp model", () => {
  it("collects the exposed names of the ui, temporary states and transformers", async () => {
    const mounted = await app();
    const names = Object.keys(mounted.root().nameAndExposingInfo());
    expect(names).toEqual(expect.arrayContaining(["button1", "state1", "transformer1"]));
  });

  it("is not a module root until it is told so", async () => {
    const mounted = await app();
    expect(mounted.root().isModuleRoot).toBe(false);
    mounted.root().setModuleRoot(true);
    expect(mounted.root().isModuleRoot).toBe(true);
  });
});

describe("RootComp preload and view", () => {
  it("has no view until it is preloaded", async () => {
    const mounted = await app();
    expect(mounted.root().getView()).toBeNull();
    expect(mounted.root().preloaded).toBe(false);
  });

  it("is preloaded after preload, with the id of the page, and preloading again keeps the same comp", async () => {
    const mounted = await app();
    const preloaded = await mounted.root().preload("page-1");
    registerPreloadCleanup(preloaded);

    expect(preloaded.preloaded).toBe(true);
    expect(preloaded.preloadId).toBe("page-1");
    expect(preloaded.getView()).not.toBeNull();
    expect(await preloaded.preload("page-2")).toBe(preloaded);
    expect(preloaded.preloadId).toBe("page-1");
  });

  it("clears what it started and rethrows when the preload fails", async () => {
    const mounted = await app();
    const failure = new Error("preload failed");
    const root = mounted.root();
    const run = jest.spyOn(root.children.preload, "run").mockRejectedValue(failure);
    const clear = jest.spyOn(root.children.preload, "clear").mockResolvedValue([] as any);
    registerRestorer(() => {
      run.mockRestore();
      clear.mockRestore();
    });

    await expect(root.preload("page-1")).rejects.toBe(failure);

    expect(clear).toHaveBeenCalledTimes(1);
    expect(root.preloaded).toBe(false);
  });

  it("renders the editor view with the editor state of the root and its ui and preload comps", async () => {
    const mounted = await app(EMPTY_APP_DSL);
    const preloaded = await mounted.root().preload("page-1");
    registerPreloadCleanup(preloaded);

    mounted.render({ views: () => <RootViewHost root={preloaded} /> });

    const view = await screen.findByTestId("editor-view");
    expect(view).toHaveAttribute("data-root-matches", "true");
    expect(view).toHaveAttribute("data-preload-matches", "true");
  });

  it("shows the editor view of a module root too", async () => {
    const mounted = await app({ ui: { compType: "module", comp: {} }, hooks: [] } as any, { isModule: true });
    const preloaded = await mounted.root().preload("page-1");
    registerPreloadCleanup(preloaded);
    preloaded.setModuleRoot(true);

    mounted.render({ views: () => <RootViewHost root={preloaded} /> });

    await waitFor(() => expect(screen.getByTestId("editor-view")).toBeInTheDocument());
  });
});

function RootViewHost({ root }: { root: RootComp }) {
  return <>{root.getView()}</>;
}

function registerPreloadCleanup(root: RootComp) {
  registerRestorer(() => {
    root.clearPreload();
  });
}
