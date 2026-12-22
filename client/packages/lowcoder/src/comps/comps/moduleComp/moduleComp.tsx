import ApplicationApi from "api/applicationApi";
import { JSONValue } from "util/jsonTypes";
import {
  CompAction,
  CompActionTypes,
  customAction,
  isMyCustomAction,
  FetchInfo,
  fromRecord,
  Node,
  RecordNode,
  WrapNode,
  CompParams,
  DispatchType,
  isNodeInvalidatedByReduce,
  markNodeInvalidatedByReduce,
} from "lowcoder-core";
import { RootComp } from "comps/comps/rootComp";
import { AutoHeightControl } from "comps/controls/autoHeightControl";
import { valueComp, withDefault, withViewFn } from "comps/generators";
import { ToDataType, ToInstanceType } from "comps/generators/multi";
import { HidableView, UICompBuilder } from "comps/generators/uiCompBuilder";
import { withExposingRaw } from "comps/generators/withExposing";
import { exposingInfoToNodes, exposingMethods } from "comps/utils/exposingTypes";
import { getReduceContext, PartialReduceContext, reduceInContext } from "comps/utils/reduceContext";
import { API_STATUS_CODES } from "constants/apiConstants";
import { AppTypeEnum } from "constants/applicationConstants";
import { GreyTextColor } from "constants/style";
import { ScrollBar, Section, sectionNames } from "lowcoder-design";
import log from "loglevel";
import { ReactNode, useContext, useEffect, useMemo } from "react";
import styled from "styled-components";
import {
  ExternalEditorContext,
  ExternalEditorContextState,
} from "util/context/ExternalEditorContext";
import { setFieldsNoTypeCheck } from "util/objectUtils";
import { wrapWithPromiseHandling } from "util/promiseUtils";
import ModuleInputComp from "./moduleInputComp";
import { MethodConfigInfo, withMethodExposing } from "comps/generators/withMethodExposing";
import { EventConfigType, eventHandlerControl } from "comps/controls/eventHandlerControl";
import { hiddenPropertyView, showDataLoadingIndicatorsPropertyView } from "comps/utils/propertyUtils";
import { ModuleLoading } from "components/ModuleLoading";
import { trans } from "i18n";
import { ParamsConfig, ParamType } from "comps/controls/actionSelector/executeCompTypes";
import { BoolControl } from "comps/controls/boolControl";

const MODULE_PRELOAD_FAILED_MESSAGE = "the module could not be loaded, module app:";
/**
 * The saved name of the handlers of the built-in "Module loaded" event. It starts with `_`, which the editor does not
 * allow in a name (`comps/utils/rename.tsx`, `checkName`), so no module event created there can share it. A saved or
 * imported module definition is not checked: an event of this name in one fires the same handlers.
 */
export const MODULE_LOADED_EVENT_NAME = "_moduleLoaded";
export const MODULE_LOADED_HANDLER_FAILED_MESSAGE = "a handler of the module loaded event failed, module app:";

/** The built-in event every module instance offers besides the events of its module. */
export const moduleLoadedEvent: EventConfigType = {
  label: trans("module.loadedEvent"),
  value: MODULE_LOADED_EVENT_NAME,
  description: trans("module.loadedEventDesc"),
};

/** Whether the "Module loaded" event of the definition of `appId` is due: it is ready, current and has not fired. */
export function shouldFireLoadedEvent(
  state: { isReady: boolean; loadedAppId: string; loadedEventFired: boolean },
  appId: string
): boolean {
  return state.isReady && appId === state.loadedAppId && !state.loadedEventFired;
}

const Wrapper = styled.div`
  height: 100%;

  & > div {
    height: 100%;
  }
`;

const Placeholder = styled.div`
  height: 100%;
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  color: ${GreyTextColor};
`;

type InitAction = {
  type: "init";
};

type DSLType = any;
type UpdateDslAction = {
  type: "updateDsl";
  /** The module app the definition belongs to. */
  appId: string;
  dsl: DSLType;
  moduleDsl: Record<string, DSLType>;
};

export type ModuleReadyAction = {
  type: "moduleReady";
  comp: RootComp;
  /** The module app the definition was loaded for. */
  appId: string;
};

type SettleModuleOutputsAction = {
  type: "settleModuleOutputs";
  /** The module app whose definition became ready. */
  appId: string;
};

type ModuleLoadedAction = {
  type: "moduleLoaded";
  /** The module app whose definition became ready. */
  appId: string;
};

type DelegatedAction = {
  type: "delegated";
  action: any;
};

const childrenMap = {
  appId: valueComp<string>(""),
  error: valueComp<string>(""),
  inputs: ModuleInputComp,
  events: eventHandlerControl(),
  autoHeight: AutoHeightControl,
  scrollbars: withDefault(BoolControl, false),
  loadModuleInDomWhenHide: withDefault(BoolControl, true),
};

type DataType = ToDataType<ToInstanceType<typeof childrenMap>>;

const ModuleCompBase = new UICompBuilder(childrenMap, () => null)
  .setPropertyViewFn(() => null)
  .build();

class ModuleTmpComp extends ModuleCompBase {
  moduleRootComp: RootComp | null = null;

  readonly moduleDsl: DSLType | undefined;
  readonly isReady: boolean = false;
  readonly loadedAppId: string = "";
  /** The "Module loaded" event of the current definition has fired; reset by `init`. */
  readonly loadedEventFired: boolean = false;
  readonly error: string = "";

  private value: DataType | undefined;

  constructor(params: CompParams<DataType>) {
    super(params);
    this.value = params.value;
  }

  getPropertyView() {
    if (this.error) {
      return null;
    }
    const inputPropertyView = this.children.inputs.getPropertyView();
    const eventsPropertyView = this.children.events.propertyView({ eventConfigs: this.getEventItems() });
    return (
      <>
        {inputPropertyView && <Section name={sectionNames.basic}>{inputPropertyView}</Section>}
        <Section name={sectionNames.interaction}>
          {eventsPropertyView}
          {showDataLoadingIndicatorsPropertyView(this.children)}
        </Section>
        <Section name={sectionNames.layout}>
          {!this.autoScaleCompHeight() && this.children.autoHeight.getPropertyView()}
          {!this.autoScaleCompHeight() && this.children.scrollbars.propertyView({
            label: trans("prop.scrollbar"),
          })}
          {hiddenPropertyView(this.children)}
          {this.children.hidden.getView() && this.children.loadModuleInDomWhenHide.propertyView({
            label: "Load module in DOM when hidden",
          })}
        </Section>
      </>
    );
  }

  toJsonValue(): DataType {
    const data = super.toJsonValue();
    if (this.isReady) {
      return data;
    }
    return {
      ...data,
      inputs: this.value?.inputs,
      events: this.value?.events,
    };
  }

  autoScaleCompHeight() {
    if (!this.moduleRootComp) {
      return false;
    }
    const moduleLayoutComp = this.moduleRootComp.children.ui.getModuleLayoutComp();
    return moduleLayoutComp?.children.autoScaleCompHeight.getView();
  }

  autoHeight() {
    if (!this.moduleRootComp) {
      return false;
    }
    if (this.autoScaleCompHeight()) {
      return false;
    }
    return this.children.autoHeight.getView();
  }

  isModuleLayoutComp() {
    return this.moduleRootComp !== null && !!this.moduleRootComp.children.ui.getModuleLayoutComp();
  }

  /**
   * The module has an app, is not loaded yet and has not failed to load. Queries that use it wait meanwhile
   * ({@link ModuleLoadingNode}). A module with no app, and one whose definition could not be loaded, do not hold them.
   */
  isLoadingModule() {
    return this.children.appId.getView() !== "" && !this.isReady && this.children.error.getView() === "";
  }

  reduceModuleAction(action: CompAction<JSONValue>): this {
    if (!this.moduleRootComp) {
      return this;
    }

    // trigger event actions
    const triggerModuleEventAction = this.getTriggerModuleEventAction(action);
    if (triggerModuleEventAction) {
      const triggerEvent = this.children.events.getView() as unknown as (name: string) => void;
      triggerEvent(triggerModuleEventAction.name);
      return this;
    }

    // query execute actions
    const queryAction = this.children.inputs.getInputQueryExecAction(action);
    if (queryAction) {
      this.dispatch(queryAction);
      return this;
    }

    // other actions
    const ctx = this.moduleReduceContext();

    let nextComp = null;
    wrapWithPromiseHandling((act) => {
      nextComp = reduceInContext(ctx, () => this.moduleRootComp?.reduce(act));
    })(action);

    if (nextComp === this.moduleRootComp) {
      return this;
    }
    return setFieldsNoTypeCheck(this, {
      moduleRootComp: nextComp,
    });
  }

  moduleReduceContext() {
    const isModule = this.isModuleLayoutComp();
    const { parentApplicationPath, applicationId, moduleDSL } = getReduceContext();
    let ctx: PartialReduceContext = {
      applicationId: this.loadedAppId,
      readOnly: true,
      moduleDSL: this.moduleDsl || moduleDSL,
      parentApplicationPath: isModule ? [...parentApplicationPath, applicationId] : [],
    };
    return ctx;
  }

  override changeDispatch(dispatch: DispatchType) {
    const next = super.changeDispatch(dispatch);
    const nextModuleRootComp = this.moduleRootComp?.changeDispatch(
      this.getModuleDispatchFn(next.dispatch)
    );
    if (!nextModuleRootComp) {
      return this;
    }
    return setFieldsNoTypeCheck(
      next,
      {
        moduleRootComp: nextModuleRootComp,
      },
      { keepCacheKeys: ["node"] }
    );
  }

  getModuleDispatchFn(dispatch: DispatchType) {
    return (action: CompAction<any>) => {
      // log.info("dispatch from module:", action);
      dispatch(
        customAction(
          {
            type: "delegated",
            action,
          },
          false
        )
      );
    };
  }

  hasCycleDep(appId: string, moduleDsl: Record<string, any>) {
    return !!moduleDsl[appId];
  }

  updateDSL(appId: string, dsl: DSLType, moduleDsl?: DSLType) {
    this.dispatch(
      customAction<UpdateDslAction>(
        {
          type: "updateDsl",
          appId,
          dsl,
          moduleDsl,
        },
        false
      )
    );
  }

  override reduce(action: CompAction<JSONValue>): this {
    const appId = this.children.appId.getView();
    // init
    if (isMyCustomAction<InitAction>(action, "init")) {
      if (getReduceContext().disableUpdateState) return this;
      if (this.loadedAppId === appId) {
        return this;
      }
      const reduceContext = getReduceContext();
      const dsl = reduceContext.moduleDSL[appId];
      if (dsl) {
        this.updateDSL(appId, dsl);
      } else {
        ApplicationApi.getApplicationDetail({
          applicationId: appId,
          type: "published",
        }).then((resp) => {
          if (resp.status !== API_STATUS_CODES.SUCCESS) {
            this.children.error.dispatchChangeValueAction(resp.data.message);
            return;
          }

          const { applicationDSL, moduleDSL } = resp.data.data;
          if (this.hasCycleDep(reduceContext.applicationId || "", moduleDSL)) {
            this.children.error.dispatchChangeValueAction(trans("module.circularReference"));
            return;
          }

          this.updateDSL(appId, applicationDSL, moduleDSL);
        });
      }
      // another module app replaces a loaded one: the old module is not the one the queries wait for, so the instance is
      // loading again until the definition of the new app is ready (a late response or preload of the previous app is ignored)
      return setFieldsNoTypeCheck(this, { loadedAppId: appId, isReady: false, loadedEventFired: false });
    }

    // update dsl to init module root
    if (isMyCustomAction<UpdateDslAction>(action, "updateDsl")) {
      if (getReduceContext().disableUpdateState) return this;
      const { appId: definitionAppId, dsl, moduleDsl } = action.value;
      // the definition of an app the instance no longer points to (a late response) is dropped
      if (definitionAppId !== this.loadedAppId) {
        return this;
      }
      const moduleRootComp = new RootComp({
        dispatch: this.getModuleDispatchFn(this.dispatch),
        value: dsl,
      });
      moduleRootComp.setModuleRoot(true);
      moduleRootComp
        .preload(`module-${definitionAppId}`)
        .then((comp) => {
          this.dispatch(customAction<ModuleReadyAction>({ type: "moduleReady", comp, appId: definitionAppId }, false));
          // The handlers of "Module loaded" must see the module's methods and outputs. The host evaluates the ready
          // module when the dispatch of `moduleReady` returns, but in that first evaluation the module's components
          // only then take their default values, and outputs that read them follow in a second one. Hence two more
          // actions: one that asks for that evaluation, then the event.
          // Not covered: a chain of defaults (a default that reads another component's value, which is itself a
          // default) advances one step per evaluation, so an output at its end can still be empty when the event fires.
          this.dispatch(
            customAction<SettleModuleOutputsAction>({ type: "settleModuleOutputs", appId: definitionAppId }, false)
          );
          this.dispatch(customAction<ModuleLoadedAction>({ type: "moduleLoaded", appId: definitionAppId }, false));
        })
        .catch((error) => {
          log.error(MODULE_PRELOAD_FAILED_MESSAGE, definitionAppId, error);
        });

      return setFieldsNoTypeCheck(this, { moduleDsl });
    }

    // module ready
    if (isMyCustomAction<ModuleReadyAction>(action, "moduleReady")) {
      if (getReduceContext().disableUpdateState) return this;
      if (action.value.appId !== this.loadedAppId) {
        return this;
      }
      const moduleRootComp = action.value.comp;
      if (!moduleRootComp) {
        return this;
      }

      let updateFields: Record<string, any> = {
        isReady: true,
        moduleRootComp,
      };

      const moduleLayoutComp = moduleRootComp.children.ui.getModuleLayoutComp();
      if (moduleLayoutComp) {
        const inputs = moduleLayoutComp.getInputs().map((i) => i.getView());
        const inputChild = this.children.inputs.setInputs(inputs);
        updateFields = {
          ...updateFields,
          children: {
            ...this.children,
            inputs: inputChild,
          },
        };
      }
      return setFieldsNoTypeCheck(this, updateFields);
    }

    // settle outputs: a new instance, without cached nodes, makes the host evaluate once more
    if (isMyCustomAction<SettleModuleOutputsAction>(action, "settleModuleOutputs")) {
      if (getReduceContext().disableUpdateState) return this;
      return action.value.appId === this.loadedAppId ? setFieldsNoTypeCheck(this, {}) : this;
    }

    // module loaded: run the handlers of the built-in event
    if (isMyCustomAction<ModuleLoadedAction>(action, "moduleLoaded")) {
      if (getReduceContext().disableUpdateState) return this;
      const { appId: loadedDefinitionAppId } = action.value;
      if (!shouldFireLoadedEvent(this, loadedDefinitionAppId)) {
        return this;
      }
      const triggerEvent = this.children.events.getView() as unknown as (name: string) => Promise<unknown>;
      triggerEvent(MODULE_LOADED_EVENT_NAME).catch((error) => {
        log.error(MODULE_LOADED_HANDLER_FAILED_MESSAGE, loadedDefinitionAppId, error);
      });
      return setFieldsNoTypeCheck(this, { loadedEventFired: true });
    }

    // delegated module action
    if (isMyCustomAction<DelegatedAction>(action, "delegated")) {
      return this.reduceModuleAction(action.value.action);
    }

    if (!this.moduleRootComp) {
      return super.reduce(action);
    }

    if (action.type === CompActionTypes.UPDATE_NODES_V2) {
      let comp = super.reduce(action);

      const ctx = this.moduleReduceContext();
      const nextModuleRootComp = reduceInContext(ctx, () => {
        return comp.moduleRootComp?.reduce({
          ...action,
          value: action.value.delegated,
        });
      });

      if (comp.moduleRootComp !== nextModuleRootComp) {
        comp = setFieldsNoTypeCheck(comp, {
          moduleRootComp: nextModuleRootComp,
        });
        // The module's root is not one of the children, so the mark of the reduced root is passed on here.
        if (nextModuleRootComp && isNodeInvalidatedByReduce(nextModuleRootComp)) {
          markNodeInvalidatedByReduce(comp);
        }
      }
      return comp;
    }

    return super.reduce(action);
  }

  /** The module's own events (none before it has loaded), then the built-in one: a new handler takes the first. */
  getEventItems(): EventConfigType[] {
    const moduleLayoutComp = this.moduleRootComp?.children.ui.getModuleLayoutComp();
    const moduleEvents = (moduleLayoutComp?.getEvents() ?? []).map((i) => ({
      label: i.children.name.getView(),
      value: i.children.name.getView(),
      description: i.children.description.getView(),
    }));
    return [...moduleEvents, moduleLoadedEvent];
  }

  getTriggerModuleEventAction(action: CompAction<any>) {
    if (
      action.type === CompActionTypes.ROUTE_BY_NAME &&
      action.action.type === CompActionTypes.TRIGGER_MODULE_EVENT
    ) {
      return action.action;
    }
    return null;
  }

  getModuleMethodConfigInfo(): MethodConfigInfo<typeof ModuleTmpComp>[] {
    const moduleLayoutComp = this.moduleRootComp?.children.ui.getModuleLayoutComp();
    if (!moduleLayoutComp) {
      return [];
    }

    return moduleLayoutComp.children.methods.getView().map((i) => {
      const name = i.children.name.getView();
      const params: ParamsConfig = [];
      i.children.params.getView().forEach((param) => {
        params.push({
          name: param.children.name.getView(),
          type: param.children.type.getView() as ParamType,
          description: param.children.description.getView(),
        });
      });
      return {
        method: {
          name,
          params,
          description: "",
        },
        execute: (comp, params) => {
          const mlc = comp.moduleRootComp?.children.ui.getModuleLayoutComp();
          if (!mlc) {
            return;
          }
          return mlc.children.methods.executeMethodByName(name, params);
        },
      };
    });
  }

  getOutputDesc() {
    const moduleRootComp = this.moduleRootComp;
    if (!moduleRootComp) {
      return {};
    }

    const moduleLayoutComp = moduleRootComp.children.ui.getModuleLayoutComp();
    if (!moduleLayoutComp) {
      return {};
    }

    const outputs = moduleLayoutComp.getOutputs();
    const outputsDesc: Record<string, string> = {};
    outputs.forEach((i: any) => {
      outputsDesc[i.children.name.getView()] = i.children.description.getView();
    });

    return outputsDesc;
  }

  getOutputNodes() {
    const moduleRootComp = this.moduleRootComp;
    if (!moduleRootComp) {
      return {};
    }

    const moduleContainer = moduleRootComp.children.ui.getModuleLayoutComp();
    if (!moduleContainer) {
      return {};
    }

    const outputs = moduleContainer.getOutputs();
    const outputsRecord: Record<string, Node<unknown>> = {};

    const moduleExposingInfo = moduleRootComp.nameAndExposingInfo();
    outputs.forEach((i) => {
      outputsRecord[i.children.name.getView()] = new WrapNode(
        i.children.value.exposingNode(),
        exposingInfoToNodes(moduleExposingInfo),
        exposingMethods(moduleExposingInfo),
        this.children.inputs.getInputNodes()
      );
    });

    return outputsRecord;
  }

  override nodeWithoutCache(): any {
    const node = this.moduleRootComp?.node();
    if (!node) {
      return undefined;
    }

    const moduleExposingInfo = this.moduleRootComp!.nameAndExposingInfo();
    const n = new WrapNode(
      node,
      exposingInfoToNodes(moduleExposingInfo),
      exposingMethods(moduleExposingInfo),
      this.children.inputs.getInputNodes()
    );

    return fromRecord({
      ...this.childrenNode(),
      delegated: n,
      output: fromRecord(this.getOutputNodes()),

      // The following must be added, otherwise the component will be loaded all the time, there are many logics coupled like this
      // Need to organize a more robust development interface as soon as possible to shield the underlying complex architecture design
      ...this.extraNode()?.node,
    });
  }
}

/**
 * load app/module according to appId
 */
const ModuleCompWithView = withViewFn(ModuleTmpComp, (comp) => {
  const appId = comp.children.appId.getView();
  const error = comp.children.error.getView();
  const scrollbars = comp.children.scrollbars.getView();

  // Read the ENCLOSING context before this component's own Provider (below) replaces
  // it, so a nested chat controller can reach the outermost, actually READ-checked host app id rather than this
  // module's own (moduleComp.tsx's Provider overrides `applicationId` with `appId`, which may not itself be
  // directly READ-checked for a viewer who only has READ on the host -- see ExternalEditorContext.ts).
  const enclosingContext = useContext(ExternalEditorContext);
  const hostApplicationId = enclosingContext.hostApplicationId ?? enclosingContext.applicationId;

  const moduleExternalState: ExternalEditorContextState = useMemo(
    () => ({
      readOnly: true,
      hideHeader: true,
      applicationId: appId,
      hostApplicationId,
      appType: AppTypeEnum.Module,
    }),
    [appId, hostApplicationId]
  );

  useEffect(() => {
    if (appId !== comp.loadedAppId) {
      comp.dispatch(customAction<InitAction>({ type: "init" }, false));
    }
  }, [comp, appId]);

  if (error) {
    return <Placeholder>{error}</Placeholder>;
  }
  if (comp.children.hidden.getView() && !comp.children.loadModuleInDomWhenHide.getView()) {
    return null;
  }

  let content: ReactNode = appId ? <ModuleLoading /> : <Placeholder />;
  if (comp.moduleRootComp && comp.isReady) {
    content = (
      <Wrapper className="module-wrapper">
        <ScrollBar style={{ height: comp.autoHeight() ? "100%" : "100%", margin: "0px", padding: "0px" }} hideScrollbar={!scrollbars}>
          <ExternalEditorContext.Provider value={moduleExternalState}>
           {comp.moduleRootComp.getView()}
          </ExternalEditorContext.Provider>
        </ScrollBar>
      </Wrapper>
    );
  }
  return <HidableView hidden={comp.children.hidden.getView()}>{content}</HidableView>;
});

const ModuleCompWithExposingMethods = withMethodExposing(ModuleCompWithView, (comp) => {
  return comp.getModuleMethodConfigInfo();
});

const emptyExposing = fromRecord({});

/**
 * What a module exposes while it is loading. It makes the queries that call the module or read its values wait: their
 * `isDepReady` is false until the module has loaded. It does not delay manual runs, event handlers or bindings of
 * components, and it reports no loading state (`isFetching` stays false).
 */
class ModuleLoadingNode extends RecordNode<Record<string, never>> {
  override fetchInfo(): FetchInfo {
    return { isFetching: false, ready: false };
  }
}

const moduleLoadingNode = new ModuleLoadingNode({});

export const ModuleComp = withExposingRaw(
  ModuleCompWithExposingMethods,
  (comp) => comp.getOutputDesc(),
  (comp) => {
    if (comp.isLoadingModule()) {
      return moduleLoadingNode;
    }
    if (!comp.isModuleLayoutComp()) {
      return emptyExposing;
    }
    // FIXME: keeps the reference unchanged
    return fromRecord(comp.getOutputNodes());
  }
);
