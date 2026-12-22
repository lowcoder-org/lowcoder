import { onEveryTeardown } from "test/teardown.test.helpers";
import { draggingUtils } from "./draggingUtils";

// the module keeps its data between calls: every test starts from an idle state
onEveryTeardown(() => draggingUtils.clearData());

describe("draggingUtils", () => {
  it("is idle until data is set", () => {
    expect(draggingUtils.isDragging()).toBe(false);
    expect(draggingUtils.getData("k")).toBeUndefined();
  });
  it("storing data starts a drag and returns the value by key", () => {
    draggingUtils.setData("k", { n: 1 });
    expect(draggingUtils.isDragging()).toBe(true);
    expect(draggingUtils.getData<{ n: number }>("k")).toEqual({ n: 1 });
    expect(draggingUtils.getData("other")).toBeUndefined();
  });
  it("clearData drops every key and ends the drag", () => {
    draggingUtils.setData("a", 1);
    draggingUtils.setData("b", 2);
    draggingUtils.clearData();
    expect(draggingUtils.isDragging()).toBe(false);
    expect(draggingUtils.getData("a")).toBeUndefined();
    expect(draggingUtils.getData("b")).toBeUndefined();
  });
});
