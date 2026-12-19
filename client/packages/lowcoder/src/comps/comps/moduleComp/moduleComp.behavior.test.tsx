import { mountAppRoot, startModuleInstance } from "test/compHarness.test.helpers";
import { act, render, screen, waitFor } from "@testing-library/react";
import { customAction, executeQueryAction, routeByNameAction, triggerModuleEventAction } from "lowcoder-core";
import ApplicationApi from "api/applicationApi";
import { failure, stubApi, axiosError } from "test/httpBoundary.test.helpers";
import { reduceInContext } from "comps/utils/reduceContext";
import { stubElementSizes } from "test/browser.test.helpers";
import { mountGlobalInstances } from "test/modulesNav/modulesNav.test.helpers";
import { moduleLoadedEvent } from "comps/comps/moduleComp/moduleComp";
import { trans } from "i18n";

const MODULE_ID = "module-app";
const HOST_ID = "host-app";
const ITEM_KEY = "m1";

const moduleDefinition = (layoutExtra: object = {}) => ({
  ui: {
    compType: "module",
    comp: {
      methods: [{ name: "reset", action: { compType: "executeComp", comp: { name: "box", methodName: "setValue", params: [{ compType: "string", comp: "cleared", name: "value" }] } } }],
      events: { list: [{ name: "done", description: "when finished" }] },
      io: {
        inputs: [
          { name: "amount", description: "how much", type: "number" },
          { name: "title", description: "", type: "string", defaultValue: { compType: "string", comp: "untitled" } },
        ],
        outputs: [{ name: "shown", description: "what is shown", value: "{{box.value}}" }],
      },
      container: {
        items: { b1: { compType: "input", comp: { value: "hi" }, name: "box" } },
        layout: { b1: { i: "b1", x: 0, y: 0, w: 6, h: 5 } },
      },
      ...layoutExtra,
    },
  },
  hooks: [],
});

const hostDsl = (moduleComp: object = {}) => ({
  ui: { items: { [ITEM_KEY]: { compType: "module", comp: { appId: MODULE_ID, ...moduleComp }, name: "module1" } } },
  hooks: [],
});

async function openHost(moduleComp: object = {}, definition: object = moduleDefinition()) {
  const app = await mountAppRoot(hostDsl(moduleComp) as any, { applicationId: HOST_ID, moduleDsl: { [MODULE_ID]: definition } });
  const instance = () => app.root().children.ui.getAllCompItems()[ITEM_KEY].children.comp as any;
  return { app, instance, load: () => startModuleInstance(instance) };
}

describe("a module instance before its definition has loaded", () => {
  it("has no module layout, no outputs, no methods and only the built-in event", async () => {
    const { instance } = await openHost();

    const comp = instance();
    expect(comp.isModuleLayoutComp()).toBe(false);
    expect(comp.autoScaleCompHeight()).toBe(false);
    expect(comp.autoHeight()).toBe(false);
    expect(comp.getOutputDesc()).toEqual({});
    expect(comp.getOutputNodes()).toEqual({});
    expect(comp.getModuleMethodConfigInfo()).toEqual([]);
    expect(comp.getEventItems()).toEqual([moduleLoadedEvent]);
    expect(comp.nodeWithoutCache()).toBeUndefined();
  });

  it("is loading while it has an app that has not loaded, and not when it has no app", async () => {
    const { instance } = await openHost();
    const noApp = await mountAppRoot(hostDsl({ appId: "" }) as any, { applicationId: HOST_ID });

    expect(instance().isLoadingModule()).toBe(true);
    expect((noApp.root().children.ui.getAllCompItems()[ITEM_KEY].children.comp as any).isLoadingModule()).toBe(false);
  });

  it("ignores module actions, because it has no module", async () => {
    const { instance } = await openHost();
    const comp = instance();

    expect(comp.reduceModuleAction(executeQueryAction({}))).toBe(comp);
    expect(comp.reduceModuleAction(routeByNameAction("module1", triggerModuleEventAction("done")))).toBe(comp);
  });

  it("keeps the same instance when its dispatch function is changed", async () => {
    const { instance } = await openHost();
    const comp = instance();

    const changed = comp.changeDispatch(() => {});

    expect(changed).toBe(comp);
    expect(changed.moduleRootComp).toBeNull();
  });

  it("saves the inputs and the events it was given, which it cannot build yet", async () => {
    const saved = { inputs: { amount: "{{40 + 2}}" }, events: [{ name: "done", handler: { compType: "message", comp: { text: "ok" } } }] };
    const { instance } = await openHost(saved);

    const json = instance().toJsonValue();

    expect(json.inputs).toEqual(saved.inputs);
    expect(json.events).toEqual(saved.events);
  });
});

describe("a module instance after its definition has loaded", () => {
  it("is a module layout with its own inputs, outputs, events and methods", async () => {
    const { instance, load } = await openHost();
    await load();

    const comp = instance();
    expect(comp.isReady).toBe(true);
    expect(comp.isModuleLayoutComp()).toBe(true);
    expect(comp.isLoadingModule()).toBe(false);
    expect(comp.getOutputDesc()).toEqual({ shown: "what is shown" });
    expect(Object.keys(comp.getOutputNodes())).toEqual(["shown"]);
    expect(comp.getEventItems()).toEqual([{ label: "done", value: "done", description: "when finished" }, moduleLoadedEvent]);
    expect(comp.getModuleMethodConfigInfo().map((info: any) => info.method.name)).toEqual(["reset"]);
  });

  it("builds the node of its module, with the outputs among the values", async () => {
    const { instance, load } = await openHost();
    await load();

    expect(instance().nodeWithoutCache()).toBeDefined();
    expect(instance().exposingValues.shown).toBe("hi");
  });

  it("runs a method of its module by name", async () => {
    const { instance, load } = await openHost();
    await load();

    const [info] = instance().getModuleMethodConfigInfo();
    await info.execute(instance(), []);

    await waitFor(() => expect(instance().exposingValues.shown).toBe("cleared"));
  });

  it("does nothing when a method is run on an instance that has no module", async () => {
    const { instance, load } = await openHost();
    await load();
    const [info] = instance().getModuleMethodConfigInfo();
    const { instance: fresh } = await openHost();

    expect(info.execute(fresh(), [])).toBeUndefined();
  });

  it("saves the inputs of its module, and no longer the saved ones that the module has no input for", async () => {
    const { instance, load } = await openHost({ inputs: { amount: "{{40 + 2}}", removedInput: "{{1}}" } });
    expect(instance().toJsonValue().inputs).toEqual({ amount: "{{40 + 2}}", removedInput: "{{1}}" });
    await load();

    const json = instance().toJsonValue();

    expect(json.inputs).toEqual({ amount: "{{40 + 2}}" });
  });

  it("scales the height of its components itself, and leaves the height setting aside, when the module says so", async () => {
    const scaled = await openHost({}, moduleDefinition({ autoScaleCompHeight: true }));
    await scaled.load();
    const plain = await openHost();
    await plain.load();

    expect(scaled.instance().autoScaleCompHeight()).toBe(true);
    expect(scaled.instance().autoHeight()).toBe(false);
    expect(plain.instance().autoScaleCompHeight()).toBe(false);
    expect(plain.instance().autoHeight()).toBe(true);
  });

  it("gives its module the module's own reduce context: the loaded app, read-only, and the path of the apps above", async () => {
    const { instance, load } = await openHost();
    await load();

    const context = reduceInContext({ applicationId: HOST_ID, parentApplicationPath: ["root-app"] }, () => instance().moduleReduceContext());

    expect(context.applicationId).toBe(MODULE_ID);
    expect(context.readOnly).toBe(true);
    expect(context.parentApplicationPath).toEqual(["root-app", HOST_ID]);
  });

  it("answers a module event that the module triggers by running the event handlers of the instance", async () => {
    mountGlobalInstances();
    const { instance, load } = await openHost({
      events: [{ name: "done", handler: { compType: "message", comp: { text: "finished" } } }],
    });
    await load();

    const comp = instance();
    const same = comp.reduceModuleAction(routeByNameAction("module1", triggerModuleEventAction("done")));

    expect(same).toBe(comp);
    expect(await screen.findByText("finished")).toBeInTheDocument();
  });
});

/** A module whose input `dependent` takes its default from the input `driver`, and an output that shows `dependent`. */
const DRIVEN_VALUE = "driven";
const dependentDefaultDefinition = () =>
  moduleDefinition({
    methods: [
      { name: "drive", action: { compType: "executeComp", comp: { name: "driver", methodName: "setValue", params: [{ compType: "string", comp: DRIVEN_VALUE, name: "value" }] } } },
    ],
    io: { inputs: [], outputs: [{ name: "shown", description: "", value: "{{dependent.value}}" }] },
    container: {
      items: {
        d1: { compType: "input", comp: { value: "" }, name: "driver" },
        d2: { compType: "input", comp: { defaultValue: "{{driver.value}}" }, name: "dependent" },
      },
      layout: { d1: { i: "d1", x: 0, y: 0, w: 6, h: 5 }, d2: { i: "d2", x: 0, y: 5, w: 6, h: 5 } },
    },
  });

describe("a module whose input takes its default from another input", () => {
  it("shows the replaced value through the outputs the host stores, not the value from before the default changed", async () => {
    const { instance, load } = await openHost({}, dependentDefaultDefinition());
    await load();
    expect(instance().exposingValues.shown).toBe("");

    const drive = instance().getModuleMethodConfigInfo().find((info: any) => info.method.name === "drive");
    await drive.execute(instance(), []);

    // `dependent` replaced its value in the reduce that applied the evaluation of the module: the host must evaluate again
    await waitFor(() => expect(instance().exposingValues.shown).toBe(DRIVEN_VALUE));
    const inner = Object.values(instance().moduleRootComp.children.ui.getAllCompItems()).find(
      (item: any) => item.children.name.getView() === "dependent"
    ) as any;
    expect(inner.children.comp.children.value.getView().value).toBe(DRIVEN_VALUE);
    expect(inner.children.comp.exposingValues.value).toBe(DRIVEN_VALUE);
  });
});

describe("a module instance property view", () => {
  beforeEach(() => {
    mountGlobalInstances();
  });

  async function renderPanel(moduleComp: object = {}, definition: object = moduleDefinition()) {
    const opened = await openHost(moduleComp, definition);
    await opened.load();
    render(opened.app.wrap(() => <>{opened.instance().getPropertyView()}</>));
    return opened;
  }

  it("lists the inputs of the module, the events it can trigger and the layout options", async () => {
    await renderPanel();

    expect(screen.getByText("amount")).toBeInTheDocument();
    expect(screen.getByText("title")).toBeInTheDocument();
    expect(screen.getByText(trans("prop.height"))).toBeInTheDocument();
    expect(screen.getByText(trans("prop.scrollbar"))).toBeInTheDocument();
    expect(screen.queryByText("Load module in DOM when hidden")).toBeNull();
  });

  it("leaves the height and the scrollbar options out when the module scales its components itself", async () => {
    await renderPanel({}, moduleDefinition({ autoScaleCompHeight: true }));

    expect(screen.queryByText(trans("prop.height"))).toBeNull();
    expect(screen.queryByText(trans("prop.scrollbar"))).toBeNull();
  });

  it("offers to keep the module in the page while the instance is hidden, only when it is hidden", async () => {
    await renderPanel({ hidden: "true" });

    expect(screen.getByText("Load module in DOM when hidden")).toBeInTheDocument();
  });

});

describe("a module instance that reports an error", () => {
  let instance: () => any;
  beforeEach(async () => {
    mountGlobalInstances();
    ({ instance } = await openHost());
    instance().children.error.dispatchChangeValueAction("it failed");
  });

  it("holds the error in its error child", () => {
    expect(instance().children.error.getView()).toBe("it failed");
  });

  // COV-DEF-305: the property view tests an instance field that nothing sets, not the error child (plans/coverage-defects.md)
  it.failing("COV-DEF-305 shows no property view", () => {
    expect(instance().getPropertyView()).toBeNull();
  });
});

describe("a module instance view", () => {
  beforeEach(() => {
    stubElementSizes();
  });

  async function renderView(moduleComp: object = {}) {
    const opened = await openHost(moduleComp);
    render(opened.app.wrap(() => <>{opened.instance().getView()}</>));
    return opened;
  }

  it("shows the components of the module once it has loaded", async () => {
    await renderView();

    expect(await screen.findByDisplayValue("hi")).toBeInTheDocument();
  });

  it("shows an empty placeholder, not the module loading spinner, when the instance has no app", async () => {
    const opened = await openHost({ appId: "" });
    const { container } = render(opened.app.wrap(() => <>{opened.instance().getView()}</>));

    expect(screen.queryByDisplayValue("hi")).toBeNull();
    expect(container.querySelector(".ant-spin")).toBeNull();
    expect(container.querySelector(".ant-spin-container > div")).toBeEmptyDOMElement();
  });

  it("shows the module loading spinner while an instance with an app has not loaded yet", async () => {
    const opened = await openHost({});
    expect(opened.instance().isReady).toBe(false);

    const { container } = render(opened.app.wrap(() => <>{opened.instance().getView()}</>));

    expect(container.querySelector(".ant-spin")).toBeInTheDocument();
    expect(screen.queryByDisplayValue("hi")).toBeNull();
  });

  it("shows the error of the module instead of the module", async () => {
    const opened = await openHost({});
    opened.instance().children.error.dispatchChangeValueAction("it failed");
    render(opened.app.wrap(() => <>{opened.instance().getView()}</>));

    expect(screen.getByText("it failed")).toBeInTheDocument();
    expect(screen.queryByDisplayValue("hi")).toBeNull();
  });

  it("does not put a hidden module in the page when it is told not to", async () => {
    const opened = await openHost({ hidden: "true", loadModuleInDomWhenHide: false });
    const { container } = render(opened.app.wrap(() => <>{opened.instance().getView()}</>));

    expect(container.querySelector(".module-wrapper")).toBeNull();
    expect(screen.queryByDisplayValue("hi")).toBeNull();
  });

  it("keeps the module of a hidden instance in the page when it is told to load it", async () => {
    const opened = await renderView({ hidden: "true", loadModuleInDomWhenHide: true });

    const box = await screen.findByDisplayValue("hi", {}, { timeout: 5000 });
    expect(box.closest(".module-wrapper")).not.toBeNull();
    // the instance is hidden, and its module is in the page all the same
    expect(opened.instance().children.hidden.getView()).toBe(true);
  });

  it("starts loading when the app of the instance changes", async () => {
    // the definition of the new app is not known to the host: it is fetched
    stubApi({ get: { [ApplicationApi.getAppPublishInfoURL("other-app")]: { data: { applicationDSL: moduleDefinition(), moduleDSL: {} } } } });
    const opened = await renderView();
    await screen.findByDisplayValue("hi");
    expect(opened.instance().loadedAppId).toBe(MODULE_ID);

    act(() => {
      opened.instance().children.appId.dispatchChangeValueAction("other-app");
    });

    await waitFor(() => expect(opened.instance().loadedAppId).toBe("other-app"));
  });
});

describe("a module instance that fetches its definition", () => {
  const url = ApplicationApi.getAppPublishInfoURL(MODULE_ID);
  async function openUnknown() {
    const app = await mountAppRoot(hostDsl() as any, { applicationId: HOST_ID });
    const instance = () => app.root().children.ui.getAllCompItems()[ITEM_KEY].children.comp as any;
    return {
      app,
      instance,
      load: () => startModuleInstance(instance),
      // what the module's view does when it mounts; for definitions that are not expected to become ready
      start: () => instance().dispatch(customAction({ type: "init" }, false)),
    };
  }

  it("loads the definition the server returns", async () => {
    const api = stubApi({ get: { [url]: { data: { applicationDSL: moduleDefinition(), moduleDSL: {} } } } });
    const { instance, load } = await openUnknown();

    await load();

    expect(api.callsTo("get", url)).toHaveLength(1);
    expect(instance().isReady).toBe(true);
    expect(instance().children.error.getView()).toBe("");
  });

  it("reports a circular reference when the modules it needs include the app it sits in", async () => {
    stubApi({ get: { [url]: { data: { applicationDSL: moduleDefinition(), moduleDSL: { [HOST_ID]: moduleDefinition() } } } } });
    const { instance, start } = await openUnknown();

    start();

    await waitFor(() => expect(instance().children.error.getView()).toBe(trans("module.circularReference")));
    expect(instance().isReady).toBe(false);
  });

  it("reports the message of the server when it refuses", async () => {
    stubApi({ get: { [url]: failure(axiosError(500, { success: false, message: "no access", code: 500 }, url)) } });
    const { instance, start } = await openUnknown();

    start();

    await waitFor(() => expect(instance().children.error.getView()).toBe("no access"));
  });

  it("fetches once when it is started again before the first answer has come", async () => {
    const api = stubApi({ get: { [url]: { data: { applicationDSL: moduleDefinition(), moduleDSL: {} } } } });
    const { instance, start, load } = await openUnknown();

    start();
    start();
    await load();

    expect(api.callsTo("get", url)).toHaveLength(1);
    expect(instance().isReady).toBe(true);
  });

  it("does not fetch again for an app it has already loaded", async () => {
    const api = stubApi({ get: { [url]: { data: { applicationDSL: moduleDefinition(), moduleDSL: {} } } } });
    const { instance, load } = await openUnknown();
    await load();

    instance().dispatch(customAction({ type: "init" }, false));

    expect(api.callsTo("get", url)).toHaveLength(1);
  });
});
