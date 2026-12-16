import { screen, within } from "@testing-library/react";
import { CompActionTypes, fromValue } from "lowcoder-core";
import { EditorContext } from "comps/editorState";
import { evalAndReduce } from "comps/utils";
import { trans } from "i18n";
import history from "util/history";
import { wrapWithPromiseHandling } from "util/promiseUtils";
import { saveDataAsFile } from "util/fileUtils";
import copy from "copy-to-clipboard";
import { messageInstance } from "lowcoder-design/src/components/GlobalInstances";
import { registerRestorer, restoreProperty } from "test/teardown.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { renderControl } from "test/controls/controls.test.helpers";
import { ActionSelectorControl } from "./actionSelectorControl";
import { CopyToClipboardAction } from "./copyToClipboardAction";
import { DownloadAction } from "./downloadAction";
import { ExecuteCompAction } from "./executeCompAction";
import { ExecuteQueryAction } from "./executeQueryAction";
import { GoToURLAction } from "./goToURLAction";
import { MessageAction } from "./messageAction";
import { OpenAppPageAction } from "./openAppAction";
import { SetTempStateAction } from "./setTempStateValueAction";
import { TriggerModuleEventActionComp } from "./triggerModuleEventAction";

jest.mock("util/fileUtils", () => ({ saveDataAsFile: jest.fn() }));
jest.mock("copy-to-clipboard", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("lowcoder-design/src/components/GlobalInstances", () => ({
  messageInstance: { info: jest.fn(), success: jest.fn(), warning: jest.fn(), error: jest.fn() },
  notificationInstance: {},
  modalInstance: {},
  __esModule: true,
  default: () => null,
}));

const NEW_TAB = "_blank";
const SAME_TAB = "_self";
const EDITOR_PATH = "/apps/current-app/edit";

type Ctor = new (params: any) => any;

/** Builds an action from its stored value and evaluates it; `dispatch` is the spy the action reports to. */
function build(Action: Ctor, value: unknown, dispatch = jest.fn()) {
  const comp = evalAndReduce(new Action({ value, dispatch }), {});
  return { comp, dispatch };
}

// every code control in a property view reads the names in scope from the editor state
const BASE_EDITOR = { nameAndExposingInfo: () => ({}) };

function spyWindowOpen() {
  const open = jest.spyOn(window, "open").mockImplementation(() => null);
  registerRestorer(() => open.mockRestore());
  return open;
}

function visit(path: string) {
  const previous = window.location.pathname + window.location.search + window.location.hash;
  const previousState = window.history.state;
  window.history.replaceState({}, "", path);
  registerRestorer(() => window.history.replaceState(previousState, "", previous));
}

beforeEach(() => {
  jest.clearAllMocks();
});

// the first code editor of a worker loads lazily; under a coverage run with every suite in parallel such a test needs more than the default 5 s
const COLD_EDITOR_TEST_TIMEOUT_MS = 20000;

describe("GoToURLAction", () => {
  it("opens the url with the non-empty query and hash pairs, in the same tab by default", () => {
    const open = spyWindowOpen();
    const { comp } = build(GoToURLAction, {
      url: "https://example.test/page",
      query: [{ key: "a", value: "1" }, { key: "", value: "dropped" }, { key: "b", value: "x y" }],
      hash: [{ key: "h", value: "2" }],
    });
    comp.getView()();
    expect(open).toHaveBeenCalledTimes(1);
    expect(open).toHaveBeenCalledWith("https://example.test/page?a=1&b=x+y#h=2", SAME_TAB);
  });

  it("opens a bare url in a new tab when asked to, with no '?' or '#' appended", () => {
    const open = spyWindowOpen();
    const { comp } = build(GoToURLAction, { url: "https://example.test/", inNewTab: true });
    comp.getView()();
    expect(open).toHaveBeenCalledWith("https://example.test/", NEW_TAB);
  });

  it("property view shows url, query, hash and the new-tab switch", () => {
    const host = renderControl(GoToURLAction, { url: "u" }, (comp) => comp.getPropertyView());
    expect(screen.getByText("URL")).toBeInTheDocument();
    expect(screen.getByText(trans("eventHandler.queryParams"))).toBeInTheDocument();
    expect(screen.getByText(trans("eventHandler.hashParams"))).toBeInTheDocument();
    expect(screen.getByText(trans("eventHandler.openInNewTab"))).toBeInTheDocument();
    expect(host.comp().children.url.unevaledValue).toBe("u");
  }, COLD_EDITOR_TEST_TIMEOUT_MS);
});

describe("OpenAppPageAction", () => {
  const VALUE = {
    applicationId: { applicationId: "target-app" },
    query: [{ key: "q", value: "1" }],
    hash: [{ key: "h", value: "2" }],
  };

  it("pushes the view url of the target app, keeping the current view mode, with query and hash", () => {
    visit(EDITOR_PATH);
    const push = jest.spyOn(history, "push").mockImplementation(() => {});
    registerRestorer(() => push.mockRestore());
    const { comp } = build(OpenAppPageAction, VALUE);
    comp.getView()();
    expect(push).toHaveBeenCalledWith("/apps/target-app/edit?q=1#h=2");
  });

  it("opens an absolute url in a new tab when asked to", () => {
    visit(EDITOR_PATH);
    const open = spyWindowOpen();
    const { comp } = build(OpenAppPageAction, { ...VALUE, inNewTab: true });
    comp.getView()();
    expect(open).toHaveBeenCalledWith(`${window.location.origin}/apps/target-app/edit?q=1#h=2`, NEW_TAB);
  });

  it("does nothing outside an app editor path", () => {
    visit("/somewhere/else");
    const push = jest.spyOn(history, "push").mockImplementation(() => {});
    registerRestorer(() => push.mockRestore());
    const open = spyWindowOpen();
    const { comp } = build(OpenAppPageAction, VALUE);
    comp.getView()();
    expect(push).not.toHaveBeenCalled();
    expect(open).not.toHaveBeenCalled();
  });

  it("does nothing without an application id", () => {
    visit(EDITOR_PATH);
    const push = jest.spyOn(history, "push").mockImplementation(() => {});
    registerRestorer(() => push.mockRestore());
    const open = spyWindowOpen();
    [false, true].forEach((inNewTab) => {
      const { comp } = build(OpenAppPageAction, { ...VALUE, inNewTab, applicationId: { applicationId: "" } });
      comp.getView()();
    });
    expect(push).not.toHaveBeenCalled();
    expect(open).not.toHaveBeenCalled();
  });
});

describe("DownloadAction", () => {
  it.each([
    ["txt", undefined],
    ["json", undefined],
    ["url", "url"],
    ["base64", "base64"],
  ])("a %s export passes data type %s to the file saver", (filetype, dataType) => {
    const { comp } = build(DownloadAction, { data: "{{'payload'}}", filename: "out", filetype });
    comp.getView()();
    expect(saveDataAsFile).toHaveBeenCalledWith({
      data: "payload",
      filename: "out",
      fileType: filetype,
      dataType,
    });
  });

  it("property view labels data, file name and file type", () => {
    renderControl(DownloadAction, { filetype: "csv" }, (comp) => comp.getPropertyView());
    expect(screen.getByText(trans("data"))).toBeInTheDocument();
    expect(screen.getByText(trans("eventHandler.fileName"))).toBeInTheDocument();
    expect(screen.getByText(trans("eventHandler.fileType"))).toBeInTheDocument();
  });
});

describe("MessageAction", () => {
  it.each(["info", "success", "warning", "error"] as const)("shows a %s message for the configured seconds", (level) => {
    const { comp } = build(MessageAction, { text: "hello", level, duration: "2s" });
    comp.getView()();
    expect(messageInstance[level]).toHaveBeenCalledWith("hello", 2);
  });

  it("uses an info message of three seconds by default", () => {
    const { comp } = build(MessageAction, { text: "hi" });
    comp.getView()();
    expect(messageInstance.info).toHaveBeenCalledWith("hi", 3);
  });

  it("property view labels text, level and duration", () => {
    renderControl(MessageAction, { text: "t" }, (comp) => comp.getPropertyView());
    expect(screen.getByText(trans("eventHandler.text"))).toBeInTheDocument();
    expect(screen.getByText(trans("eventHandler.level"))).toBeInTheDocument();
    expect(screen.getByText(trans("eventHandler.duration"))).toBeInTheDocument();
  });
});

describe("CopyToClipboardAction", () => {
  it("copies the evaluated value", () => {
    const { comp } = build(CopyToClipboardAction, { value: "{{1+2}}" });
    comp.getView()();
    expect(copy).toHaveBeenCalledWith("3");
  });

  it("property view labels the value", () => {
    renderControl(CopyToClipboardAction, { value: "v" }, (comp) => comp.getPropertyView());
    expect(screen.getByText(trans("eventHandler.copyToClipboardValue"))).toBeInTheDocument();
  });
});

describe("ExecuteQueryAction", () => {
  it("does nothing without a query name", async () => {
    const { comp, dispatch } = build(ExecuteQueryAction, { queryName: "" });
    await expect(comp.getView()()).resolves.toBeUndefined();
    expect(dispatch).not.toHaveBeenCalled();
    expect(comp.displayName()).toBeUndefined();
  });

  it("routes an execute-query action by name with the non-empty variables and the query name", () => {
    const { comp, dispatch } = build(ExecuteQueryAction, {
      queryName: "query1",
      queryVariables: [
        { key: "id", value: "{{1+1}}" },
        { key: "", value: "skipped (no key)" },
        { key: "empty", value: "" },
      ],
    });
    void comp.getView()();
    expect(dispatch).toHaveBeenCalledTimes(1);
    const action = dispatch.mock.calls[0][0];
    expect(action.type).toBe(CompActionTypes.ROUTE_BY_NAME);
    expect(action.name).toBe("query1");
    expect(action.action.type).toBe(CompActionTypes.EXECUTE_QUERY);
    expect(action.action.args).toEqual({ id: { value: "2" }, $queryName: { value: "query1" } });
    expect(comp.displayName()).toBe("query1.run()");
  });

  describe("property view", () => {
    function fakeQuery(name: string, variables: string[] = []) {
      return {
        children: {
          name: { getView: () => name },
          variables: { toJsonValue: () => variables.map((key) => ({ key })) },
        },
      };
    }
    function editorState(extra: Record<string, unknown> = {}) {
      return {
        ...BASE_EDITOR,
        getQueriesComp: () => ({ getView: () => [fakeQuery("q1", ["id"]), fakeQuery("q2")] }),
        getModuleLayoutComp: () => ({
          getInputs: () => [
            { getView: () => ({ name: "moduleQuery", type: "query" }) },
            { getView: () => ({ name: "moduleText", type: "text" }) },
          ],
        }),
        ...extra,
      };
    }
    const optionTexts = () =>
      Array.from(document.querySelectorAll(".ant-select-item-option")).map((o) => o.textContent);

    it("lists the queries and the module's query inputs, and picking one stores its name and variables", async () => {
      const user = setupUser();
      const host = renderControl(ExecuteQueryAction, { queryName: "" }, (comp) => comp.propertyView({}), {
        editorState: editorState(),
      });
      await user.click(screen.getByRole("combobox"));
      expect(optionTexts()).toEqual(["q1", "q2", "moduleQuery"]);
      await user.click(within(document.querySelector(".ant-select-dropdown") as HTMLElement).getByText("q1"));
      expect(host.comp().children.queryName.getView()).toBe("q1");
      expect(
        host.comp().children.queryVariables.getView().map((v: any) => [v.children.key.getView(), v.children.value.getView()])
      ).toEqual([["id", ""]]);
      // the variables of the chosen query get their own editor rows
      expect(screen.getByText(trans("eventHandler.queryVariables"))).toBeInTheDocument();
    });

    it("picking a module query input stores no variables", async () => {
      const user = setupUser();
      const host = renderControl(ExecuteQueryAction, { queryName: "q1", queryVariables: [{ key: "id", value: "1" }] }, (comp) => comp.propertyView({}), {
        editorState: editorState(),
      });
      await user.click(screen.getByRole("combobox"));
      await user.click(within(document.querySelector(".ant-select-dropdown") as HTMLElement).getByText("moduleQuery"));
      expect(host.comp().children.queryName.getView()).toBe("moduleQuery");
      expect(host.comp().children.queryVariables.toJsonValue()).toEqual([]);
    });

    it("under a query, the query being edited is not offered", async () => {
      const user = setupUser();
      renderControl(ExecuteQueryAction, { queryName: "" }, (comp) => comp.propertyView({ placement: "query" }), {
        editorState: editorState({ selectedBottomResType: "query", selectedBottomResName: "q1" }),
      });
      await user.click(screen.getByRole("combobox"));
      expect(optionTexts()).toEqual(["q2", "moduleQuery"]);
    });

    it("under a query, everything is offered while the selected resource is not a query", async () => {
      const user = setupUser();
      renderControl(ExecuteQueryAction, { queryName: "" }, (comp) => comp.propertyView({ placement: "query" }), {
        editorState: editorState({ selectedBottomResType: "transformer", selectedBottomResName: "q1" }),
      });
      await user.click(screen.getByRole("combobox"));
      expect(optionTexts()).toEqual(["q1", "q2", "moduleQuery"]);
    });

    it("offers nothing without an editor state", async () => {
      const user = setupUser();
      renderControl(ExecuteQueryAction, { queryName: "" }, (comp) => comp.propertyView({}));
      await user.click(screen.getByRole("combobox"));
      expect(optionTexts()).toEqual([]);
    });
  });
});

describe("ExecuteCompAction and SetTempStateAction", () => {
  const METHODS = {
    setValue: { params: [{ name: "value", type: "number", description: "the value" }] },
    reset: { params: [] },
  };
  function fakeComp(name: string, methods: Record<string, unknown> = METHODS) {
    return { children: { name: { getView: () => name } }, exposingInfo: () => ({ methods }) };
  }
  const editorState = () => ({
    ...BASE_EDITOR,
    getAllUICompMap: () => ({
      a: fakeComp("button1", {}),
      b: fakeComp("slider1"),
      c: fakeComp("input1", { clear: { params: [] } }),
    }),
    getTempStatesComp: () => ({ getView: () => ({ t: fakeComp("temp1", { setValue: { params: [{ name: "value", type: "string" }] } }) }) }),
  });
  const optionTexts = () =>
    Array.from(document.querySelectorAll(".ant-select-item-option")).map((o) => o.textContent);

  it("without a component name the action does nothing", async () => {
    const { comp, dispatch } = build(ExecuteCompAction, { name: "" });
    await expect(comp.getView()()).resolves.toBeUndefined();
    expect(dispatch).not.toHaveBeenCalled();
    expect(comp.displayName()).toBeUndefined();
  });

  it("routes a custom execute action by name with the evaluated parameters", () => {
    const { comp, dispatch } = build(ExecuteCompAction, {
      name: "slider1",
      methodName: "setValue",
      params: [{ comp: "{{1+1}}", compType: "number", name: "value" }],
    });
    void comp.getView()();
    const action = dispatch.mock.calls[0][0];
    expect(action.type).toBe(CompActionTypes.ROUTE_BY_NAME);
    expect(action.name).toBe("slider1");
    expect(action.action.value).toEqual({ type: "execute", methodName: "setValue", params: [2] });
    expect(comp.displayName()).toBe("slider1.setValue()");
  });

  it("the display name needs both a component and a method", () => {
    const { comp } = build(ExecuteCompAction, { name: "slider1", methodName: "" });
    expect(comp.displayName()).toBeUndefined();
  });

  it("offers only components that have methods, picks the first method, and then offers the methods", async () => {
    const user = setupUser();
    const host = renderControl(ExecuteCompAction, { name: "" }, (comp) => comp.propertyView(), {
      editorState: editorState(),
      compName: "input1",
    });
    await user.click(screen.getAllByRole("combobox")[0]);
    // button1 has no methods, input1 is the comp that owns this action
    expect(optionTexts()).toEqual(["slider1"]);
    await user.click(within(document.querySelector(".ant-select-dropdown") as HTMLElement).getByText("slider1"));
    expect(host.comp().children.name.getView()).toBe("slider1");
    expect(host.comp().children.methodName.getView()).toBe("setValue");
    expect(host.comp().children.params.getView().map((p: any) => p.children.compType.getView())).toEqual(["number"]);
    // the method select and the parameter editor are there now
    expect(screen.getByText(trans("eventHandler.method"))).toBeInTheDocument();
    expect(screen.getByText("value")).toBeInTheDocument();
  });

  it("switching the method resets the parameters to that method's", async () => {
    const user = setupUser();
    const host = renderControl(
      ExecuteCompAction,
      { name: "slider1", methodName: "setValue", params: [{ comp: "1", compType: "number", name: "value" }] },
      (comp) => comp.propertyView(),
      { editorState: editorState() }
    );
    await user.click(screen.getAllByRole("combobox")[1]);
    expect(optionTexts()).toEqual(["setValue", "reset"]);
    await user.click(within(document.querySelector(".ant-select-dropdown") as HTMLElement).getByText("reset"));
    expect(host.comp().children.methodName.getView()).toBe("reset");
    expect(host.comp().children.params.getView()).toEqual([]);
  });

  it("a name that no component has shows no method select", () => {
    renderControl(ExecuteCompAction, { name: "ghost", methodName: "x" }, (comp) => comp.propertyView(), {
      editorState: editorState(),
    });
    expect(screen.queryByText(trans("eventHandler.method"))).not.toBeInTheDocument();
  });

  it("SetTempStateAction lists the temporary states, labelled 'state'", async () => {
    const user = setupUser();
    renderControl(SetTempStateAction, { name: "" }, (comp) => comp.propertyView(), { editorState: editorState() });
    expect(screen.getByText(trans("eventHandler.state"))).toBeInTheDocument();
    await user.click(screen.getAllByRole("combobox")[0]);
    expect(optionTexts()).toEqual(["temp1"]);
  });
});

describe("TriggerModuleEventActionComp", () => {
  it("does nothing without an event name", () => {
    const { comp, dispatch } = build(TriggerModuleEventActionComp, { name: "" });
    comp.getView()();
    expect(dispatch).not.toHaveBeenCalled();
    expect(comp.displayName()).toBeUndefined();
  });

  it("routes a trigger-module-event action to the module layout by event name", () => {
    const { comp, dispatch } = build(TriggerModuleEventActionComp, { name: "done" });
    comp.getView()();
    const action = dispatch.mock.calls[0][0];
    expect(action.type).toBe(CompActionTypes.ROUTE_BY_NAME);
    expect(action.action.type).toBe(CompActionTypes.TRIGGER_MODULE_EVENT);
    expect(action.action.name).toBe("done");
    expect(comp.displayName()).toBe("done.trigger()");
  });

  const eventsEditor = () => ({
    ...BASE_EDITOR,
    getModuleLayoutComp: () => ({
      getEvents: () => [{ children: { name: { getView: () => "done" } } }, { children: { name: { getView: () => "failed" } } }],
    }),
  });

  it("lists the module's events and stores the chosen one", async () => {
    const user = setupUser();
    const host = renderControl(TriggerModuleEventActionComp, { name: "" }, (comp) => comp.propertyView(), {
      editorState: eventsEditor(),
    });
    await user.click(screen.getByRole("combobox"));
    expect(Array.from(document.querySelectorAll(".ant-select-item-option")).map((o) => o.textContent)).toEqual(["done", "failed"]);
    await user.click(within(document.querySelector(".ant-select-dropdown") as HTMLElement).getByText("failed"));
    expect(host.comp().children.name.getView()).toBe("failed");
  });

  it("renders nothing when the app has no module layout", () => {
    const { container } = renderControl(TriggerModuleEventActionComp, { name: "" }, (comp) => comp.propertyView(), {
      editorState: { ...BASE_EDITOR, getModuleLayoutComp: () => undefined },
    }).view;
    expect(container).toBeEmptyDOMElement();
  });
});

describe("ActionSelectorControl", () => {
  const optionTexts = () =>
    Array.from(document.querySelectorAll(".ant-select-item-option")).map((o) => o.textContent);
  const ALL_TYPES_LABELS = [
    "noSelect",
    "runQuery",
    "controlComp",
    "runScript",
    "setTempState",
    "triggerModuleEvent",
    "goToApp",
    "showNotification",
    "goToURL",
    "copyToClipboard",
    "export",
  ].map((key) => trans(`eventHandler.${key}`));
  const without = (label: string) => ALL_TYPES_LABELS.filter((l) => l !== trans(`eventHandler.${label}`));

  it("the display name is the action's own, else the label of the selected type, 'incomplete' for the empty action", () => {
    const nameOf = (value: unknown) => build(ActionSelectorControl, value).comp.displayName();
    expect(nameOf({ compType: "executeQuery", comp: { queryName: "q" } })).toBe("q.run()");
    expect(nameOf({ compType: "copyToClipboard", comp: {} })).toBe(trans("eventHandler.copyToClipboard"));
    expect(nameOf({ compType: "goToURL", comp: {} })).toBe(trans("eventHandler.goToURL"));
    expect(nameOf({ compType: "executeQuery", comp: {} })).toBe(trans("eventHandler.incomplete"));
    expect(nameOf({ compType: "empty", comp: {} })).toBe(trans("eventHandler.incomplete"));
  });

  it("view: with a condition that is false the action is skipped, with it true the action runs", async () => {
    const open = spyWindowOpen();
    const value = {
      compType: "goToURL",
      comp: { url: "https://example.test/" },
      condition: "{{flag}}",
    };
    const run = async (flag: boolean) => {
      const ref: { comp: any } = { comp: undefined };
      const dispatch = wrapWithPromiseHandling((action: any) => {
        ref.comp = evalAndReduce(ref.comp.reduce(action), { flag: fromValue(flag) });
      });
      ref.comp = evalAndReduce(new ActionSelectorControl({ value, dispatch } as any), { flag: fromValue(flag) });
      await ref.comp.getView()();
    };
    await run(false);
    expect(open).not.toHaveBeenCalled();
    await run(true);
    expect(open).toHaveBeenCalledTimes(1);
  });

  it("an action that was triggered but is not handled rejects with the not-handled error", async () => {
    // a dispatch that takes the action and reduces nothing: the promise is never handled
    const detached = new ActionSelectorControl({
      value: { compType: "goToURL", comp: { url: "u" } },
      dispatch: wrapWithPromiseHandling(() => {}),
    });
    await expect(evalAndReduce(detached).getView()()).rejects.toBe(trans("eventHandler.notHandledError"));
  });

  it("property view: the type select lists every action except module-only ones outside modules", async () => {
    const user = setupUser();
    renderControl(ActionSelectorControl, { compType: "empty", comp: {} }, (comp) => comp.propertyView({ label: "Action" }), {
      editorState: { ...BASE_EDITOR, isModule: () => false },
    });
    await user.click(screen.getAllByRole("combobox")[0]);
    expect(optionTexts()).toEqual(without("triggerModuleEvent"));
  });

  it("property view: modules also get the trigger-module-event action", async () => {
    const user = setupUser();
    renderControl(ActionSelectorControl, { compType: "empty", comp: {} }, (comp) => comp.propertyView({ label: "Action" }), {
      editorState: { ...BASE_EDITOR, isModule: () => true },
    });
    await user.click(screen.getAllByRole("combobox")[0]);
    expect(optionTexts()).toEqual(ALL_TYPES_LABELS);
  });

  it("property view: a Lowcoder org build offers only the dev actions", async () => {
    const original = Object.getOwnPropertyDescriptor(window, "__LOWCODER_ORG__");
    restoreProperty(window, "__LOWCODER_ORG__", original);
    (window as any).__LOWCODER_ORG__ = true;
    const user = setupUser();
    renderControl(ActionSelectorControl, { compType: "empty", comp: {} }, (comp) => comp.propertyView({ label: "Action" }), {
      editorState: { ...BASE_EDITOR, isModule: () => true },
    });
    await user.click(screen.getAllByRole("combobox")[0]);
    expect(optionTexts()).toEqual(
      ["showNotification", "goToURL", "copyToClipboard"].map((key) => trans(`eventHandler.${key}`))
    );
  });

  it("property view: choosing a type switches the action and drops the old action's settings", async () => {
    const user = setupUser();
    const host = renderControl(
      ActionSelectorControl,
      { compType: "goToURL", comp: { url: "https://example.test/" }, condition: "{{true}}" },
      (comp) => comp.propertyView({ label: "Action" }),
      { editorState: { ...BASE_EDITOR, isModule: () => false } }
    );
    await user.click(screen.getAllByRole("combobox")[0]);
    await user.click(within(document.querySelector(".ant-select-dropdown") as HTMLElement).getByText(trans("eventHandler.copyToClipboard")));
    expect(host.comp().children.compType.getView()).toBe("copyToClipboard");
    expect(host.comp().toJsonValue()).toMatchObject({ compType: "copyToClipboard", condition: "{{true}}" });
    expect((host.comp().children.comp as any).children.value.unevaledValue).toBe("");
    expect(screen.getByText(trans("eventHandler.copyToClipboardValue"))).toBeInTheDocument();
  });

  it("property view: the condition and slowdown settings are shown outside tables only", () => {
    const first = renderControl(ActionSelectorControl, { compType: "empty", comp: {} }, (comp) => comp.propertyView({ label: "Action" }), {
      editorState: { ...BASE_EDITOR, isModule: () => false },
    });
    expect(screen.getByText(trans("eventHandler.condition"))).toBeInTheDocument();
    first.view.unmount();
    renderControl(ActionSelectorControl, { compType: "empty", comp: {} }, (comp) => comp.propertyView({ label: "Action", placement: "table" }), {
      editorState: { ...BASE_EDITOR, isModule: () => false },
    });
    expect(screen.queryByText(trans("eventHandler.condition"))).not.toBeInTheDocument();
  });
});
