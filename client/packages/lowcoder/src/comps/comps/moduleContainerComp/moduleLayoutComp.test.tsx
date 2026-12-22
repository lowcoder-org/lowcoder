import { registerRestorer } from "test/teardown.test.helpers";
import { stubElementSizes } from "test/browser.test.helpers";
import { loadTestComps, mountAppRoot, mountComp } from "test/compHarness.test.helpers";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { CompActionTypes, triggerModuleEventAction } from "lowcoder-core";
import { ModuleLayoutComp } from "comps/comps/moduleContainerComp/moduleLayoutComp";
import { setupUser } from "test/user.test.helpers";
import { mountGlobalInstances, renderEditorPanel } from "test/modulesNav/modulesNav.test.helpers";
import { trans } from "i18n";

const POINT_ICON = "icon-three-point.svg";
const PROPERTY_VIEW_TIMEOUT_MS = 20000;

const DSL = {
  io: {
    inputs: [
      { name: "inStr", description: "a string", type: "string", defaultValue: { compType: "string", comp: "d" }, test: { compType: "string", comp: "t" } },
      { name: "inQ", description: "", type: "query" },
    ],
    outputs: [{ name: "out1", description: "first", value: "{{inStr.value}}" }],
  },
  methods: [
    {
      name: "method1",
      params: [{ name: "p1", type: "string", description: "", defaultValue: { compType: "string", comp: "pd" }, test: { compType: "string", comp: "pt" } }],
      action: { compType: "executeComp", comp: { name: "input1", methodName: "setValue", params: [{ compType: "string", comp: "{{p1}}", name: "value" }] } },
    },
  ],
  events: { list: [{ name: "ev1", description: "d" }], enableEventTestMessage: true },
  container: { items: { "2010af2a": { compType: "input", comp: { value: "hello" }, name: "input1" } } },
};

const panel = (comp: InstanceType<typeof ModuleLayoutComp>) => (
  <>
    {comp.getConfigView()}
    {comp.getPropertyView()}
  </>
);
/** The list (header, rows, add button) whose title is `title`. */
const listOf = (title: string) => screen.getAllByText(title).map((el) => el.closest(".list-header")?.parentElement).find(Boolean) as HTMLElement;
const rowOf = (list: HTMLElement, name: string) => within(list).getByText(name).closest(".item-content")!.parentElement as HTMLElement;
const EVENT_MESSAGE = (name: string) => trans("module.eventTriggered", { name });

// the module's container holds a component: the comps it names must be registered
beforeEach(() => {
  loadTestComps();
});

describe("ModuleLayoutComp model", () => {
  it("reads its events, inputs and outputs from the definition", async () => {
    const { comp } = await mountComp(ModuleLayoutComp, DSL as any);

    expect(comp().getEvents().map((event) => event.children.name.getView())).toEqual(["ev1"]);
    expect(comp().getInputs().map((input) => input.children.name.getView())).toEqual(["inStr", "inQ"]);
    expect(comp().getOutputs().map((output) => output.children.name.getView())).toEqual(["out1"]);
  });

  it("lists its components, its inputs and its events as names that code can use", async () => {
    const { comp } = await mountComp(ModuleLayoutComp, DSL as any);

    expect(Object.keys(comp().nameAndExposingInfo()).sort()).toEqual(["ev1", "inQ", "inStr", "input1"]);
  });

  it("finds the component of its container and the tree of components", async () => {
    const { comp } = await mountComp(ModuleLayoutComp, DSL as any);

    expect(Object.values(comp().getAllCompItems()).map((item) => item.children.name.getView())).toEqual(["input1"]);
    expect(comp().getCompTree()).toBeDefined();
    expect(comp().realSimpleContainer()).toBeDefined();
    expect(comp().findContainer("no-such-key")).toBeUndefined();
    expect(Object.keys(comp().children.io.getView())).toEqual(["inputs", "outputs"]);
    expect(comp().getPositionParams()).toBeDefined();
  });

  it("builds a paste value for the components of its container with fresh names", async () => {
    const { comp } = await mountComp(ModuleLayoutComp, DSL as any);

    const pasted = comp().getPasteValue({ genItemName: (type: string) => `${type}-copy` } as any);

    expect(JSON.stringify(pasted)).toContain("input-copy");
  });

  it("answers a trigger-event action with the event test message, once, and keeps the same comp", async () => {
    mountGlobalInstances();
    const { comp, dispatch } = await mountComp(ModuleLayoutComp, DSL as any);
    const before = comp();

    dispatch(triggerModuleEventAction("ev1") as any);

    expect(comp()).toBe(before);
    expect(await screen.findAllByText(EVENT_MESSAGE("ev1"))).toHaveLength(1);
  });

  it("does not show the event test message when it is switched off", async () => {
    mountGlobalInstances();
    const { comp } = await mountComp(ModuleLayoutComp, { ...DSL, events: { ...DSL.events, enableEventTestMessage: false } } as any);

    comp().triggerEvent("ev1");

    await act(async () => {
      await Promise.resolve();
    });
    expect(screen.queryByText(EVENT_MESSAGE("ev1"))).toBeNull();
  });

  it("applies any other action as the comp it is built from does", async () => {
    const { comp } = await mountComp(ModuleLayoutComp, DSL as any);

    comp().children.autoScaleCompHeight.dispatchChangeValueAction(true);

    expect(comp().children.autoScaleCompHeight.getView()).toBe(true);
    expect(CompActionTypes.TRIGGER_MODULE_EVENT).toBeDefined();
  });
});

describe("ModuleLayoutComp view handlers", () => {
  it("stores the size the container was resized to", async () => {
    const { comp } = await mountComp(ModuleLayoutComp, DSL as any);
    const view = comp().getView() as any;

    act(() => view.props.onLayoutChange({ moduleContainer: { h: 31, w: 17 } }));

    expect(comp().children.containerSize.getView()).toEqual({ height: 31, width: 17 });
  });

  it("stores the row count the container reports", async () => {
    const { comp } = await mountComp(ModuleLayoutComp, DSL as any);
    const view = comp().getView() as any;

    act(() => view.props.containerView.props.onRowCountChange(9));

    expect(comp().children.containerRowCount.getView()).toBe(9);
  });

  it("stores the position parameters after the current tick", async () => {
    const { comp } = await mountComp(ModuleLayoutComp, DSL as any);
    const view = comp().getView() as any;
    // fake timers only after the container is initialised: it waits on real timers while it starts
    jest.useFakeTimers();
    registerRestorer(() => jest.useRealTimers());
    const params = { ...(comp().getPositionParams() as object), rowHeight: 123 };

    view.props.onPositionParamsChange(params);
    expect((comp().getPositionParams() as any).rowHeight).not.toBe(123);
    act(() => {
      jest.runOnlyPendingTimers();
    });

    expect((comp().getPositionParams() as any).rowHeight).toBe(123);
  });

  it("passes the locked state and the row count of the container on to the container view", async () => {
    const { comp } = await mountComp(ModuleLayoutComp, { ...DSL, autoScaleCompHeight: true, containerRowCount: 12 } as any);

    const containerView = (comp().getView() as any).props.containerView;

    expect(containerView.props.isRowCountLocked).toBe(true);
    expect(containerView.props.rowCount).toBe(12);
  });
});

describe("ModuleLayoutComp config view", () => {
  it("lists the inputs with their type, the outputs with their value, the methods with their action and the events", async () => {
    await renderEditorPanel(ModuleLayoutComp, DSL as any, panel);

    expect(within(listOf(trans("module.input"))).getByText("inStr")).toBeInTheDocument();
    expect(within(rowOf(listOf(trans("module.input")), "inStr")).getByText(trans("module.string"))).toBeInTheDocument();
    expect(within(rowOf(listOf(trans("module.input")), "inQ")).getByText(trans("module.query").split(" ")[0])).toBeInTheDocument();
    expect(within(rowOf(listOf(trans("module.output")), "out1")).getByText("{{inStr.value}}")).toBeInTheDocument();
    expect(within(rowOf(listOf(trans("module.method")), "method1")).getByText("input1.setValue()")).toBeInTheDocument();
    expect(within(listOf(trans("module.event"))).getByText("ev1")).toBeInTheDocument();
  }, PROPERTY_VIEW_TIMEOUT_MS);

  it("shows the empty text of a list without entries", async () => {
    await renderEditorPanel(ModuleLayoutComp, { container: { items: {} } } as any, panel);

    [trans("module.emptyInput"), trans("module.emptyOutput"), trans("module.emptyMethod"), trans("module.emptyEvent")].forEach((text) =>
      expect(screen.getByText(text)).toBeInTheDocument()
    );
    expect(screen.getByText(trans("module.emptyTestInput"))).toBeInTheDocument();
    expect(screen.getByText(trans("module.emptyTestMethod"))).toBeInTheDocument();
    expect(screen.getByText(trans("module.emptyEventTest"))).toBeInTheDocument();
  }, PROPERTY_VIEW_TIMEOUT_MS);

  it("adds an input with a generated name and the default type, and opens its editor", async () => {
    const user = setupUser();
    const { mounted } = await renderEditorPanel(ModuleLayoutComp, DSL as any, panel);

    await user.click(within(listOf(trans("module.input"))).getByText(trans("addItem")));

    const inputs = mounted.comp().getInputs();
    expect(inputs.map((input) => input.children.name.getView())).toEqual(["inStr", "inQ", "moduleInput1"]);
    expect(inputs[2].children.type.getView()).toBe("data");
    expect(await screen.findByText(trans("edit"))).toBeInTheDocument();
  }, PROPERTY_VIEW_TIMEOUT_MS);

  it("deletes the input whose menu offers delete", async () => {
    const user = setupUser();
    const { mounted } = await renderEditorPanel(ModuleLayoutComp, DSL as any, panel);

    await user.click(within(rowOf(listOf(trans("module.input")), "inQ")).getByText(POINT_ICON));
    await user.click(await screen.findByText(trans("delete")));

    expect(mounted.comp().getInputs().map((input) => input.children.name.getView())).toEqual(["inStr"]);
  }, PROPERTY_VIEW_TIMEOUT_MS);

  it("changes the type of an input from its editor and makes its test and default value follow", async () => {
    const user = setupUser();
    const { mounted } = await renderEditorPanel(ModuleLayoutComp, DSL as any, panel);

    await user.click(within(listOf(trans("module.input"))).getByText("inStr"));
    await user.click(await screen.findByRole("combobox"));
    await user.click(await screen.findByRole("option", { name: trans("module.number") }));

    const input = mounted.comp().getInputs()[0];
    await waitFor(() => expect(input.children.type.getView()).toBe("number"));
    expect(mounted.comp().getInputs()[0].children.test.children.compType.getView()).toBe("number");
    expect(mounted.comp().getInputs()[0].children.defaultValue.children.compType.getView()).toBe("number");
  }, PROPERTY_VIEW_TIMEOUT_MS);

  it("adds an output with a generated name and deletes one", async () => {
    const user = setupUser();
    const { mounted } = await renderEditorPanel(ModuleLayoutComp, DSL as any, panel);

    await user.click(within(listOf(trans("module.output"))).getByText(trans("addItem")));
    expect(mounted.comp().getOutputs().map((output) => output.children.name.getView())).toEqual(["out1", "output1"]);

    await user.click(within(rowOf(listOf(trans("module.output")), "out1")).getByText(POINT_ICON));
    await user.click(await screen.findByText(trans("delete")));
    expect(mounted.comp().getOutputs().map((output) => output.children.name.getView())).toEqual(["output1"]);
  }, PROPERTY_VIEW_TIMEOUT_MS);

  it("adds a method with a generated name and deletes one", async () => {
    const user = setupUser();
    const { mounted } = await renderEditorPanel(ModuleLayoutComp, DSL as any, panel);

    await user.click(within(listOf(trans("module.method"))).getByText(trans("addItem")));
    expect(mounted.comp().children.methods.getView().map((method) => method.children.name.getView())).toEqual(["method1", "method2"]);

    await user.click(within(rowOf(listOf(trans("module.method")), "method1")).getByText(POINT_ICON));
    await user.click(await screen.findByText(trans("delete")));
    expect(mounted.comp().children.methods.getView().map((method) => method.children.name.getView())).toEqual(["method2"]);
  }, PROPERTY_VIEW_TIMEOUT_MS);

  it("adds an event with a generated name and deletes one", async () => {
    const user = setupUser();
    const { mounted } = await renderEditorPanel(ModuleLayoutComp, DSL as any, panel);

    await user.click(within(listOf(trans("module.event"))).getByText(trans("addItem")));
    expect(mounted.comp().getEvents().map((event) => event.children.name.getView())).toEqual(["ev1", "event1"]);

    await user.click(within(rowOf(listOf(trans("module.event")), "ev1")).getByText(POINT_ICON));
    await user.click(await screen.findByText(trans("delete")));
    expect(mounted.comp().getEvents().map((event) => event.children.name.getView())).toEqual(["event1"]);
  }, PROPERTY_VIEW_TIMEOUT_MS);

  it("adds a parameter to a method from its editor", async () => {
    const user = setupUser();
    const { mounted } = await renderEditorPanel(ModuleLayoutComp, DSL as any, panel);

    await user.click(within(listOf(trans("module.method"))).getByText("method1"));
    const params = await screen.findByText(trans("module.params"));
    await user.click(within(params.closest(".list-header")!).getByText(trans("addItem")));

    const names = mounted.comp().children.methods.getView()[0].children.params.getView().map((param) => param.children.name.getView());
    expect(names).toEqual(["p1", "param1"]);
  }, PROPERTY_VIEW_TIMEOUT_MS);
});

describe("ModuleLayoutComp test view", () => {
  /** The module as its own editor holds it: the layout comp is the ui of a module root, so actions are routed by name. */
  async function openModule() {
    const app = await mountAppRoot({ ui: { compType: "module", comp: DSL }, hooks: [] } as any, { isModule: true });
    const layout = () => app.root().children.ui.getModuleLayoutComp()!;
    render(app.wrap(() => <>{layout().getPropertyView()}</>));
    return { app, layout };
  }
  const input = (layout: () => InstanceType<typeof ModuleLayoutComp>) => layout().getAllCompItems()["2010af2a"].children.comp as any;
  const checkboxOf = (label: string) => screen.getByText(label).closest("div")!.parentElement!.parentElement!.querySelector("input") as HTMLInputElement;

  it("runs a method with the typed parameter and changes the component it acts on", async () => {
    const user = setupUser();
    const { layout } = await openModule();
    expect(input(layout).children.value.getView().value).toBe("hello");

    await user.click(screen.getByText(trans("module.excuteMethod", { name: "method1" })));

    await waitFor(() => expect(input(layout).children.value.getView().value).toBe("pt"));
  }, PROPERTY_VIEW_TIMEOUT_MS);

  it("switches the event test message on and off", async () => {
    const { layout } = await openModule();
    expect(checkboxOf(trans("module.globalPromptWhenEventTriggered"))).toBeChecked();

    fireEvent.click(checkboxOf(trans("module.globalPromptWhenEventTriggered")));

    expect(layout().children.events.children.enableEventTestMessage.getView()).toBe(false);
  }, PROPERTY_VIEW_TIMEOUT_MS);

  it("scales the height of the components with the container when asked", async () => {
    const { layout } = await openModule();
    expect(layout().children.autoScaleCompHeight.getView()).toBe(false);

    fireEvent.click(checkboxOf(trans("module.autoScaleCompHeight")));

    expect(layout().children.autoScaleCompHeight.getView()).toBe(true);
  }, PROPERTY_VIEW_TIMEOUT_MS);
});

describe("ModuleLayoutComp rendered container", () => {
  const ONE_ITEM_MODULE = {
    ui: {
      compType: "module",
      comp: {
        container: {
          items: { a1: { compType: "input", comp: { value: "hello" }, name: "input1" } },
          layout: { a1: { i: "a1", x: 0, y: 0, w: 6, h: 5 } },
        },
      },
    },
    hooks: [],
  };
  const renderModule = async (readOnly: boolean) => {
    stubElementSizes();
    const app = await mountAppRoot(ONE_ITEM_MODULE as any, { isModule: true, readOnly });
    app.render({ views: (root) => <div id="module-ui">{root.children.ui.getView()}</div> });
    await screen.findByDisplayValue("hello");
    return app;
  };

  it("lets the components be dragged and puts them inside a padded, bordered grid in the editor", async () => {
    await renderModule(false);

    expect(document.querySelector('[data-comp-name="input1"]')).toHaveAttribute("draggable", "true");
    expect(document.getElementById("a1")!.style.transform).toBe("translate(4px,4px)");
  });

  it("fixes the components in place, without padding, on a read-only page", async () => {
    await renderModule(true);

    expect(document.querySelector('[data-comp-name="input1"]')).toHaveAttribute("draggable", "false");
    expect(document.getElementById("a1")!.style.transform).toBe("translate(0px,0px)");
  });

  it("reports the row count of the grid, after the debounce, to the layout comp", async () => {
    const app = await renderModule(false);
    const layout = () => app.root().children.ui.getModuleLayoutComp()!;

    // the definition starts with an infinite row count: the grid replaces it with the one it measured
    await waitFor(() => expect(Number.isFinite(layout().children.containerRowCount.getView())).toBe(true));
  });
});

describe("module methods and events run from a module", () => {
  async function openModuleWith(extra: object) {
    mountGlobalInstances();
    const app = await mountAppRoot({ ui: { compType: "module", comp: { ...DSL, ...extra } }, hooks: [] } as any, { isModule: true });
    const layout = () => app.root().children.ui.getModuleLayoutComp()!;
    const inputValue = () => (layout().getAllCompItems()["2010af2a"].children.comp as any).children.value.getView().value;
    return { app, layout, inputValue };
  }

  it("runs a method with the arguments it is given", async () => {
    const { layout, inputValue } = await openModuleWith({});

    await layout().children.methods.executeMethodByName("method1", ["given"]);

    await waitFor(() => expect(inputValue()).toBe("given"));
  });

  it("falls back to the default of a parameter that is not given", async () => {
    const { layout, inputValue } = await openModuleWith({});

    await layout().children.methods.executeMethodByName("method1", []);

    await waitFor(() => expect(inputValue()).toBe("pd"));
  });

  it("ignores a method that does not exist", async () => {
    const { layout, inputValue } = await openModuleWith({});

    await expect(layout().children.methods.executeMethodByName("nope", [])).resolves.toBeUndefined();
    expect(inputValue()).toBe("hello");
  });

  it("runs a method that has no action without changing anything", async () => {
    const { layout, inputValue } = await openModuleWith({ methods: [{ name: "empty", params: [] }] });

    await layout().children.methods.executeMethodByName("empty", []);

    expect(inputValue()).toBe("hello");
  });

  it("collects the parameters of a method from the typed test values, and the defaults for the others", async () => {
    const { layout } = await openModuleWith({
      methods: [
        {
          name: "mixed",
          params: [
            { name: "typed", type: "string", defaultValue: { compType: "string", comp: "dflt" }, test: { compType: "string", comp: "entered" } },
            { name: "untyped", type: "string", defaultValue: { compType: "string", comp: "dflt2" }, test: { compType: "string", comp: "" } },
          ],
        },
      ],
    });

    const params = layout().children.methods.getView()[0].children.params;

    expect(params.getParams()).toEqual(["entered", "dflt2"]);
    expect(params.getParamsData()).toEqual({ typed: "entered", untyped: "dflt2" });
  });

  it("triggers the event of the module through the exposed trigger of the event", async () => {
    const { layout } = await openModuleWith({});

    const exposed = (layout().getEvents()[0].exposingNode() as any).evaluate();
    exposed.trigger();

    expect(await screen.findByText(trans("module.eventTriggered", { name: "ev1" }))).toBeInTheDocument();
  });
});
