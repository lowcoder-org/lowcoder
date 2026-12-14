import { default as LoadingOutlined } from "@ant-design/icons/LoadingOutlined";
import { default as Spin } from "antd/es/spin";
import DataSourceIcon from "components/DataSourceIcon";
import { ContextControlType, ContextJsonControl } from "comps/controls/contextCodeControl";
import { trans } from "i18n";
import {
  CompAction,
  CompParams,
  customAction,
  isMyCustomAction,
  MultiBaseComp,
  wrapChildAction,
  evalFunc,
  changeValueAction,
  multiChangeAction,
  isDynamicSegment,
} from "lowcoder-core";
import {
  Dropdown,
  QueryConfigLabel,
  QueryConfigWrapper,
  QueryTutorialButton,
} from "lowcoder-design";
import { Fragment, useEffect } from "react";
import { useDispatch, useSelector } from "react-redux";
import styled from "styled-components";
import { GreyTextColor } from "../../constants/style";
import { fetchQueryLibraryRecordDSL } from "../../redux/reduxActions/queryLibraryActions";
import {
  getQueryLibraryDropdownInfo,
  getQueryLibraryRecordsDSL,
} from "../../redux/selectors/queryLibrarySelectors";
import { setFieldsNoTypeCheck } from "../../util/objectUtils";
import { simpleMultiComp, stateComp, valueComp } from "../generators";
import {
  parseChildrenFromValueAndChildrenMap,
  ToDataType,
  ToInstanceType,
} from "../generators/multi";
import { toQueryView } from "./queryCompUtils";
import { getGlobalSettings } from "comps/utils/globalSettings";
import { QUERY_EXECUTION_ERROR, QUERY_EXECUTION_OK } from "../../constants/queryConstants";
import type { SandBoxOption } from "lowcoder-core/src/eval/utils/evalScript";
import { JSONValue } from "@lowcoder-ee/util/jsonTypes";

const NoInputsWrapper = styled.div`
  color: ${GreyTextColor};
  font-size: 12px;
`;

interface InputItem {
  name: string;
  description: string;
}

/**
 * A Query Library JavaScript query runs the script a JavaScript query of an app runs, so both run it as the
 * body of an async function and accept top-level `await` (#1504).
 */
const LIBRARY_JS_QUERY_IS_ASYNC = true;

type InputChildrenType = Record<string, InstanceType<ContextControlType>>;

class InputsComp extends MultiBaseComp<InputChildrenType, ToDataType<InputChildrenType>> {
  params: any = {};
  inputs: InputItem[] = [];

  constructor(params: CompParams<any>) {
    super(params);
    this.params = params;
  }

  override parseChildrenFromValue(params: CompParams<Record<string, string>>) {
    const childrenMap: InputChildrenType = {};
    Object.entries(params.value ?? {}).forEach((t) => {
      const dispatchChild = (action: CompAction): void => {
        params.dispatch && params.dispatch(wrapChildAction(t[0], action));
      };
      return (childrenMap[t[0]] = new ContextJsonControl({ dispatch: dispatchChild, value: t[1] }));
    });
    return childrenMap;
  }

  getView() {
    return this.children;
  }

  getPropertyView() {
    if (this.inputs.length === 0) {
      return (
        <QueryConfigWrapper>
          <QueryConfigLabel />
          <NoInputsWrapper>{trans("queryLibrary.noInput")}</NoInputsWrapper>
        </QueryConfigWrapper>
      );
    }
    return this.inputs.map(({ name, description }) => {
      const child = this.children[name];
      if (!child) {
        return null;
      }
      return (
        <Fragment key={name}>
          {(child as any).propertyView({
            label: name,
            tooltip: description,
            placement: "bottom",
          })}
        </Fragment>
      );
    });
  }

  setInputs(inputs: InputItem[]) {
    const childrenMap: Record<string, ContextControlType> = {};
    inputs.forEach(({ name }) => {
      childrenMap[name] = ContextJsonControl;
    });
    const children = parseChildrenFromValueAndChildrenMap(
      { ...this.params, value: { ...this.params.value, ...this.toJsonValue() } },
      childrenMap
    );
    return setFieldsNoTypeCheck(this, {
      children: children,
      inputs,
    });
  }
};

type QueryLibraryUpdateAction = {
  type: "queryLibraryUpdate";
  dsl: any;
};

const childrenMap = {
  libraryQueryId: valueComp<string>(""),
  libraryQueryRecordId: valueComp<string>("latest"),
  libraryQueryDSL: valueComp<JSONValue>(null),
  inputs: InputsComp,
  error: stateComp<string>(""),
};

const LibraryQueryBase = simpleMultiComp(childrenMap);

type DataType = ToDataType<ToInstanceType<typeof childrenMap>>;

export const LibraryQuery = class extends LibraryQueryBase {
  readonly isReady: boolean = false;

  private value: DataType | undefined;

  constructor(params: CompParams<DataType>) {
    super(params);
    this.value = params.value;
  }

  override getView() {
    const queryInfo = this.children.libraryQueryDSL.getView() as any;
    if (queryInfo?.query?.compType === "js") {
      return async (props: any) => {
        try {
          const { orgCommonSettings } = getGlobalSettings();
          const runInHost = !!orgCommonSettings?.runJavaScriptInHost;
          const timer = performance.now();
          const script = queryInfo.query.comp.script || "";
          const options: SandBoxOption = { disableLimit: runInHost };

          // Get input values from the inputs component and resolve any variables
          const inputValues = Object.entries(this.children.inputs.children).reduce((acc, [name, input]) => {
            // Get the raw value from the input component's text property
            let { unevaledValue } = input.children.text;
            let value = input.children.text.getView();

            // Resolve any variables in the value
            if (typeof unevaledValue === 'string') {
              unevaledValue = unevaledValue.replace(/\{\{([^}]+)\}\}/g, (match, path) => {
                const parts = path.split('.');
                let current = props.args || {};
                for (const part of parts) {
                  if (current && typeof current === 'object') {
                    current = current[part];
                  } else {
                    return match; // Return original if path not found
                  }
                }
                return current ?? match;
              });
            }

            acc[name] = isDynamicSegment(unevaledValue) ? value : unevaledValue;
            return acc;
          }, {} as Record<string, any>);

          const data = await evalFunc(
            script,
            inputValues,
            undefined,
            options,
            LIBRARY_JS_QUERY_IS_ASYNC
          );
          return {
            data: data,
            code: QUERY_EXECUTION_OK,
            success: true,
            runTime: Number((performance.now() - timer).toFixed()),
          };
        } catch (e) {
          return {
            success: false,
            data: "",
            code: QUERY_EXECUTION_ERROR,
            message: (e as any).message || "",
          };
        }
      };
    }

    return toQueryView(
      Object.entries(this.children.inputs.children).map(([name, input]) => ({
        key: name,
        value: input.getView(),
      }))
    );
  }

  override getPropertyView() {
    return <PropertyView comp={this} />;
  }

  override toJsonValue() {
    if (this.isReady) {
      return super.toJsonValue();
    }
    return { ...super.toJsonValue(), inputs: this.value?.inputs };
  }

  override reduce(action: CompAction): this {
    if (isMyCustomAction<QueryLibraryUpdateAction>(action, "queryLibraryUpdate")) {
      const fetchedDSL = action.value?.dsl;
      const queryDSL = fetchedDSL?.query?.compType === "js" ? fetchedDSL : null;
      const queryDSLValue = this.children.libraryQueryDSL.reduce(
        this.children.libraryQueryDSL.changeValueAction(queryDSL)
      );

      const inputs = this.children.inputs.setInputs(action.value?.dsl?.["inputs"] ?? []);
      return setFieldsNoTypeCheck(this, {
        children: { ...this.children, inputs: inputs, libraryQueryDSL: queryDSLValue },
        isReady: true,
      });
    }
    return super.reduce(action);
  }
};

const PropertyView = (props: { comp: InstanceType<typeof LibraryQuery> }) => {
  const { children, dispatch } = props.comp;
  const queryId = children.libraryQueryId.getView();
  const recordId = children.libraryQueryRecordId.getView();

  const reduxDispatch = useDispatch();
  const queryLibraryMeta = useSelector(getQueryLibraryDropdownInfo);
  const queryLibraryRecord = useSelector(getQueryLibraryRecordsDSL);

  const info = queryLibraryRecord[queryId]?.[recordId];

  useEffect(() => {
    if (info === undefined) {
      return;
    }
    dispatch(
      customAction<QueryLibraryUpdateAction>({ type: "queryLibraryUpdate", dsl: info }, true)
    );
  }, [info]);

  useEffect(() => {
    if (queryId && recordId) {
      reduxDispatch(
        fetchQueryLibraryRecordDSL({
          libraryQueryId: queryId,
          libraryQueryRecordId: recordId,
          onErrorCallback: (error) => children.error.dispatchChangeValueAction(error.message),
        })
      );
    }
  }, [queryId, recordId, dispatch]);

  useEffect(() => {
    const firstLibraryQueryId = Object.values(queryLibraryMeta)[0]?.libraryQueryMetaView.id;
    if (!queryId && firstLibraryQueryId) {
      dispatch(props.comp.changeChildAction("libraryQueryId", firstLibraryQueryId));
    }
  }, []);

  const getInputsView = () => {
    if (!queryId) {
      return null;
    }

    if (!info) {
      if (children.error.getView()) {
        return (
          <QueryConfigWrapper>
            <QueryConfigLabel />
            <NoInputsWrapper style={{ color: "#ff4d4f" }}>
              {children.error.getView()}
            </NoInputsWrapper>
          </QueryConfigWrapper>
        );
      } else {
        return <Spin indicator={<LoadingOutlined style={{ fontSize: 24 }} spin />} />;
      }
    } else {
      return children.inputs.getPropertyView();
    }
  };

  return (
    <>
      <QueryConfigWrapper>
        <QueryConfigLabel>{trans("queryLibrary.chooseQuery")}</QueryConfigLabel>
        <div style={{ width: "184px", flexGrow: 1 }}>
          <Dropdown
            options={Object.values(queryLibraryMeta).map((meta) => ({
              label: (
                <QueryLabelWrapper>
                  <DataSourceIcon
                    dataSourceType={
                      meta.recordMetaViewList?.find((t) => t.id === recordId)?.datasourceType ??
                      meta.recordMetaViewList?.[0]?.datasourceType ??
                      meta.libraryQueryMetaView.datasourceType
                    }
                  />
                  {meta.libraryQueryMetaView.name}
                </QueryLabelWrapper>
              ),
              value: meta.libraryQueryMetaView.id,
            }))}
            value={queryId ?? queryLibraryMeta[0]?.libraryQueryMetaView.id}
            onChange={(value) =>
              dispatch(
                multiChangeAction({
                  libraryQueryId: changeValueAction(value, false),
                  libraryQueryDSL: changeValueAction(null, false),
                })
              )
            }
          />
        </div>
        <QueryTutorialButton
          label={trans("queryLibrary.viewQuery")}
          url={`/query-library?forwardQueryId=${queryId}`}
          styleName="dropdownRight"
        />
      </QueryConfigWrapper>

      <Dropdown
        label={trans("queryLibrary.chooseVersion")}
        placement={"bottom"}
        options={[
          { label: trans("queryLibrary.latest"), value: "latest" },
          ...(queryLibraryMeta[queryId]?.recordMetaViewList?.map((meta) => ({
            label: meta.tag,
            value: meta.id,
          })) ?? []),
        ]}
        value={recordId}
        onChange={(value) =>
          dispatch(
            multiChangeAction({
              libraryQueryRecordId: changeValueAction(value, false),
              libraryQueryDSL: changeValueAction(null, false),
            })
          )
        }
      />

      {getInputsView()}
    </>
  );
};

const QueryLabelWrapper = styled.div`
  display: flex;
  align-items: center;
`;
