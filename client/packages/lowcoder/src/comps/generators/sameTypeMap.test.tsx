import { changeValueAction, customAction, wrapChildAction } from "lowcoder-core";
import { render } from "@testing-library/react";
import { buildComp } from "test/compHarness.test.helpers";
import { registerRestorer } from "test/teardown.test.helpers";
import { valueComp } from "./simpleGenerators";
import { addMapChildAction, addMapCompChildAction, multiMapAction, sameTypeMap } from "./sameTypeMap";

const NumberComp = valueComp<number>(0);
const NumberMap = sameTypeMap(NumberComp);

const viewOf = (comp: InstanceType<typeof NumberMap>) =>
  Object.fromEntries(Object.entries(comp.getView()).map(([key, child]) => [key, (child as any).getView()]));

/** The comp, which applies the actions that its children dispatch to it, as a container does. */
function liveMap(value: Record<string, number>) {
  let comp: InstanceType<typeof NumberMap> = new NumberMap({
    value,
    dispatch: (action) => {
      comp = comp.reduce(action);
    },
  });
  return { current: () => comp };
}

describe("sameTypeMap", () => {
  it("builds one child per entry of the data", () => {
    const map = buildComp(NumberMap, { a: 1, b: 2 });
    expect(viewOf(map)).toEqual({ a: 1, b: 2 });
    expect(map.toJsonValue()).toEqual({ a: 1, b: 2 });
  });

  it.each([{ label: "null", value: null }, { label: "undefined", value: undefined }])("builds an empty map from $label", ({ value }) => {
    const map = new NumberMap({ value: value as any, dispatch: () => {} });
    expect(viewOf(map)).toEqual({});
  });

  it("has an empty property view", () => {
    const map = buildComp(NumberMap, {});
    const { container } = render(<>{map.getPropertyView()}</>);
    expect(container).toBeEmptyDOMElement();
  });

  it("adds a child from data with the action creators", () => {
    const { current } = liveMap({ a: 1 });
    const map = current();

    const next = map.reduce(map.addAction("b", 2));

    expect(viewOf(next)).toEqual({ a: 1, b: 2 });
    expect(viewOf(map)).toEqual({ a: 1 });
  });

  it("the untyped add action does the same and replaces an existing key", () => {
    const map = buildComp(NumberMap, { a: 1 });
    expect(viewOf(map.reduce(addMapChildAction("b", 2)))).toEqual({ a: 1, b: 2 });
    expect(viewOf(map.reduce(addMapChildAction("a", 5)))).toEqual({ a: 5 });
  });

  it("adds a ready child comp and wires its dispatch to the map under its key", () => {
    const { current } = liveMap({ a: 1 });
    const standalone = buildComp(NumberComp, 7);

    const withComp = current().reduce(addMapCompChildAction("b", standalone));

    expect(viewOf(withComp)).toEqual({ a: 1, b: 7 });
    expect(withComp.getView()["b"]).not.toBe(standalone);
  });

  it("an action of a child changes only that child", () => {
    const { current } = liveMap({ a: 1, b: 2 });
    const map = current();

    const next = map.reduce(wrapChildAction("b", changeValueAction(20, false)));

    expect(viewOf(next)).toEqual({ a: 1, b: 20 });
  });

  it("applies several actions in one multi action", () => {
    const map = buildComp(NumberMap, { a: 1 });

    const next = map.reduce(map.multiAction([map.addAction("b", 2), map.addAction("c", 3)] as any));

    expect(viewOf(next)).toEqual({ a: 1, b: 2, c: 3 });
  });

  it("multiMapAction keeps the editDSL flag of its actions and nests as an action", () => {
    const map = buildComp(NumberMap, {});
    const multi = multiMapAction([addMapChildAction("a", 1), addMapChildAction("b", 2)] as any);
    expect(multi.editDSL).toBe(true);
    expect(viewOf(map.reduce(multi))).toEqual({ a: 1, b: 2 });
  });

  it("warns when the actions of a multi action disagree about editDSL", () => {
    const assertSpy = jest.spyOn(console, "assert").mockImplementation(() => {});
    registerRestorer(() => assertSpy.mockRestore());
    const map = buildComp(NumberMap, {});

    multiMapAction([addMapChildAction("a", 1), customAction({ type: "other" }, false)] as any);
    map.multiAction([map.addAction("a", 1), customAction({ type: "other" }, false)] as any);

    expect(assertSpy).toHaveBeenCalledTimes(2);
    expect(assertSpy.mock.calls.every((call) => call[0] === false)).toBe(true);
  });

  it("does not warn when the actions agree", () => {
    const assertSpy = jest.spyOn(console, "assert").mockImplementation(() => {});
    registerRestorer(() => assertSpy.mockRestore());
    const map = buildComp(NumberMap, {});

    map.multiAction([map.addAction("a", 1), map.addAction("b", 2)] as any);

    expect(assertSpy.mock.calls.every((call) => call[0] === true)).toBe(true);
  });

  it("ignores an action that is not a comp action of a known kind and returns the same map", () => {
    const map = buildComp(NumberMap, { a: 1 });
    expect(map.reduce({ type: "not-a-comp-action" } as any)).toBe(map);
  });

  describe("a custom action of a type the map does not know", () => {
    // COV-DEF-508: `reduceCustom` has no default arm, so `reduce` returns undefined for such an action instead of the unchanged
    // map, which every other unhandled action gets (plans/coverage-defects.md)
    let map: InstanceType<typeof NumberMap>;
    let result: unknown;

    beforeEach(() => {
      map = buildComp(NumberMap, { a: 1 });
      result = map.reduce(customAction({ type: "unknown" }, false));
    });

    it("does not change the data of the map (precondition: the original is untouched)", () => {
      expect(viewOf(map)).toEqual({ a: 1 });
    });

    it.failing("COV-DEF-508 leaves the map as it is", () => {
      expect(result).toBe(map);
    });
  });
});
