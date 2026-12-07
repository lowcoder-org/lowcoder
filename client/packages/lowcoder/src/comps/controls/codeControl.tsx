import type { EditorState } from "@codemirror/state";
import { isThemeColorKey } from "api/commonSettingApi";
import type { Language } from "base/codeEditor/codeEditorTypes";
import { EditorContext } from "comps/editorState";
import { EditorStoreSelector } from "comps/editorStore";
import { withDefault } from "comps/generators/simpleGenerators";
import { CompExposingContext } from "comps/generators/withContext";
import { exposingDataForAutoComplete } from "comps/utils/exposingTypes";
import { trans } from "i18n";
import _ from "lodash";
import { debounce, trimStart } from "lodash";
import {
  AbstractComp,
  changeDependName,
  CodeFunction,
  CodeNode,
  CodeNodeOptions,
  CompAction,
  CompActionTypes,
  CompParams,
  DispatchType,
  isBroadcastAction,
  Node,
  RenameAction,
  transformWrapper,
  ValueAndMsg,
  withFunction,
} from "lowcoder-core";
import {
  ControlPropertyViewWrapper,
  isValidColor,
  isValidGradient,
  toHex,
  wrapperToControlItem,
} from "lowcoder-design";
import { CSSProperties, lazy, ReactNode, Suspense } from "react";
import {
  showTransform,
  toArrayJSONObject,
  toBoolean, toBooleanOrCss, toBooleanOrJsonObject,
  toJSONArray,
  toJSONObject,
  toJSONObjectArray,
  toJSONValue,
  toNumber,
  toNumberArray,
  toNumberOrJSONObjectArray,
  toObject,
  toString,
  toStringArray,
  toStringNumberArray,
  toStringOrJSONObject,
  toStringOrNumber,
} from "util/convertUtils";
import { JSONObject, JSONValue } from "util/jsonTypes";
import { setFieldsNoTypeCheck, shallowEqual, toType } from "util/objectUtils";
import { toReadableString } from "util/stringUtils";
import { ControlLayout, ControlParams } from "./controlParams";

const CodeEditor = lazy(
  () => import("base/codeEditor/codeEditor")
    .then(module => ({default: module.CodeEditor}))
)

interface CodeControlParams<T> extends CodeNodeOptions {
  language?: Language;
  defaultCode?: string;
  expectedType?: string;
  defaultValue?: T;
  displayValueFn?: (value: T) => string;
}

export function codeControl<
  T extends JSONValue | RegExp | undefined | Function | Record<string, unknown>
>(transformFn: (value: unknown) => T, codeControlParams?: CodeControlParams<T>) {
  const {
    defaultValue,
    defaultCode,
    codeType,
    evalWithMethods = false,
    isAsync = false,
  } = codeControlParams || {};
  const transform = transformWrapper(transformFn, defaultValue);

  class CodeControl extends AbstractComp<T, string, Node<ValueAndMsg<T>>> {
    /**
     * Open to paramsControl,
     */
    readonly unevaledValue: string = "";
    private readonly valueAndMsg: ValueAndMsg<T> = transform(new ValueAndMsg(""));
    private readonly _node: Node<ValueAndMsg<T>>;
    private readonly _exposingNode: Node<T>;
    private readonly handleChange: (editorState: EditorState) => void;

    readonly IGNORABLE_DEFAULT_VALUE = defaultCode ? undefined : "";

    override getView() {
      return this.valueAndMsg.value;
    }

    constructor(params: CompParams) {
      super(params);
      this.unevaledValue = params.value?.toString() ?? defaultCode ?? "";
      this._node = withFunction(
        new CodeNode(this.unevaledValue, { codeType, evalWithMethods, isAsync }),
        transform
      );
      this._exposingNode = withFunction(this._node, (x) => x.value);

      // make sure handleChange's reference only changes when the instance changes, avoid CodeEditor frequent reconfigure
      this.handleChange = (state: EditorState) => {
        this.dispatchChangeValueAction(state.doc.toString());
      };
    }

    override changeDispatch(dispatch: DispatchType) {
      // need to re-bind handleChange when dispatch changes, otherwise old instance's dispatch is still in use
      const comp = setFieldsNoTypeCheck(this, {
        dispatch,
        handleChange: (state: EditorState) => {
          comp.dispatchChangeValueAction(state.doc.toString());
        },
      });
      return comp;
    }

    override reduce(action: CompAction): this {
      switch (action.type) {
        case CompActionTypes.UPDATE_NODES_V2:
          if (shallowEqual(this.valueAndMsg, action.value)) {
            return this;
          }
          return setFieldsNoTypeCheck(this, { valueAndMsg: action.value });
        case CompActionTypes.CHANGE_VALUE:
          return new (this.constructor as new (params: CompParams) => this)({
            dispatch: this.dispatch,
            value: action.value,
          });
        case CompActionTypes.BROADCAST:
          if (isBroadcastAction<RenameAction>(action, CompActionTypes.RENAME)) {
            const newValue = changeDependName(
              this.unevaledValue,
              action.action.oldName,
              action.action.name,
              codeType === "Function"
            );
            if (newValue !== this.unevaledValue) {
              return this.reduce(this.changeValueAction(newValue));
            }
            return this;
          }
      }
      return this;
    }

    override nodeWithoutCache() {
      return this._node;
    }

    exposingNode() {
      return this._exposingNode;
    }

    override toJsonValue(): string {
      return this.unevaledValue;
    }

    propertyView(params: ControlParams) {
      const layout: ControlLayout = (() => {
        if (params.placement === "bottom") {
          return "horizontal";
        }
        return params.layout ?? (lineFeed(this.unevaledValue) ? "vertical" : "horizontal");
      })();
      return wrapperToControlItem(
        <ControlPropertyViewWrapper
          key={typeof params.label === "string" ? params.label : params.key}
          placement={params.placement}
          layout={layout}
          label={params.label}
          tooltip={params.tooltip}
          lastNode={params.lastNode}
          preInputNode={params.preInputNode}
          extraChildren={params.extraChildren}
        >
          {this.codeEditor(params)}
        </ControlPropertyViewWrapper>
      );
    }

    getValueAndMsg() {
      return this.valueAndMsg;
    }

    codeEditor(params: ControlParams) {
      const cardContent = params.disableCard
        ? ""
        : getCardContent(this.unevaledValue, this.valueAndMsg, codeControlParams);
      const { key, ...restParams } = params;
      return (
        <EditorContext.Consumer>
          {(editorState) => (
            <CompExposingContext.Consumer>
              {(exposingData) => (
                <EditorStoreSelector selector={(state) => state.forceShowGrid}>
                  {(forceShowGrid) => (
                    <Suspense fallback={null}>
                      <CodeEditor
                        key={key}
                        {...restParams}
                        bordered
                        value={this.unevaledValue}
                        codeType={codeType}
                        isAsync={isAsync}
                        cardTitle={toCardTitle(codeControlParams?.expectedType, this.valueAndMsg.value)}
                        cardContent={cardContent}
                        onChange={this.handleChange}
                        hasError={this.valueAndMsg?.hasError()}
                        segments={this.valueAndMsg?.extra?.segments}
                        exposingData={{
                          ...exposingDataForAutoComplete(
                            editorState?.nameAndExposingInfo(),
                            evalWithMethods
                          ),
                          ...exposingData,
                        }}
                        boostExposingData={exposingData}
                        enableClickCompName={forceShowGrid}
                      />
                    </Suspense>
                  )}
                </EditorStoreSelector>
              )}
            </CompExposingContext.Consumer>
          )}
        </EditorContext.Consumer>
      );
    }

    getPropertyView(): ReactNode {
      throw new Error("Method not implemented.");
    }
  }

  return CodeControl;
}

function toCardTitle(expectedType?: string, value?: unknown) {
  const type = expectedType ?? toType(value);
  if (type === "RegExp") {
    return type;
  }
  if (Array.isArray(value)) {
    return type + "(" + value.length + ")";
  }
  if (typeof value === "object" && value !== null) {
    return type + "(" + Object.keys(value).length + " keys)";
  }
  return type;
}

function getCardContent<T>(
  unevaledValue: string,
  valueAndMsg: ValueAndMsg<T>,
  params?: CodeControlParams<T>
): string {
  const { value, midValue } = valueAndMsg;
  const content = valueAndMsg.getMsg(params?.displayValueFn);
  if (valueAndMsg.hasError()) {
    return content;
  }
  if (showTransform(midValue, params?.displayValueFn ? content : value, unevaledValue)) {
    // eslint-disable-next-line only-ascii/only-ascii
    return toReadableString(midValue).trim() + " → " + content;
  }
  return content;
}

function lineFeed(str: string) {
  const re = /\r/g;
  const rn = /\n/g;
  if (re.test(str) || rn.test(str) || str.length > 16) {
    return true;
  }
  return false;
}

function toRegExp(value: unknown): RegExp {
  const valueType = toType(value);
  if (valueType === "RegExp") {
    return value as RegExp;
  } else if (valueType === "string") {
    const regexStr = trimStart(value as string, "^");
    const finalRegexStr = regexStr || ".*";
    return new RegExp("^" + finalRegexStr + "$");
  }
  throw new TypeError(
    `must be a valid JavaScript regular expression without forward slashes around the pattern`
  );
}

type BoundType = "closed" | "open";

function checkRange(
  value: unknown,
  left: number = 0,
  leftBoundType: BoundType = "closed",
  right: number,
  rightBoundType: BoundType = "closed",
  defaultValue: number = 0
) {
  if (value === "") {
    return defaultValue;
  }
  const num = toNumber(value);
  if (
    ((leftBoundType === "closed" && num >= left) || num > left) &&
    (num < right || (rightBoundType === "closed" && num <= right))
  ) {
    return num;
  } else {
    throw new RangeError(
      `Value must ${leftBoundType === "closed" ? ">=" : ">"} ${left} and ${
        rightBoundType === "closed" ? "<=" : "<"
      } ${right}. Current value: ${JSON.stringify(value)}`
    );
  }
}

export type CodeControlType = ReturnType<typeof codeControl>;
// FIXME: allow only JSON as codeControl's generic type
const tmpFuncForJson = () => codeControl<JSONValue>(() => 1);
export type CodeControlJSONType = ReturnType<typeof tmpFuncForJson>;

export const StringControl = codeControl<string>(toString);
export const NumberControl = codeControl<number>(toNumber);
export const StringOrNumberControl = codeControl<string | number>(toStringOrNumber);
export const MaskControl = codeControl<boolean | { style?: CSSProperties | undefined; color?: string | undefined; } | undefined>(toBooleanOrCss);
export const ArrowControl = codeControl<boolean | { pointAtCenter: boolean } | undefined>(toBooleanOrJsonObject);

// rangeCheck, don't support Infinity temporarily
export class RangeControl {
  static closed(left: number, right: number, defaultValue: number = 0) {
    return codeControl<number>(
      (value) => checkRange(value, left, "closed", right, "closed", defaultValue),
      {
        expectedType: `number[${left}, ${right}]`,
      }
    );
  }

  static openClosed(left: number, right: number, defaultValue: number = 0) {
    return codeControl<number>(
      (value) => checkRange(value, left, "open", right, "closed", defaultValue),
      {
        expectedType: `number(${left}, ${right}]`,
      }
    );
  }
}

/**
 * This name is taken because BoolControl is reserved for composite structures
 */
export const BoolCodeControl = codeControl<boolean>(toBoolean);

function jsonBaseControl<T extends JSONValue | Record<string, unknown>>(
  expectedType: string | undefined,
  transformFn: (value: unknown) => T
) {
  return codeControl<T>(transformFn, { expectedType, codeType: "JSON" });
}

// General JSON control with customized transformer
export function jsonControl<T extends JSONValue | Record<string, unknown>>(
  transformer: (value: unknown) => T,
  defaultValue?: T,
  expectedType?: string
) {
  const c = jsonBaseControl<T>(expectedType, transformer);
  return defaultValue === undefined ? c : withDefault(c, JSON.stringify(defaultValue, null, 2));
}

export const ArrayStringControl = jsonBaseControl<Array<string>>("Array<string>", toStringArray);
export const ArrayStringOrNumberControl = jsonBaseControl<Array<string | number>>(
  "Array<string | number>",
  toStringNumberArray
);
export const ArrayNumberControl = jsonBaseControl<Array<number>>("Array<number>", toNumberArray);
export const JSONObjectArrayControl = jsonBaseControl<Array<JSONObject>>(
  "Array<JSON>",
  toJSONObjectArray
);
export const NumberOrJSONObjectArrayControl = jsonBaseControl<number | Array<JSONObject>>(
  "number | Array<JSON>",
  toNumberOrJSONObjectArray
);
export const StringOrJSONObjectControl = jsonBaseControl<string | JSONObject>(
  "string | JSON",
  toStringOrJSONObject
);
export const ArrayControl = jsonBaseControl<Array<JSONValue>>("Array", toJSONArray);
export const JSONObjectControl = jsonBaseControl<JSONObject>("JSON", toJSONObject);
export const JSONValueControl = jsonBaseControl<JSONValue>(undefined, toJSONValue);
// the main difference between Object and JSON is that Object's value can be function
export const ObjectControl = jsonBaseControl<Record<string, unknown>>("Object", toObject);
export const ArrayOrJSONObjectControl = jsonBaseControl<JSONObject | Array<JSONValue>>(
  "JSON",
  toArrayJSONObject
);
export const jsonObjectControl = (defaultValue?: JSONObject) =>
  defaultValue === undefined
    ? JSONObjectControl
    : withDefault(JSONObjectControl, JSON.stringify(defaultValue, null, 2));

export const jsonArrayControl = (defaultValue?: JSONObject[]) =>
  defaultValue === undefined
    ? JSONObjectControl
    : withDefault(JSONObjectArrayControl, JSON.stringify(defaultValue, null, 2));


export const jsonValueControl = (defaultValue?: JSONValue) =>
  defaultValue === undefined
    ? JSONValueControl
    : withDefault(JSONValueControl, JSON.stringify(defaultValue, null, 2));

export const RegexControl = codeControl<RegExp>(toRegExp);

export function stringUnionControl<T extends readonly string[]>(
  options: T,
  defaultValue: T[number]
) {
  const expectedType = options.map((option) => `"${option}"`).join(" | ");
  return codeControl<T[number]>(
    (value) => {
      let newValue = toString(value);
      if (!options.includes(newValue)) {
        newValue = defaultValue;
      }
      return newValue;
    },
    { expectedType }
  );
}

export const ColorCodeControl = codeControl<string>(
  (value: unknown) => {
    const valueString = toString(value);
    
    if (valueString === "") {
      return valueString;
    }
    if (isValidColor(valueString)) {
      return toHex(valueString);
    }
    if (isThemeColorKey(valueString)) {
      return valueString;
    }
    if (isValidGradient(valueString)) {
      return valueString;
    }
    throw new Error(`the argument must be type CSS color`);
  },
  {
    expectedType: "CSS Color",
  }
);

export const ColorOrBoolCodeControl = codeControl<string>(
  (value: unknown) => {
    const valueString = toString(value);
    if (valueString === "true") {
      // true default red
      return "red";
    }
    if (valueString === "" || valueString === "false") {
      return "";
    }
    if (isValidColor(valueString)) {
      return toHex(valueString);
    }
    if (isThemeColorKey(valueString)) {
      return valueString;
    }
    if (isValidGradient(valueString)) {
      return valueString;
    }
    throw new Error(`the argument must be type CSS color or Boolean`);
  },
  {
    expectedType: "CSS Colors",
  }
);

export const RadiusControl = codeControl<string>(
  (value: unknown) => {
    const valueString = toString(value);
    if (valueString === "" || /^[0-9]+(px|%)?$/.test(valueString)) {
      return valueString;
    }
    throw new Error(
      `the argument must be a number(4), a number of pixels (4px), or a percent (50%).`
    );
  },
  {
    expectedType: "CSS",
  }
);

export const HeightOrBoolCodeControl = codeControl<string>(
  (value: unknown) => {
    const valueString = toString(value);
    if (valueString === "true") {
      // true default 40px
      return "40px";
    }
    if (valueString === "" || valueString === "false") {
      return "";
    }
    if (/^[0-9]+(px|%)?$/.test(valueString)) {
      return valueString;
    }
    throw new Error(`the argument must be a number(4), a number of pixels (4px), or a percent (50%).`);
  },
  {
    expectedType: "CSS",
  }
);

function toCodeFunction(value: unknown): CodeFunction {
  if (typeof value === "function") {
    return value as CodeFunction;
  }
  return () => {};
}

export const FunctionControl = codeControl<CodeFunction>(toCodeFunction, {
  codeType: "Function",
  evalWithMethods: true,
});

/**
 * FunctionControl whose code may use top-level `await`: it runs as the body of an async function, so
 * calling the value returns a promise (#1504). For scripts whose caller awaits the result: JavaScript
 * queries and "Run JavaScript" event handlers.
 */
export const AsyncFunctionControl = codeControl<CodeFunction>(toCodeFunction, {
  codeType: "Function",
  evalWithMethods: true,
  isAsync: true,
});

export const TransformerCodeControl = codeControl<JSONValue>(
  (value) => {
    if (typeof value === "function") {
      return value();
    }
    return undefined;
  },
  { codeType: "Function" }
);

export const CSSCodeControl = codeControl<string>(toString, { language: "css" });

export const CustomRuleControl = class extends StringControl {
  propertyView(params: ControlParams) {
    return super.propertyView({
      label: trans("prop.customRule"),
      tooltip: trans("prop.customRuleTooltip") + "{{Number(input1.value) < 0 ? 'error' : ''}}",
      ...params,
    });
  }
};
