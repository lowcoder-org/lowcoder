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
