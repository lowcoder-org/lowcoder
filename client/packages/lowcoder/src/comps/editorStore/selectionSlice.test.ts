import { createEditorStore } from ".";

describe("selection slice", () => {
  it("selecting nothing while nothing is selected is no change at all", () => {
    const store = createEditorStore();
    const subscriber = jest.fn();
    store.subscribe(subscriber);
    const before = store.getState();

    store.getState().setSelectedCompNames(new Set(), "editor");

    expect(subscriber).not.toHaveBeenCalled();
    expect(store.getState()).toBe(before);
    expect(store.getState().selectSource).toBeUndefined();
  });

  it("the same names from another source is a change of the source only", () => {
    const store = createEditorStore();
    store.getState().setSelectedCompNames(new Set(["button1"]), "editor");
    const subscriber = jest.fn();
    store.subscribe(subscriber);

    store.getState().setSelectedCompNames(new Set(["button1"]), "leftPanel");

    expect(subscriber).toHaveBeenCalledTimes(1);
    expect(store.getState().selectSource).toBe("leftPanel");
    expect(Array.from(store.getState().selectedCompNames)).toEqual(["button1"]);
  });

  it("selecting again the same names shows the property pane that was hidden meanwhile", () => {
    const store = createEditorStore();
    store.getState().setSelectedCompNames(new Set(["button1"]), "editor");
    store.getState().setShowPropertyPane(false);

    store.getState().setSelectedCompNames(new Set(["button1"]), "editor");

    expect(store.getState().showPropertyPane).toBe(true);
  });

  it("clearing the selection hides the property pane and drops the names", () => {
    const store = createEditorStore();
    store.getState().setSelectedCompNames(new Set(["button1", "text1"]), "editor");

    store.getState().setSelectedCompNames(new Set(), "deleteComp");

    expect(store.getState().selectedCompNames.size).toBe(0);
    expect(store.getState().showPropertyPane).toBe(false);
    expect(store.getState().selectSource).toBe("deleteComp");
  });

  it("a different set of the same size is a change", () => {
    const store = createEditorStore();
    store.getState().setSelectedCompNames(new Set(["button1"]), "editor");
    const subscriber = jest.fn();
    store.subscribe(subscriber);

    store.getState().setSelectedCompNames(new Set(["text1"]), "editor");

    expect(subscriber).toHaveBeenCalledTimes(1);
    expect(Array.from(store.getState().selectedCompNames)).toEqual(["text1"]);
  });

  it("showing the property pane as it is does not notify", () => {
    const store = createEditorStore();
    const subscriber = jest.fn();
    store.subscribe(subscriber);

    store.getState().setShowPropertyPane(false);
    expect(subscriber).not.toHaveBeenCalled();

    store.getState().setShowPropertyPane(true);
    expect(subscriber).toHaveBeenCalledTimes(1);
    expect(store.getState().showPropertyPane).toBe(true);
  });
});
