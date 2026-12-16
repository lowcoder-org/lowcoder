import {
  changeChildAction,
  changeEditDSLAction,
  changeValueAction,
  customAction,
  deferAction,
  deleteCompAction,
  executeQueryAction,
  isBroadcastAction,
  isChildAction,
  isCustomAction,
  isMyCustomAction,
  multiChangeAction,
  onlyEvalAction,
  renameAction,
  replaceCompAction,
  routeByNameAction,
  triggerModuleEventAction,
  unwrapChildAction,
  updateActionContextAction,
  updateNodesV2Action,
  wrapActionExtraInfo,
  wrapChildAction,
} from "./actions";
import { CompAction, CompActionTypes } from "./actionTypes";
import { SimpleComp } from "baseComps/simpleComp";

const CUSTOM_TYPE = "my-custom-type";
const CHILD_NAME = "child";
const GRANDCHILD_NAME = "grandchild";

describe("action creators", () => {
  it("customAction carries the value and the editDSL flag on the root path", () => {
    expect(customAction({ type: CUSTOM_TYPE }, true)).toEqual({
      type: CompActionTypes.CUSTOM,
      path: [],
      value: { type: CUSTOM_TYPE },
      editDSL: true,
    });
    expect(customAction(1, false).editDSL).toBe(false);
  });

  it("changeValueAction keeps editDSL as given", () => {
    expect(changeValueAction("v", true)).toEqual({
      type: CompActionTypes.CHANGE_VALUE,
      path: [],
      editDSL: true,
      value: "v",
    });
    expect(changeValueAction(null, false).editDSL).toBe(false);
  });

  it("executeQueryAction spreads its props and is not an editDSL action", () => {
    const afterExecFunc = jest.fn();
    const action = executeQueryAction({ args: { a: 1 }, afterExecFunc });
    expect(action).toEqual({
      type: CompActionTypes.EXECUTE_QUERY,
      path: [],
      editDSL: false,
      args: { a: 1 },
      afterExecFunc,
    });
    expect(executeQueryAction({})).toEqual({
      type: CompActionTypes.EXECUTE_QUERY,
      path: [],
      editDSL: false,
    });
  });

  it("triggerModuleEventAction names the event", () => {
    expect(triggerModuleEventAction("onSubmit")).toEqual({
      type: CompActionTypes.TRIGGER_MODULE_EVENT,
      path: [],
      editDSL: false,
      name: "onSubmit",
    });
  });

  it("deleteCompAction is an editDSL action, onlyEvalAction is not", () => {
    expect(deleteCompAction()).toEqual({
      type: CompActionTypes.DELETE_COMP,
      path: [],
      editDSL: true,
    });
    expect(onlyEvalAction()).toEqual({
      type: CompActionTypes.ONLY_EVAL,
      path: [],
      editDSL: false,
    });
  });

  it("replaceCompAction keeps the factory and is not an editDSL action", () => {
    class Factory extends SimpleComp<string> {
      protected getDefaultValue() {
        return "";
      }
      getPropertyView() {
        return null;
      }
    }
    const action = replaceCompAction(Factory);
    expect(action.type).toBe(CompActionTypes.REPLACE_COMP);
    expect(action.compFactory).toBe(Factory);
    expect(action.editDSL).toBe(false);
    expect(action.path).toEqual([]);
  });

  it("updateNodesV2Action wraps the value", () => {
    const value = { a: 1 };
    const action = updateNodesV2Action(value);
    expect(action).toEqual({
      type: CompActionTypes.UPDATE_NODES_V2,
      path: [],
      editDSL: false,
      value,
    });
    expect(action.value).toBe(value);
  });

  it("routeByNameAction takes editDSL from the routed action", () => {
    expect(routeByNameAction("btn", changeValueAction(1, true)).editDSL).toBe(true);
    const routed = routeByNameAction("btn", changeValueAction(1, false));
    expect(routed).toMatchObject({
      type: CompActionTypes.ROUTE_BY_NAME,
      name: "btn",
      editDSL: false,
      path: [],
    });
    expect(routed.action).toEqual(changeValueAction(1, false));
  });
});

describe("broadcast actions", () => {
  it("updateActionContextAction broadcasts a non-editDSL context update", () => {
    const context = { currentRow: { id: 1 } };
    const action = updateActionContextAction(context);
    expect(action.type).toBe(CompActionTypes.BROADCAST);
    expect(action.editDSL).toBe(false);
    expect(action.action).toEqual({
      type: CompActionTypes.UPDATE_ACTION_CONTEXT,
      path: [],
      editDSL: false,
      context,
    });
  });

  it("renameAction broadcasts an editDSL rename with both names", () => {
    const action = renameAction("old", "new");
    expect(action.type).toBe(CompActionTypes.BROADCAST);
    expect(action.editDSL).toBe(true);
    expect(action.action).toEqual({
      type: CompActionTypes.RENAME,
      path: [],
      editDSL: true,
      oldName: "old",
      name: "new",
    });
  });

  it("isBroadcastAction matches only a broadcast carrying the asked inner type", () => {
    const rename = renameAction("a", "b");
    expect(isBroadcastAction(rename, CompActionTypes.RENAME)).toBe(true);
    expect(isBroadcastAction(rename, CompActionTypes.UPDATE_ACTION_CONTEXT)).toBe(false);
    // a plain change-value action is not a broadcast, whatever type is asked for
    expect(isBroadcastAction(changeValueAction(1, true), CompActionTypes.CHANGE_VALUE)).toBe(false);
  });
});

describe("custom actions", () => {
  it("isCustomAction checks the CUSTOM type and the inner value.type", () => {
    expect(isCustomAction(customAction({ type: CUSTOM_TYPE }, false), CUSTOM_TYPE)).toBe(true);
    expect(isCustomAction(customAction({ type: "other" }, false), CUSTOM_TYPE)).toBe(false);
    // a primitive value has no `type` property
    expect(isCustomAction(customAction("x", false), CUSTOM_TYPE)).toBe(false);
    expect(isCustomAction(changeValueAction({ type: CUSTOM_TYPE }, false), CUSTOM_TYPE)).toBe(false);
  });

  it("isMyCustomAction additionally rejects an action that is routed to a child", () => {
    const own = customAction({ type: CUSTOM_TYPE }, false);
    expect(isMyCustomAction(own, CUSTOM_TYPE)).toBe(true);
    const forChild = wrapChildAction(CHILD_NAME, own);
    expect(isCustomAction(forChild, CUSTOM_TYPE)).toBe(true);
    expect(isMyCustomAction(forChild, CUSTOM_TYPE)).toBe(false);
    // root actions that are not this custom type are not mine either
    expect(isMyCustomAction(customAction({ type: "other" }, false), CUSTOM_TYPE)).toBe(false);
    expect(isMyCustomAction(changeValueAction({ type: CUSTOM_TYPE }, false), CUSTOM_TYPE)).toBe(false);
  });
});

describe("multiChangeAction", () => {
  let assertSpy: jest.SpyInstance;
  beforeEach(() => {
    assertSpy = jest.spyOn(console, "assert").mockImplementation(() => {});
  });
  afterEach(() => {
    jest.restoreAllMocks();
  });
  // console.assert calls whose condition was false, i.e. the diagnostics that were reported
  const failedAssertions = () => assertSpy.mock.calls.filter(([condition]) => !condition);

  it("is an editDSL action when any change is, and does not complain when all agree", () => {
    const allDsl = multiChangeAction({
      a: changeValueAction(1, true),
      b: changeValueAction(2, true),
    });
    expect(allDsl.type).toBe(CompActionTypes.MULTI_CHANGE);
    expect(allDsl.editDSL).toBe(true);
    expect(allDsl.path).toEqual([]);
    expect(Object.keys(allDsl.changes)).toEqual(["a", "b"]);
    const noDsl = multiChangeAction({ a: changeValueAction(1, false) });
    expect(noDsl.editDSL).toBe(false);
    expect(failedAssertions()).toEqual([]);
  });

  it("several actions that are all non-editDSL are consistent and give a non-editDSL action", () => {
    const action = multiChangeAction({
      a: changeValueAction(1, false),
      b: changeValueAction(2, false),
      c: changeValueAction(3, false),
    });
    expect(action.editDSL).toBe(false);
    expect(failedAssertions()).toEqual([]);
  });

  it("an empty change set is a non-editDSL action", () => {
    const action = multiChangeAction({});
    expect(action.editDSL).toBe(false);
    expect(action.changes).toEqual({});
    expect(failedAssertions()).toEqual([]);
  });

  it("reports mixed editDSL values through console.assert with a false condition", () => {
    const action = multiChangeAction({
      a: changeValueAction(1, true),
      b: changeValueAction(2, false),
    });
    // result is still produced: editDSL is true if any change is
    expect(action.editDSL).toBe(true);
    const failed = failedAssertions();
    expect(failed).toHaveLength(1);
    expect(failed[0][1]).toContain("editDSL value in property. editDSL: true");
  });

  it("reports a change whose editDSL is missing", () => {
    const broken = { type: CompActionTypes.ONLY_EVAL, path: [] } as unknown as CompAction;
    multiChangeAction({ a: broken });
    expect(failedAssertions()).toHaveLength(1);
  });
});

describe("child action paths", () => {
  it("wrapChildAction prepends the child name and keeps everything else", () => {
    const inner = changeValueAction("x", true);
    const once = wrapChildAction(CHILD_NAME, inner);
    expect(once).toEqual({ ...inner, path: [CHILD_NAME] });
    const twice = wrapChildAction(GRANDCHILD_NAME, once);
    expect(twice.path).toEqual([GRANDCHILD_NAME, CHILD_NAME]);
    // the input is not mutated
    expect(inner.path).toEqual([]);
    expect(once.path).toEqual([CHILD_NAME]);
  });

  it("isChildAction is true only for a non-empty path, and tolerates missing path or action", () => {
    expect(isChildAction(changeValueAction(1, true))).toBe(false);
    expect(isChildAction(wrapChildAction(CHILD_NAME, changeValueAction(1, true)))).toBe(true);
    expect(isChildAction({ type: CompActionTypes.ONLY_EVAL } as unknown as CompAction)).toBe(false);
    expect(isChildAction(undefined as unknown as CompAction)).toBe(false);
  });

  it("unwrapChildAction is the inverse of wrapChildAction", () => {
    const inner = changeValueAction("x", false);
    const wrapped = wrapChildAction(CHILD_NAME, wrapChildAction(GRANDCHILD_NAME, inner));
    const [name, rest] = unwrapChildAction(wrapped);
    expect(name).toBe(CHILD_NAME);
    expect(rest.path).toEqual([GRANDCHILD_NAME]);
    const [name2, rest2] = unwrapChildAction(rest);
    expect(name2).toBe(GRANDCHILD_NAME);
    expect(rest2).toEqual(inner);
    // the wrapped action is not mutated
    expect(wrapped.path).toEqual([CHILD_NAME, GRANDCHILD_NAME]);
  });

  it("changeChildAction wraps a change-value action for the child", () => {
    expect(changeChildAction(CHILD_NAME, 5, true)).toEqual({
      type: CompActionTypes.CHANGE_VALUE,
      path: [CHILD_NAME],
      editDSL: true,
      value: 5,
    });
  });
});

describe("action decorators", () => {
  it("wrapActionExtraInfo merges the extra info over existing keys without mutating", () => {
    const compInfo = { compName: "a", compType: "button", type: "add" as const };
    const base = { ...changeValueAction(1, true), extraInfo: { compInfos: [compInfo] } };
    const merged = wrapActionExtraInfo(base, { compInfos: [{ ...compInfo, type: "delete" }] });
    expect(merged.extraInfo?.compInfos?.[0].type).toBe("delete");
    expect(base.extraInfo.compInfos[0].type).toBe("add");
    // an empty patch keeps what the action already carries
    const kept = wrapActionExtraInfo(base, {});
    expect(kept.extraInfo).toEqual({ compInfos: [compInfo] });
    expect(kept).not.toBe(base);
    const fresh = wrapActionExtraInfo(changeValueAction(1, true), { compInfos: [compInfo] });
    expect(fresh.extraInfo).toEqual({ compInfos: [compInfo] });
  });

  it("deferAction marks priority defer without touching the original", () => {
    const base = changeValueAction(1, true);
    const deferred = deferAction(base);
    expect(deferred.priority).toBe("defer");
    expect(base.priority).toBeUndefined();
    expect(deferred.value).toBe(1);
  });

  it("changeEditDSLAction overrides editDSL in both directions", () => {
    const base = changeValueAction(1, false);
    expect(changeEditDSLAction(base, true).editDSL).toBe(true);
    expect(changeEditDSLAction(changeValueAction(1, true), false).editDSL).toBe(false);
    expect(base.editDSL).toBe(false);
  });
});
