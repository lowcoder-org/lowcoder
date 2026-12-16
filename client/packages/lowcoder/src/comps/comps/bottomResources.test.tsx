import { act, render, screen, waitFor } from "@testing-library/react";
import { renameAction } from "lowcoder-core";

const mockSuccess = jest.fn();
jest.mock("lowcoder-design/src/components/GlobalInstances", () => ({ messageInstance: { success: (...args: unknown[]) => mockSuccess(...args) } }));
import { trans } from "i18n";
import { BottomResTypeEnum } from "types/bottomRes";
import { getPromiseAfterDispatch } from "util/promiseUtils";
import { EMPTY_APP_DSL, buildComp, mountAppRoot } from "test/compHarness.test.helpers";
import { executeMethodAction, firedEvents, recordedEvents } from "test/displayComps/displayComps.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { SimpleNameComp } from "comps/comps/simpleNameComp";

jest.mock("copy-to-clipboard");

const FIRST_NAME = "state1";


async function appWithResource(key: "tempStates" | "transformers" | "dataResponders" | "folders") {
  const app = await mountAppRoot(EMPTY_APP_DSL);
  const list = () => app.root().children[key] as any;
  await act(async () => {
    list().add(app.editorState());
  });
  return { app, list, items: () => list().items() as any[] };
}

describe("TemporaryStateListComp", () => {
  it("adds a state named after the prefix, selected in the bottom panel, holding null", async () => {
    const { app, items } = await appWithResource("tempStates");
    expect(items()).toHaveLength(1);
    expect(items()[0].name()).toBe(FIRST_NAME);
    expect(items()[0].id()).toBe(FIRST_NAME);
    expect(items()[0].type()).toBe(BottomResTypeEnum.TempState);
    expect(items()[0].result()).toBeNull();
    expect(items()[0].children.value.getView().value).toBeNull();
    expect(app.editorState().selectedBottomResType).toBe(BottomResTypeEnum.TempState);
  });

  it("exposes the value under the state name", async () => {
    const { app } = await appWithResource("tempStates");
    expect(Object.keys(app.root().nameAndExposingInfo())).toContain(FIRST_NAME);
  });

  it("sets the value through setValue and resolves with it", async () => {
    const { items } = await appWithResource("tempStates");
    const item = items()[0];

    const result = await act(() => getPromiseAfterDispatch(item.dispatch, executeMethodAction("setValue", [{ a: 1 }])));

    expect(result).toEqual({ a: 1 });
    expect(items()[0].children.value.getView().value).toEqual({ a: 1 });
  });

  it("sets a nested path of an object value through setIn", async () => {
    const { items } = await appWithResource("tempStates");
    await act(() => getPromiseAfterDispatch(items()[0].dispatch, executeMethodAction("setValue", [{ a: { b: 1 }, list: [1, 2] }])));

    const result = await act(() => getPromiseAfterDispatch(items()[0].dispatch, executeMethodAction("setIn", [["a", "c"], 5])));

    expect(result).toEqual({ a: { b: 1, c: 5 }, list: [1, 2] });
    expect(items()[0].children.value.getView().value).toEqual({ a: { b: 1, c: 5 }, list: [1, 2] });
  });

  it("sets an index of an array value through setIn", async () => {
    const { items } = await appWithResource("tempStates");
    await act(() => getPromiseAfterDispatch(items()[0].dispatch, executeMethodAction("setValue", [[1, 2, 3]])));

    await act(() => getPromiseAfterDispatch(items()[0].dispatch, executeMethodAction("setIn", [[1], 9])));

    expect(items()[0].children.value.getView().value).toEqual([1, 9, 3]);
  });

  it("deletes a state by id and tells the user", async () => {
    const success = mockSuccess;
    const { list, items } = await appWithResource("tempStates");

    await act(async () => list().delete(FIRST_NAME));

    expect(items()).toHaveLength(0);
    expect(success).toHaveBeenCalledTimes(1);
  });

  it("does nothing when the id to delete does not exist", async () => {
    const success = mockSuccess;
    const { list, items } = await appWithResource("tempStates");

    await act(async () => list().delete("missing"));

    expect(items()).toHaveLength(1);
    expect(success).not.toHaveBeenCalled();
  });

  it("copies a state under a new name; the runtime value is not part of what is copied", async () => {
    const { app, list, items } = await appWithResource("tempStates");
    await act(() => getPromiseAfterDispatch(items()[0].dispatch, executeMethodAction("setValue", [7])));
    expect(items()[0].children.value.getView().value).toBe(7);

    await act(async () => list().copy(app.editorState(), FIRST_NAME));

    expect(items().map((item) => item.name())).toEqual([FIRST_NAME, "state2"]);
    expect(items()[1].children.value.getView().value).toBeNull();
  });

  it("does not copy an id that does not exist", async () => {
    const { app, list, items } = await appWithResource("tempStates");

    await act(async () => list().copy(app.editorState(), "missing"));

    expect(items()).toHaveLength(1);
  });

  it("renames the state when a rename of its name is broadcast", async () => {
    const { app, items } = await appWithResource("tempStates");

    await app.dispatch(renameAction(FIRST_NAME, "renamed"));

    expect(items()[0].name()).toBe("renamed");
  });
});

describe("SimpleNameComp", () => {
  it("takes the new name when its own name is renamed", () => {
    const comp = buildComp(SimpleNameComp, "old");
    const renamed = comp.reduce(renameAction("old", "fresh"));
    expect(renamed.getView()).toBe("fresh");
  });

  it("keeps its name when another name is renamed", () => {
    const comp = buildComp(SimpleNameComp, "old");
    const renamed = comp.reduce(renameAction("other", "fresh"));
    expect(renamed.getView()).toBe("old");
  });

  it("takes a plain value change", () => {
    const comp = buildComp(SimpleNameComp, "old");
    expect(comp.reduce(comp.changeValueAction("next")).getView()).toBe("next");
  });
});

describe("FolderListComp", () => {
  it("adds folders with a generated id and the next free folder name", async () => {
    const { list, items, app } = await appWithResource("folders");
    await act(async () => list().add(app.editorState()));

    expect(items().map((item) => item.name())).toEqual([trans("query.newFolder") + "1", trans("query.newFolder") + "2"]);
    expect(items()[0].id()).not.toBe("");
    expect(items()[0].id()).not.toBe(items()[1].id());
    expect(items()[0].type()).toBe(BottomResTypeEnum.Folder);
    expect(items()[0].result()).toBeNull();
    expect(items()[0].icon()).not.toBeNull();
  });

  it("renames by id, keeping the id, and refuses an empty name", async () => {
    const { items } = await appWithResource("folders");
    const id = items()[0].id();

    expect(items()[0].rename("")).toBe("");
    expect(items()[0].name()).toBe(trans("query.newFolder") + "1");

    expect(items()[0].rename("Reports")).toBe(id);
    await act(async () => undefined);
    expect(items()[0].name()).toBe("Reports");
    expect(items()[0].id()).toBe(id);
  });

  it("validates a folder name", async () => {
    const { items } = await appWithResource("folders");
    expect(items()[0].checkName("")).toBe(trans("comp.nameNotEmpty"));
    expect(items()[0].checkName("Reports")).toBe("");
  });

  it("has no property view", async () => {
    const { items } = await appWithResource("folders");
    const { container } = render(items()[0].getPropertyView());
    expect(container).toBeEmptyDOMElement();
  });
});

describe("TransformerListComp", () => {
  it("adds a transformer with the default script, named transformer1", async () => {
    const { items } = await appWithResource("transformers");
    expect(items()).toHaveLength(1);
    expect(items()[0].name()).toBe("transformer1");
    expect(items()[0].id()).toBe("transformer1");
    expect(items()[0].type()).toBe(BottomResTypeEnum.Transformer);
    expect(items()[0].children.script.toJsonValue()).toBe("return currentUser.name");
    expect(items()[0].icon()).not.toBeNull();
  });

  it("reports a successful preview with the value the script returns", async () => {
    const { items } = await appWithResource("transformers");
    items()[0].children.script.dispatchChangeValueAction("return 1 + 2");
    await act(async () => undefined);

    const result = items()[0].result();

    expect(result.success).toBe(true);
    expect(result.title).toBe(`transformer1 ${trans("transformer.previewSuccess")}`);
    expect(result.dataType).toBe("json");
    expect(result.data).toBe(3);
  });

  it("reports a function result as a function", async () => {
    const { items } = await appWithResource("transformers");
    items()[0].children.script.dispatchChangeValueAction("return function () { return 1; }");
    await act(async () => undefined);

    expect(items()[0].result().dataType).toBe("function");
  });

  it("reports a failed preview with the error message", async () => {
    const { items } = await appWithResource("transformers");
    items()[0].children.script.dispatchChangeValueAction("throw new Error('boom')");
    await act(async () => undefined);

    const result = items()[0].result();

    expect(result.success).toBe(false);
    expect(result.title).toBe(`transformer1 ${trans("transformer.previewFail")}`);
    expect(result.errorMessage).toContain("boom");
  });

  it("exposes the script's value under the transformer name", async () => {
    const { app, items } = await appWithResource("transformers");
    items()[0].children.script.dispatchChangeValueAction("return 5");
    await act(async () => undefined);

    expect(Object.keys(app.root().nameAndExposingInfo())).toContain("transformer1");
  });
});

/** The responder schedules its event with `setTimeout(..., 0)`: one turn of the event loop runs it. Not a wait for time. */
const drainScheduledEvents = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

describe("DataChangeResponderListComp", () => {
  const RESPONDER_DSL = {
    ...(EMPTY_APP_DSL as object),
    tempStates: [{ name: "state1", value: "" }],
    dataResponders: [{ name: "responder1", data: "{{state1.value}}", order: 0, onEvent: recordedEvents("dataChange") }],
  };

  async function responderApp() {
    const app = await mountAppRoot(RESPONDER_DSL as any);
    const state = () => (app.root().children.tempStates as any).items()[0];
    const responder = () => (app.root().children.dataResponders as any).items()[0];
    const setState = (value: unknown) =>
      act(() => getPromiseAfterDispatch(state().dispatch, executeMethodAction("setValue", [value])));
    return { app, state, responder, setState };
  }

  it("adds a responder with an empty data expression", async () => {
    const { items } = await appWithResource("dataResponders");
    expect(items()).toHaveLength(1);
    expect(items()[0].type()).toBe(BottomResTypeEnum.DateResponder);
    expect(items()[0].id()).toBe(items()[0].name());
    expect(items()[0].result()).toBeNull();
    expect(items()[0].icon()).not.toBeNull();
    expect(items()[0].children.data.toJsonValue()).toBe("");
    expect(items()[0].order()).toBe(0);
  });

  it("fires the data change event when the watched value changes", async () => {
    const { setState } = await responderApp();
    await setState(1);
    await waitFor(() => expect(firedEvents()).toEqual(["dataChange"]));
  });

  it("fires once per distinct value and not when the value is set to what it already is", async () => {
    const { setState } = await responderApp();
    await setState(1);
    await waitFor(() => expect(firedEvents()).toEqual(["dataChange"]));

    await setState(1);
    await drainScheduledEvents();
    expect(firedEvents()).toEqual(["dataChange"]);

    await setState(2);
    await waitFor(() => expect(firedEvents()).toEqual(["dataChange", "dataChange"]));
  });

  it("does not fire when the data expression itself was edited, even though its value changed", async () => {
    const { responder } = await responderApp();
    await drainScheduledEvents();
    const before = firedEvents().length;

    responder().children.data.dispatchChangeValueAction("{{1 + 1}}");
    await drainScheduledEvents();

    expect((responder().children.data as any).getView()).toBe(2);
    expect(firedEvents()).toHaveLength(before);
  });
});

describe("property views of the bottom panel resources", () => {
  it.each([
    { key: "tempStates" as const, name: "state1", field: "temporaryState.value" },
    { key: "transformers" as const, name: "transformer1", field: null },
    { key: "dataResponders" as const, name: expect.any(String), field: "dataResponder.data" },
  ])("shows the $key item under its own name in the panel", async ({ key, field }) => {
    const { app, items } = await appWithResource(key);
    render(app.wrap(() => items()[0].getPropertyView()));

    expect(screen.getAllByText(items()[0].name()).length).toBeGreaterThan(0);
    if (field) {
      expect(screen.getAllByText(trans(field as any)).length).toBeGreaterThan(0);
    }
  });

  it("shows the preview button of a transformer and selects its result when pressed", async () => {
    const { app, items } = await appWithResource("transformers");
    const user = setupUser();
    render(app.wrap(() => items()[0].getPropertyView()));

    await user.click(screen.getByText(trans("transformer.preview")));

    expect(app.editorState().showResultCompName).toBe("transformer1");
  });
});
