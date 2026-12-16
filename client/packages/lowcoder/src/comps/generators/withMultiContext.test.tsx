import { render, screen } from "@testing-library/react";
import { NumberControl, StringControl } from "comps/controls/codeControl";
import { evalAndReduce } from "comps/utils";
import { changeValueAction, customAction, wrapChildAction, wrapDispatch } from "lowcoder-core";
import { MultiCompBuilder } from "./multi";
import { COMP_KEY, MAP_KEY, withMultiContext } from "./withMultiContext";

const TestComp = new MultiCompBuilder(
  {
    v1: StringControl,
    v2: NumberControl,
  },
  (props) => props
)
  .setPropertyViewFn(() => <></>)
  .build();

const testData = {
  value: {
    v1: "v1: {{a + 1}}",
    v2: "{{a + 2}}",
  },
};

const WithMContextComp = withMultiContext(TestComp);

describe("withMultiContext", () => {
  it("common", () => {
    let comp = new WithMContextComp({
      dispatch: (action) => {
        comp = evalAndReduce(comp.reduce(action));
      },
      ...testData,
    });
    comp = evalAndReduce(comp);
    const key1 = "k1";
    const a0 = comp.getView()({ a: 11 }, key1).getView();
    expect(a0.v1 === "v1: 12").toBeTruthy();
    expect(a0.v2 === 13).toBeTruthy();
    // interaction
    let tmpComp = comp
      .getOriginalComp()
      .changeDispatch(wrapDispatch(wrapDispatch(comp.dispatch, MAP_KEY), key1))
      .getComp();
    tmpComp.dispatch(tmpComp.changeChildAction("v2", "{{a + 3}}"));
    expect(comp.children[MAP_KEY].getView()[key1].getView().v2).toEqual(14);
    const notExistKey = "not-exist";
    tmpComp = comp
      .getOriginalComp()
      .changeDispatch(wrapDispatch(wrapDispatch(comp.dispatch, MAP_KEY), notExistKey))
      .getComp();
    tmpComp.dispatch(tmpComp.changeChildAction("v2", "{{a + 3}}"));
    expect(comp.children[MAP_KEY].getView().hasOwnProperty(notExistKey)).toBeFalsy();
  });
});

describe("withMultiContext: actions rooted at the template comp", () => {
  const ROW_KEY = "row1";
  const ROW_PARAMS = { a: 11 };
  const TEMPLATE_V2 = 13; // "{{a + 2}}"
  const ROW_ONLY_V2 = 14; // "{{a + 3}}", set on the row instance only

  /** a list/grid row (map instance) whose v2 differs from the template's */
  function rowWithOwnState() {
    let comp = new WithMContextComp({
      dispatch: (action) => {
        comp = evalAndReduce(comp.reduce(action));
      },
      ...testData,
    });
    comp = evalAndReduce(comp);
    comp.getView()(ROW_PARAMS, ROW_KEY);
    const row = comp
      .getOriginalComp()
      .changeDispatch(wrapDispatch(wrapDispatch(comp.dispatch, MAP_KEY), ROW_KEY))
      .getComp();
    row.dispatch(row.changeChildAction("v2", "{{a + 3}}"));
    return { current: () => comp, rowV2: () => comp.children[MAP_KEY].getView()[ROW_KEY].getView().v2 };
  }

  it("RemoteCompReady is mirrored into the row instances (list/grid rows load the remote comp)", () => {
    const t = rowWithOwnState();
    expect(t.rowV2()).toEqual(ROW_ONLY_V2);
    const ready = customAction({ type: "RemoteCompReady", comp: t.current().getOriginalComp().getComp() }, false);
    // the action reaches the multi context rooted at the template, as a remote comp's own dispatch does
    t.current().dispatch(wrapChildAction(COMP_KEY, ready));
    console.log("row v2 after RemoteCompReady:", t.rowV2());
    expect(t.rowV2()).toEqual(TEMPLATE_V2);
  });

  it("an edit of the template does not wipe the state of the row instances (#2219)", () => {
    const t = rowWithOwnState();
    expect(t.rowV2()).toEqual(ROW_ONLY_V2);
    // the template is a withParams comp: its own children live under "comp"
    t.current().dispatch(
      wrapChildAction(COMP_KEY, wrapChildAction("comp", wrapChildAction("v1", changeValueAction("template edit", true))))
    );
    const templateV1 = (t.current().getOriginalComp().getComp() as any).children.v1.toJsonValue();
    console.log("template v1 after the edit:", templateV1);
    // the edit landed, so a preserved row state is not a result of the edit being dropped
    expect(templateV1).toEqual("template edit");
    console.log("row v2 after a template edit:", t.rowV2());
    expect(t.rowV2()).toEqual(ROW_ONLY_V2);
  });
});

describe("withMultiContext: rows and their cache", () => {
  const ROW = "row1";
  const OTHER_ROW = "row2";

  function live() {
    let comp = new WithMContextComp({
      dispatch: (action) => {
        comp = evalAndReduce(comp.reduce(action));
      },
      ...testData,
    });
    comp = evalAndReduce(comp);
    return { current: () => comp };
  }

  /** Gives a row a state of its own, as a user interaction in that row does. */
  function interact(t: ReturnType<typeof live>, key: string, value: string) {
    const row = t
      .current()
      .getOriginalComp()
      .changeDispatch(wrapDispatch(wrapDispatch(t.current().dispatch, MAP_KEY), key))
      .getComp();
    row.dispatch(row.changeChildAction("v2", value));
  }

  const mapKeys = (t: ReturnType<typeof live>) => Object.keys(t.current().getMap()).sort();

  it("has no cached comp for a row that was never viewed", () => {
    const t = live();
    expect(t.current().getCachedComp(ROW)).toBeUndefined();
    expect(t.current().getCachedParams(ROW)).toBeUndefined();
  });

  it("viewing a row remembers its parameters, and the cached comp exists once the row has a state of its own", () => {
    const t = live();
    t.current().getView()({ a: 1 }, ROW);
    expect(t.current().getCachedParams(ROW)).toEqual({ a: 1 });
    expect(t.current().getCachedComp(ROW)).toBeUndefined();

    interact(t, ROW, "{{a + 3}}");

    expect(mapKeys(t)).toEqual([ROW]);
    expect(t.current().getCachedComp(ROW)).toBe(t.current().getMap()[ROW]);
  });

  it("a row with a state of its own is not used for other parameters: viewing it again with new parameters drops that state", () => {
    const t = live();
    t.current().getView()({ a: 1 }, ROW);
    interact(t, ROW, "{{a + 3}}");
    expect(mapKeys(t)).toEqual([ROW]);

    // the map has as many rows as the cache, and the row has other parameters now: its state is dropped
    t.current().getView()({ a: 50 }, ROW);
    expect(mapKeys(t)).toEqual([]);

    // and the next view of the row is built from the template with the new parameters
    expect(t.current().getView()({ a: 50 }, ROW).getView().v2).toBe(52);
  });

  it("shows the property view of the template", () => {
    const t = live();
    const Probe = withMultiContext(
      new MultiCompBuilder({ v1: StringControl }, (props) => props).setPropertyViewFn(() => <span>template property view</span>).build()
    );
    render(<>{new Probe({ value: { v1: "x" } }).getPropertyView()}</>);
    expect(screen.getByText("template property view")).toBeInTheDocument();
    expect(t.current().getOriginalComp()).toBeDefined();
  });

  it("clearing drops the rows with a state of their own and forgets all parameters", () => {
    const t = live();
    t.current().getView()({ a: 1 }, ROW);
    t.current().getView()({ a: 2 }, OTHER_ROW);
    interact(t, ROW, "{{a + 3}}");

    t.current().dispatch(WithMContextComp.clearAction());

    expect(mapKeys(t)).toEqual([]);
    expect(t.current().getCachedParams(ROW)).toBeUndefined();
    expect(t.current().getCachedParams(OTHER_ROW)).toBeUndefined();
  });

  it("setting the cached parameters stores them for the rows", () => {
    const t = live();

    t.current().dispatch(WithMContextComp.setCacheParamsAction({ [ROW]: { a: 4 }, [OTHER_ROW]: { a: 5 } }));

    expect(t.current().getCachedParams(ROW)).toEqual({ a: 4 });
    expect(t.current().getCachedParams(OTHER_ROW)).toEqual({ a: 5 });
  });

  it("setting parameters that a row already has changes nothing", () => {
    const t = live();
    t.current().dispatch(WithMContextComp.setCacheParamsAction({ [ROW]: { a: 4 } }));
    const before = t.current();

    before.dispatch(WithMContextComp.setCacheParamsAction({ [ROW]: { a: 4 } }));

    expect(t.current()).toBe(before);
  });

  it("setting other parameters for a row with a state of its own drops that state, and leaves the other rows", () => {
    const t = live();
    t.current().getView()({ a: 1 }, ROW);
    t.current().getView()({ a: 2 }, OTHER_ROW);
    interact(t, ROW, "{{a + 3}}");
    interact(t, OTHER_ROW, "{{a + 4}}");
    expect(mapKeys(t)).toEqual([ROW, OTHER_ROW]);

    t.current().dispatch(WithMContextComp.setCacheParamsAction({ [ROW]: { a: 100 } }));

    expect(mapKeys(t)).toEqual([OTHER_ROW]);
    expect(t.current().getCachedParams(ROW)).toEqual({ a: 100 });
  });

  it("batch delete removes the named rows", () => {
    const t = live();
    t.current().getView()({ a: 1 }, ROW);
    t.current().getView()({ a: 2 }, OTHER_ROW);
    interact(t, ROW, "{{a + 3}}");
    interact(t, OTHER_ROW, "{{a + 4}}");

    t.current().dispatch(WithMContextComp.batchDeleteAction([ROW]));

    expect(mapKeys(t)).toEqual([OTHER_ROW]);
  });

  it("an action broadcast to all rows reaches each row with a state of its own", () => {
    const t = live();
    t.current().getView()({ a: 1 }, ROW);
    t.current().getView()({ a: 2 }, OTHER_ROW);
    interact(t, ROW, "{{a + 3}}");
    interact(t, OTHER_ROW, "{{a + 4}}");

    t.current().dispatch(WithMContextComp.forEachAction(wrapChildAction("comp", wrapChildAction("v2", changeValueAction("{{a + 9}}", true)))));

    expect(t.current().getMap()[ROW].getView().v2).toBe(10);
    expect(t.current().getMap()[OTHER_ROW].getView().v2).toBe(11);
  });
});
