import { restoreLocalStorageItem } from "test/teardown.test.helpers";
import { createEditorStore } from ".";

const MODE_STORAGE_KEY = "editor_mode_status";

describe("editor mode slice", () => {
  beforeEach(() => {
    restoreLocalStorageItem(MODE_STORAGE_KEY);
    localStorage.removeItem(MODE_STORAGE_KEY);
  });

  it("starts with the mode that was saved, or the default", () => {
    const fresh = createEditorStore().getState().editorModeStatus;
    localStorage.setItem(MODE_STORAGE_KEY, "logic");
    expect(createEditorStore().getState().editorModeStatus).toBe("logic");
    expect(["layout", "logic", "both"]).toContain(fresh);
  });

  it("saves a new mode where the next editor finds it, and tells the subscribers", () => {
    const store = createEditorStore();
    const subscriber = jest.fn();
    store.subscribe(subscriber);
    const other = store.getState().editorModeStatus === "layout" ? "logic" : "layout";

    store.getState().setEditorModeStatus(other);

    expect(store.getState().editorModeStatus).toBe(other);
    expect(localStorage.getItem(MODE_STORAGE_KEY)).toBe(other);
    expect(subscriber).toHaveBeenCalledTimes(1);
    expect(createEditorStore().getState().editorModeStatus).toBe(other);
  });

  it("the mode it already has is neither saved nor announced", () => {
    const store = createEditorStore();
    const subscriber = jest.fn();
    store.subscribe(subscriber);

    store.getState().setEditorModeStatus(store.getState().editorModeStatus);

    expect(subscriber).not.toHaveBeenCalled();
    expect(localStorage.getItem(MODE_STORAGE_KEY)).toBeNull();
  });
});

describe("device slice", () => {
  it("an orientation that is already set is not announced, a different one is", () => {
    const store = createEditorStore();
    const subscriber = jest.fn();
    store.subscribe(subscriber);

    store.getState().setDeviceOrientation("portrait");
    expect(subscriber).not.toHaveBeenCalled();

    store.getState().setDeviceOrientation("landscape");
    expect(subscriber).toHaveBeenCalledTimes(1);
    expect(store.getState().deviceOrientation).toBe("landscape");
  });
});

describe("bottom resource slice", () => {
  it("a result name that is already shown is not announced, a different one is", () => {
    const store = createEditorStore();
    store.getState().setShowResultCompName("query1");
    const subscriber = jest.fn();
    store.subscribe(subscriber);

    store.getState().setShowResultCompName("query1");
    expect(subscriber).not.toHaveBeenCalled();

    store.getState().setShowResultCompName(undefined);
    expect(subscriber).toHaveBeenCalledTimes(1);
    expect(store.getState().showResultCompName).toBeUndefined();
  });

  it("the same selection is not announced, another name or type is", () => {
    const store = createEditorStore();
    store.getState().setSelectedBottomRes("query1", "query" as any);
    const subscriber = jest.fn();
    store.subscribe(subscriber);

    store.getState().setSelectedBottomRes("query1", "query" as any);
    expect(subscriber).not.toHaveBeenCalled();

    store.getState().setSelectedBottomRes("query1", "tempState" as any);
    store.getState().setSelectedBottomRes("query2", "tempState" as any);
    expect(subscriber).toHaveBeenCalledTimes(2);
    expect(store.getState().selectedBottomResName).toBe("query2");
  });
});
