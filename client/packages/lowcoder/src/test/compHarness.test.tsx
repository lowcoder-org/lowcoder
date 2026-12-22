import { act, fireEvent, screen } from "@testing-library/react";
import { useContext } from "react";
import { PropertySectionContext, sectionNames } from "lowcoder-design";
import { changeChildAction, customAction } from "lowcoder-core";
import { BoolControl } from "comps/controls/boolControl";
import { ProgressComp } from "comps/comps/progressComp";
import { TextComp } from "comps/comps/textComp";
import { registerComp, uiCompRegistry } from "comps/uiCompRegistry";
import { EditorContext } from "comps/editorState";
import { useEditorStore } from "comps/editorStore";
import { ROOT_VIEW_UPDATE_DEBOUNCE } from "constants/perf";
import { AppTypeEnum } from "constants/applicationConstants";
import { ExternalEditorContext } from "util/context/ExternalEditorContext";
import { getAppPermissionInfo } from "redux/selectors/applicationSelector";
import { useStore } from "react-redux";
import { useSelector } from "redux/store/store";
import { stubElementSizes } from "test/browser.test.helpers";
import {
  buildComp,
  mountAppRoot,
  mountComp,
  renderCompView,
  renderPropertyView,
  startModuleInstance,
} from "test/compHarness.test.helpers";
import { runTeardown } from "test/teardown.test.helpers";

const PROGRESS_VALUE = "60%";
const DSL_TEXT = "hello app";
const CHANGED_TEXT = "changed text";
const TEXT_COMP_NAME = "text1";
const TEXT_ITEM_ID = "t1";
const APP_DSL = {
  ui: {
    items: { [TEXT_ITEM_ID]: { compType: "text", comp: { text: DSL_TEXT }, name: TEXT_COMP_NAME } },
    layout: { [TEXT_ITEM_ID]: { i: TEXT_ITEM_ID, x: 0, y: 0, w: 6, h: 5 } },
  },
  hooks: [],
};

const MODULE_APP_ID = "module-123";
const MODULE_ITEM_ID = "m1";
const MODULE_TEXT = "module text";
const MODULE_DSL = {
  ui: {
    compType: "module",
    comp: {
      container: {
        items: { t1: { compType: "text", comp: { text: MODULE_TEXT }, name: "text1" } },
        layout: { t1: { i: "t1", x: 0, y: 0, w: 6, h: 5 } },
      },
    },
  },
  hooks: [],
};
const HOST_DSL = {
  ui: {
    items: { [MODULE_ITEM_ID]: { compType: "module", comp: { appId: MODULE_APP_ID }, name: "module1" } },
    layout: { [MODULE_ITEM_ID]: { i: MODULE_ITEM_ID, x: 0, y: 0, w: 12, h: 20 } },
  },
  hooks: [],
};
const DRAWER_DSL = {
  ...APP_DSL,
  hooks: [{ compType: "drawer", name: "drawer1", comp: { visible: "true" } }],
};

const textChild = (root: any) => root.children.ui.getAllCompItems()[TEXT_ITEM_ID].children.comp.children.text;
const progressText = () => screen.queryByText(PROGRESS_VALUE);

describe("mountComp (model only)", () => {
  it("initialises the comp and applies a dispatch from a child, recording the change", async () => {
    const mounted = await mountComp(ProgressComp, { showInfo: false });
    expect(mounted.comp().children.showInfo.getView()).toBe(false);
    mounted.comp().children.showInfo.dispatchChangeValueAction(true);
    expect(mounted.comp().children.showInfo.getView()).toBe(true);
    expect(mounted.changes()).toHaveLength(1);
  });

  it("dispatches a root-level action through its own dispatch()", async () => {
    const mounted = await mountComp(ProgressComp, { showInfo: false });
    mounted.dispatch(changeChildAction("showInfo", true, true));
    expect(mounted.comp().children.showInfo.getView()).toBe(true);
    expect(mounted.changes()).toHaveLength(1);
  });

  it.each([
    { readOnly: false, editDsl: true },
    { readOnly: true, editDsl: false },
  ])("readOnly=$readOnly: the reducer sees editDSL=$editDsl and the change is applied either way", async ({ readOnly, editDsl }) => {
    const mounted = await mountComp(ProgressComp, { showInfo: false }, { readOnly });
    mounted.comp().children.showInfo.dispatchChangeValueAction(true);
    const seen = mounted.changes().flat().map((action) => action.editDSL);
    console.log(`[compHarness] readOnly=${readOnly}: editDSL flags seen ${JSON.stringify(seen)}`);
    expect(seen).toEqual([editDsl]);
    expect(mounted.comp().children.showInfo.getView()).toBe(true);
  });

  it("holds a deferred action until flush() applies it", async () => {
    const mounted = await mountComp(ProgressComp, { showInfo: false });
    const child = mounted.comp().children.showInfo;
    child.dispatch({ ...child.changeValueAction(true), priority: "defer" });
    expect(mounted.comp().children.showInfo.getView()).toBe(false);
    mounted.flush();
    expect(mounted.comp().children.showInfo.getView()).toBe(true);
  });

  it("flush() with nothing queued changes nothing and does not throw", async () => {
    const mounted = await mountComp(ProgressComp, { showInfo: false });
    const before = mounted.comp();
    mounted.flush();
    expect(mounted.comp()).toBe(before);
    expect(mounted.changes()).toEqual([]);
  });

  it("refuses a falsy value with a clear error, because the container returns null for it", async () => {
    await expect(mountComp(BoolControl, false as any)).rejects.toThrow(/falsy value is not supported/);
  });

  it("leaves no timer of the container behind after the test (calm-down and idle callback)", async () => {
    jest.useFakeTimers();
    try {
      const mounted = await mountComp(ProgressComp, { showInfo: false });
      const child = mounted.comp().children.showInfo;
      // a deferred action leaves the idle callback of the queue pending; a reduced one starts the calm-down timer
      child.dispatch({ ...child.changeValueAction(true), priority: "defer" });
      const afterDeferred = jest.getTimerCount();
      mounted.comp().children.showInfo.dispatchChangeValueAction(false);
      const afterReduced = jest.getTimerCount();
      console.log(`[compHarness] timers while the container is live: deferred=${afterDeferred} reduced=${afterReduced}`);
      expect(afterDeferred).toBe(1);
      expect(afterReduced).toBe(2);
      runTeardown();
      expect(jest.getTimerCount()).toBe(0);
    } finally {
      jest.useRealTimers();
    }
  });
});

describe("buildComp (falsy values welcome)", () => {
  it.each([true, false])("builds a boolean control with %s and does not coerce it", (value) => {
    expect(buildComp(BoolControl, value).getView()).toBe(value);
  });
});

describe("renderCompView (through the real useCompInstance hook)", () => {
  it("renders the comp's view with the providers a view needs", async () => {
    await renderCompView(ProgressComp, { showInfo: true });
    expect(progressText()).toBeInTheDocument();
  });

  it("keeps the old view between a dispatch and the hook's debounce, then catches up (one container)", async () => {
    const rendered = await renderCompView(ProgressComp, { showInfo: false });
    expect(progressText()).not.toBeInTheDocument();
    act(() => {
      rendered.comp().children.showInfo.dispatchChangeValueAction(true);
    });
    // the view is still the old one: the hook debounces its updates by ROOT_VIEW_UPDATE_DEBOUNCE
    expect(rendered.renderedComp()).not.toBe(rendered.comp());
    expect(progressText()).not.toBeInTheDocument();
    await rendered.settle();
    console.log(`[compHarness] debounce ${ROOT_VIEW_UPDATE_DEBOUNCE} ms: rendered caught up with the model`);
    expect(rendered.renderedComp()).toBe(rendered.comp());
    expect(progressText()).toBeInTheDocument();
  });

  it("settle() rejects when the view can never catch up, instead of reporting success", async () => {
    const rendered = await renderCompView(ProgressComp, { showInfo: false });
    rendered.view.unmount();
    rendered.comp().children.showInfo.dispatchChangeValueAction(true);
    await expect(rendered.settle(100)).rejects.toThrow(/older than the model/);
  });

  it("one container: a root-level action dispatched through the returned dispatch() reaches the rendered view", async () => {
    const rendered = await renderCompView(ProgressComp, { showInfo: false });
    rendered.dispatch(changeChildAction("showInfo", true, true));
    await rendered.settle();
    expect(rendered.renderedComp()).toBe(rendered.comp());
    expect(progressText()).toBeInTheDocument();
  });

  it("settle() applies a deferred action first: it does not report success while the action still waits in the queue", async () => {
    const rendered = await renderCompView(ProgressComp, { showInfo: false });
    const child = rendered.comp().children.showInfo;
    child.dispatch({ ...child.changeValueAction(true), priority: "defer" });
    expect(progressText()).not.toBeInTheDocument();
    await rendered.settle();
    expect(progressText()).toBeInTheDocument();
  });

  it("settle() returns for a deferred action that changes nothing", async () => {
    const rendered = await renderCompView(ProgressComp, { showInfo: false });
    const child = rendered.comp().children.showInfo;
    child.dispatch({ ...child.changeValueAction(false), priority: "defer" });
    await rendered.settle();
    expect(progressText()).not.toBeInTheDocument();
  });

  describe("under fake timers", () => {
    beforeEach(() => jest.useFakeTimers());
    afterEach(() => jest.useRealTimers());

    it("settles a debounced change by advancing the fake clock itself", async () => {
      const rendered = await renderCompView(ProgressComp, { showInfo: false });
      act(() => {
        rendered.comp().children.showInfo.dispatchChangeValueAction(true);
      });
      expect(progressText()).not.toBeInTheDocument();
      await rendered.settle();
      expect(progressText()).toBeInTheDocument();
    });

    it("unmount() ends the view and the container's timers; running every timer afterwards neither throws nor logs an error", async () => {
      const errors = jest.spyOn(console, "error").mockImplementation(() => {});
      const rendered = await renderCompView(ProgressComp, { showInfo: false });
      const child = rendered.comp().children.showInfo;
      child.dispatch({ ...child.changeValueAction(true), priority: "defer" });
      rendered.unmount();
      expect(() => jest.runAllTimers()).not.toThrow();
      expect(errors).not.toHaveBeenCalled();
      errors.mockRestore();
    });
  });

  it("passes readOnly to the model: the reducer sees editDSL=false", async () => {
    const rendered = await renderCompView(ProgressComp, { showInfo: false }, { readOnly: true });
    const flags: Array<boolean | undefined> = [];
    rendered.container.addChangeListener((actions) => actions?.forEach((action) => flags.push(action.editDSL)));
    act(() => {
      rendered.comp().children.showInfo.dispatchChangeValueAction(true);
    });
    await rendered.settle();
    expect(flags).toEqual([false]);
  });
});

describe("mountAppRoot", () => {
  it("renders the ui view of the root and follows a dispatch with a new root and a new editor state", async () => {
    const app = await mountAppRoot(APP_DSL);
    function Probe() {
      const state = useContext(EditorContext);
      return <span>probe:{textChild(state.rootComp).getView().value}</span>;
    }
    app.render({ views: () => <Probe /> });
    expect(screen.getByText(`probe:${DSL_TEXT}`)).toBeInTheDocument();

    const firstState = app.editorState();
    const firstRoot = app.root();
    await act(async () => {
      textChild(app.root()).dispatchChangeValueAction(CHANGED_TEXT);
    });
    expect(app.root()).not.toBe(firstRoot);
    expect(app.editorState()).not.toBe(firstState);
    expect(app.editorState().rootComp).toBe(app.root());
    // the rendered consumer reads the editor state the helper returns, not a snapshot
    expect(screen.getByText(`probe:${CHANGED_TEXT}`)).toBeInTheDocument();
    await act(async () => {
      textChild(app.root()).dispatchChangeValueAction(`${CHANGED_TEXT} again`);
    });
    expect(app.editorState().rootComp).toBe(app.root());
    expect(screen.getByText(`probe:${CHANGED_TEXT} again`)).toBeInTheDocument();
  });

  it("renders the default views (ui and hooks) of the root once the canvas has a width", async () => {
    // jsdom measures nothing, and the grid renders no item inside a canvas of width 0
    stubElementSizes();
    const app = await mountAppRoot(APP_DSL);
    app.render();
    expect(await screen.findByText(DSL_TEXT)).toBeInTheDocument();
  });

  it("renders the hooks of the root too (a drawer hook that is open)", async () => {
    stubElementSizes();
    const app = await mountAppRoot(DRAWER_DSL);
    app.render();
    expect(await screen.findByText(DSL_TEXT)).toBeInTheDocument();
    expect(document.querySelector(".ant-drawer")).not.toBeNull();
  });

  it("calls the views callback again after a change, so a view that only reads the root stays current", async () => {
    const app = await mountAppRoot(APP_DSL);
    app.render({ views: (root) => <span>plain:{textChild(root).getView().value}</span> });
    expect(screen.getByText(`plain:${DSL_TEXT}`)).toBeInTheDocument();
    await act(async () => {
      textChild(app.root()).dispatchChangeValueAction(CHANGED_TEXT);
    });
    expect(screen.getByText(`plain:${CHANGED_TEXT}`)).toBeInTheDocument();
  });

  it("gives the views the redux singleton store of the suite", async () => {
    const app = await mountAppRoot(APP_DSL);
    let storeSeen: unknown;
    function StoreProbe() {
      storeSeen = useStore();
      const org = useSelector(getAppPermissionInfo);
      return <span>org:{String(org?.publicToAll)}</span>;
    }
    app.render({ views: () => <StoreProbe /> });
    expect(screen.getByText("org:undefined")).toBeInTheDocument();
    // the store the harness mocks in, not the production singleton
    expect(storeSeen).toBe(jest.requireMock("redux/store/store").reduxStore);
  });

  it("renders the canvas but no item while the canvas has no width (control for the test above)", async () => {
    const app = await mountAppRoot(APP_DSL);
    const view = app.render();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    expect(view.container.querySelector(".react-grid-layout")).not.toBeNull();
    expect(screen.queryByText(DSL_TEXT)).not.toBeInTheDocument();
  });

  it("applies a state change before anything is rendered (model-only use) and flush() leaves it intact", async () => {
    const app = await mountAppRoot(APP_DSL);
    textChild(app.root()).dispatchChangeValueAction(CHANGED_TEXT);
    app.flush();
    expect(textChild(app.root()).getView().value).toBe(CHANGED_TEXT);
    expect(app.editorState().rootComp).toBe(app.root());
  });

  it("selecting a comp through the editor state reaches a rendered consumer of the same store", async () => {
    const app = await mountAppRoot(APP_DSL);
    function Selection() {
      const names = useEditorStore((state) => state.selectedCompNames);
      return <span>selected:{Array.from(names).join(",") || "none"}</span>;
    }
    app.render({ views: () => <Selection /> });
    expect(screen.getByText("selected:none")).toBeInTheDocument();
    act(() => {
      app.editorState().setSelectedCompNames(new Set([TEXT_COMP_NAME]));
    });
    expect(screen.getByText(`selected:${TEXT_COMP_NAME}`)).toBeInTheDocument();
    expect(Array.from(app.editorState().selectedCompNames)).toEqual([TEXT_COMP_NAME]);
    // the editor state resolves the name to the comp of the root; a name that is not in the root resolves to nothing
    const selected = app.editorState().selectedComps();
    expect(Object.values(selected).map((comp: any) => comp.children.name.getView())).toEqual([TEXT_COMP_NAME]);
    expect(Object.keys(app.editorState().selectedComps(new Set(["nothing"])))).toEqual([]);
  });

  it("an application root writes disableCollision, a module root does not (the isModuleRoot flag reaches EditorState)", async () => {
    localStorage.removeItem("disableCollision");
    await mountAppRoot(APP_DSL, { isModule: true });
    expect(localStorage.getItem("disableCollision")).toBeNull();
    await mountAppRoot(APP_DSL);
    expect(localStorage.getItem("disableCollision")).not.toBeNull();
  });

  it("tells the views whether the root is read-only", async () => {
    function ReadOnlyProbe() {
      return <span>readOnly:{String(useContext(ExternalEditorContext).readOnly)}</span>;
    }
    const app = await mountAppRoot(APP_DSL, { readOnly: true });
    app.render({ views: () => <ReadOnlyProbe /> });
    expect(screen.getByText("readOnly:true")).toBeInTheDocument();
  });

  it("tells the views the root is editable by default", async () => {
    function ReadOnlyProbe() {
      return <span>readOnly:{String(useContext(ExternalEditorContext).readOnly)}</span>;
    }
    const app = await mountAppRoot(APP_DSL);
    app.render({ views: () => <ReadOnlyProbe /> });
    expect(screen.getByText("readOnly:false")).toBeInTheDocument();
  });

  it("is an application root or a module root, and tells the views which", async () => {
    function AppTypeProbe() {
      return <span>appType:{useContext(ExternalEditorContext).appType}</span>;
    }
    const appRoot = await mountAppRoot(APP_DSL);
    appRoot.render({ views: () => <AppTypeProbe /> });
    expect(screen.getByText(`appType:${AppTypeEnum.Application}`)).toBeInTheDocument();
    const moduleRoot = await mountAppRoot(APP_DSL, { isModule: true, applicationId: "module-app" });
    moduleRoot.render({ views: () => <AppTypeProbe /> });
    expect(screen.getByText(`appType:${AppTypeEnum.Module}`)).toBeInTheDocument();
  });

  it("hands module definitions to module instances through the reduce context, and starts one when asked", async () => {
    stubElementSizes();
    const app = await mountAppRoot(HOST_DSL, { moduleDsl: { [MODULE_APP_ID]: MODULE_DSL } });
    const instance = () => (app.root() as any).children.ui.getAllCompItems()[MODULE_ITEM_ID].children.comp;
    expect(instance().isReady).toBeFalsy();
    await startModuleInstance(instance);
    expect(instance().isReady).toBe(true);
    app.render({ views: () => <div id="instance-host">{instance().getView()}</div> });
    expect(await screen.findByText(MODULE_TEXT, {}, { timeout: 5000 })).toBeInTheDocument();
  });

  describe("what an application root writes is undone after the test", () => {
    const REGISTRY_SIZE_KEY = "registrySizeAtStart";
    const state: Record<string, number> = {};

    it("writes disableCollision and registers comps", async () => {
      state[REGISTRY_SIZE_KEY] = Object.keys(uiCompRegistry).length;
      localStorage.removeItem("disableCollision");
      await mountAppRoot(APP_DSL);
      expect(localStorage.getItem("disableCollision")).not.toBeNull();
      expect(Object.keys(uiCompRegistry).length).toBeGreaterThan(state[REGISTRY_SIZE_KEY]);
    });

    it("starts the next test without that value and with the registry as it was", () => {
      console.log(`[compHarness] disableCollision=${localStorage.getItem("disableCollision")} registry=${Object.keys(uiCompRegistry).length}`);
      expect(localStorage.getItem("disableCollision")).toBeNull();
      expect(Object.keys(uiCompRegistry).length).toBe(state[REGISTRY_SIZE_KEY]);
    });

    it("puts back a manifest the test comps overwrote, not just the entry count", async () => {
      const original = uiCompRegistry.text;
      try {
        const seeded = { ...(original ?? {}), name: "seeded-marker" } as any;
        registerComp("text", seeded);
        const seededEntry = uiCompRegistry.text;
        await mountAppRoot(APP_DSL);
        expect(uiCompRegistry.text).not.toBe(seededEntry);
        runTeardown();
        expect(uiCompRegistry.text).toBe(seededEntry);
      } finally {
        if (original) {
          uiCompRegistry.text = original;
        } else {
          delete uiCompRegistry.text;
        }
      }
    });

    it("puts back a previous disableCollision value, not just the absence", async () => {
      localStorage.setItem("disableCollision", "previous");
      await mountAppRoot(APP_DSL);
      runTeardown();
      expect(localStorage.getItem("disableCollision")).toBe("previous");
      localStorage.removeItem("disableCollision");
    });
  });
});

describe("renderPropertyView", () => {
  it.each([
    { editorModeStatus: "both" as const, interaction: true, style: true },
    { editorModeStatus: "logic" as const, interaction: true, style: false },
    { editorModeStatus: "layout" as const, interaction: false, style: true },
  ])("editor mode $editorModeStatus shows interaction=$interaction style=$style", async ({ editorModeStatus, interaction, style }) => {
    await renderPropertyView(ProgressComp, { showInfo: false }, { editorModeStatus });
    expect(screen.queryAllByText(sectionNames.interaction).length > 0).toBe(interaction);
    expect(screen.queryAllByText(sectionNames.style).length > 0).toBe(style);
  });

  it("provides the production property-section state: toggling a section is remembered by the provider", async () => {
    function SectionProbe() {
      const { toggle, state } = useContext(PropertySectionContext);
      return (
        <>
          <button onClick={() => toggle("comp1", "basic")}>toggle</button>
          <span>basic-open:{String(state.comp1?.basic !== false)}</span>
        </>
      );
    }
    const app = await mountAppRoot(APP_DSL);
    app.render({ views: () => <SectionProbe /> });
    expect(screen.getByText("basic-open:true")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "toggle" }));
    expect(screen.getByText("basic-open:false")).toBeInTheDocument();
  });

  it("follows the model: a dispatch on the mounted comp shows in the panel", async () => {
    const { mounted } = await renderPropertyView(TextComp, { text: "before-dispatch" });
    expect(screen.getByText("before-dispatch")).toBeInTheDocument();
    await act(async () => {
      mounted.comp().children.text.children.defaultValue.dispatchChangeValueAction("after-dispatch");
    });
    expect(screen.getByText("after-dispatch")).toBeInTheDocument();
    expect(screen.queryByText("before-dispatch")).not.toBeInTheDocument();
  });

  it("does not leave the persisted editor mode behind", async () => {
    localStorage.removeItem("editor_mode_status");
    await renderPropertyView(ProgressComp, { showInfo: false }, { editorModeStatus: "logic" });
    expect(localStorage.getItem("editor_mode_status")).toBe("logic");
    runTeardown();
    expect(localStorage.getItem("editor_mode_status")).toBeNull();
  });
});

// a comp that is used only so that the imports above are exercised as comps the registry knows
describe("test comps", () => {
  it("TextComp builds as a real comp", () => {
    expect(buildComp(TextComp, { text: DSL_TEXT } as any).children.text.getView().value).toBe(DSL_TEXT);
  });
});
