import {
  changeChildAction,
  DispatchType,
  RecordConstructorToComp,
  RecordConstructorToView,
} from "lowcoder-core";
import { BoolControl } from "../../controls/boolControl";
import { LabelControl } from "../../controls/labelControl";
import { BoolCodeControl, StringControl, NumberControl } from "../../controls/codeControl";
import { PaddingControl } from "../../controls/paddingControl";
import { MarginControl } from "../../controls/marginControl";
import {
  ControlNode,
  isDarkColor,
  lightenColor,
  MultiselectTagIcon,
  Section,
  sectionNames,
} from "lowcoder-design";
import { SelectOptionControl } from "../../controls/optionsControl";
import { SelectEventHandlerControl } from "../../controls/eventHandlerControl";
import { default as AntdSelect } from "antd/es/select";
import { ControlParams } from "../../controls/controlParams";
import { ReactNode } from "react";
import styled, { css } from "styled-components";
import {
  SelectInputValidationChildren,
  SelectInputValidationSection,
} from "./selectInputConstants";
import {
  formDataChildren,
  FormDataPropertyView,
} from "../formComp/formDataConstants";
import {
  CascaderStyleType,
  MultiSelectStyleType,
  SelectStyleType,
  TreeSelectStyleType,
  widthCalculator,
  heightCalculator,
  
  SelectStyle,
  ChildrenMultiSelectStyleType,
} from "comps/controls/styleControlConstants";
import { stateComp, withDefault } from "../../generators";
import {
  allowClearPropertyView,
  disabledPropertyView,
  hiddenPropertyView,
  placeholderPropertyView,
  showDataLoadingIndicatorsPropertyView,
  showSearchPropertyView,
} from "comps/utils/propertyUtils";
import { trans } from "i18n";
import { hasIcon } from "comps/utils";
import { RefControl } from "comps/controls/refControl";
import { BaseSelectRef } from "rc-select";
import { refMethods } from "comps/generators/withMethodExposing";
import { blurMethod, focusMethod } from "comps/utils/methodUtils";
import { useEditorStore } from "comps/editorStore";
import { styleControl } from "comps/controls/styleControl";
import SupaDemoDisplay from "comps/utils/supademoDisplay";
import type { CustomSelectOption } from "./customSelectOptions";

export const getStyle = (
  style:
    | SelectStyleType
    | MultiSelectStyleType
    | CascaderStyleType
    | TreeSelectStyleType
) => {
  return css`
    &.ant-select .ant-select-selector,
    &.ant-select-multiple .ant-select-selection-item {
      border-radius: ${style.radius};
      padding: ${style.padding};	
      height: auto;	
    }	
    .ant-select-selection-search {
      min-width: 50px; 	
      padding: ${style.padding};
    }	
    .ant-select-selection-search-input,
    .ant-select-selection-item,
    .ant-select-selection-item .option-label {
      font-family:${(style as SelectStyleType).fontFamily} !important;
      text-transform:${(style as SelectStyleType).textTransform} !important;
      text-decoration:${(style as SelectStyleType).textDecoration} !important;
      font-size:${(style as SelectStyleType).textSize} !important;
      font-weight:${(style as SelectStyleType).textWeight};
      color:${(style as SelectStyleType).text} !important;
      font-style:${(style as SelectStyleType).fontStyle};
    }
    .ant-select-selector::after,	
    .ant-select-selection-placeholder,	
    .ant-select-selection-item {	
      line-height: 1.5715 !important;
    }

    &.ant-select:not(.ant-select-disabled) {
      color: ${style.text};
      .ant-select-selection-placeholder,
      .ant-select-selection-item {
        line-height: 1.5715 !important;
      }
      .ant-select-selection-placeholder,
      &.ant-select-single.ant-select-open .ant-select-selection-item {
        color: ${style.text};
        opacity: 0.4;
        width: 100%;
      }

      .ant-select-selector {
        background: ${style.background};
        border-color: ${style.border};
        border-width:${(style as SelectStyleType).borderWidth};
        box-shadow:${(style as SelectStyleType).boxShadow} ${(style as SelectStyleType).boxShadowColor};
      }

      &.ant-select-focused,
      &:hover {
        .ant-select-selector {
          border-color: ${style.accent} !important;
        }
      }

      .ant-select-arrow,
      .ant-select-clear {
        // background: ${style.background};
        color: ${style.text === "#222222"
      ? "#8B8FA3"
      : isDarkColor(style.text)
        ? lightenColor(style.text, 0.2)
        : style.text};
      }

      .ant-select-clear:hover {
        color: ${style.text === "#222222"
      ? "#8B8FA3"
      : isDarkColor(style.text)
        ? lightenColor(style.text, 0.1)
        : style.text};
      }

      &.ant-select-multiple .ant-select-selection-item {
        border: none;
        background: ${(style as MultiSelectStyleType).tags};
        color: ${(style as MultiSelectStyleType).tagsText};
        border-radius: ${style.radius};

        .ant-select-selection-item-remove {
          color: ${(style as MultiSelectStyleType).tagsText};
          opacity: 0.5;
        }
      }
    }
  `;
};

const getDropdownStyle = (style: MultiSelectStyleType) => {
  return css`
    padding: 8px 0;

    .ant-select-item-option-selected {
      font-weight: 600;
      background-color: transparent;
    }

    .ant-select-item {
      border-radius: 4px;
      margin: 0 8px;
      padding: 5px 8px;

      &:hover {
        background-color: rgb(242, 247, 252);
      }

      .ant-select-item-option-state {
        display: inline-flex;
        align-items: center;

        path {
          fill: ${style.multiIcon};
        }
      }
    }
  `;
};

const Select = styled(AntdSelect) <{ $style: SelectStyleType & MultiSelectStyleType,$inputFieldStyle:SelectStyleType }>`
  width: 100%;
  ${(props) => props.$inputFieldStyle && getStyle(props.$inputFieldStyle)}
`;

export const DropdownStyled = styled.div<{ $style: ChildrenMultiSelectStyleType }>`
    background: ${props => props.$style?.background};
    border: ${props => props.$style?.border};
    border-style: ${props => props.$style?.borderStyle};
    border-width: ${props => props.$style?.borderWidth};
    border-radius: ${props => props.$style?.radius};
    rotate: ${props => props.$style?.rotation};
    margin: ${props => props.$style?.margin};
    padding: ${props => props.$style?.padding};
  .ant-select-item-option-content {
    font-size: ${props => props.$style?.textSize};
    font-style: ${props => props.$style?.fontStyle};
    font-family: ${props => props.$style?.fontFamily};
    font-weight: ${props => props.$style?.textWeight};
    text-transform: ${props => props.$style?.textTransform};
    color: ${props => props.$style?.text};
    line-height: ${props => props.$style?.lineHeight};
  }
  .option-label{
    text-decoration: ${props => props.$style?.textDecoration} !important;
  }
  .option-label img {
    min-width: 14px;
    margin-right: 0;
  }
  .ant-select-item-option-selected:not(.ant-select-item-option-disabled) {
    background-color: ${props => props.$style?.selectBackground ? `${props.$style.selectBackground}` : 'transparent'};
  }
  .ant-select-item-option-active:not(.ant-select-item-option-disabled) {
    background-color: ${props => props.$style?.activeBackground ? `${props.$style.activeBackground}` : 'transparent'};
  }
`;

const Wrapper = styled.span`
  display: inline-flex;
  align-items: center;
  gap: 6px;

  img {
    margin-right: -6px;
  }
`;

export const SelectChildrenMap = {
  label: LabelControl,
  placeholder: StringControl,
  disabled: BoolCodeControl,
  onEvent: SelectEventHandlerControl,
  options: SelectOptionControl,
  allowClear: BoolControl,
  inputValue: stateComp<string>(""), // user's input value when search
  showSearch: BoolControl.DEFAULT_TRUE,
  viewRef: RefControl<BaseSelectRef>,
  margin: MarginControl,
  padding: PaddingControl,
  inputFieldStyle:styleControl(SelectStyle),
  tabIndex: NumberControl,
  ...SelectInputValidationChildren,
  ...formDataChildren,
};

export const SelectUIView = (
  props: RecordConstructorToView<typeof SelectChildrenMap> & {
    mode?: "multiple" | "tags";
    value: any;
    /** Called when the option list opens and closes. */
    onOpenChange?: (open: boolean) => void;
    /** Options listed before the component's own ones. */
    extraOptions?: CustomSelectOption[];
    style: SelectStyleType | MultiSelectStyleType;
    childrenInputFieldStyle: ChildrenMultiSelectStyleType;
    inputFieldStyle: SelectStyleType;
    onChange: (value: any) => void;
    dispatch: DispatchType;
    autoFocus?: boolean;
  }
) => {
  return <Select
    ref={props.viewRef}
    autoFocus={props.autoFocus}
    mode={props.mode}
    $inputFieldStyle={props.inputFieldStyle}
    $style={props.style as SelectStyleType & MultiSelectStyleType}
    disabled={props.disabled}
    allowClear={props.allowClear}
    placeholder={props.placeholder}
    value={props.value}
    showSearch={props.showSearch}
    tabIndex={typeof props.tabIndex === 'number' ? props.tabIndex : undefined}
    filterOption={(input, option) => {
      if (!option) return false;
      return String(option.label ?? option.value ?? "").toLowerCase().includes(input.toLowerCase());
    }}
    popupRender={(originNode: ReactNode) => (
      <DropdownStyled $style={props.childrenInputFieldStyle as ChildrenMultiSelectStyleType}>
        {originNode}
      </DropdownStyled>
    )}
    styles={{
      popup: {
        root: { padding: 0 },
      }
    }}
    menuItemSelectedIcon={props.mode ? <MultiselectTagIcon title="" /> : ""}
    onChange={props.onChange}
    onOpenChange={props.onOpenChange}
    onFocus={() => props.onEvent("focus")}
    onBlur={() => props.onEvent("blur")}
    onSearch={
      props.showSearch
        ? (value) => {
          props.dispatch(changeChildAction("inputValue", value, false));
        }
        : undefined
    }
  >
    {props.extraOptions?.map((option) => (
      <Select.Option value={option.value} label={option.label} key={option.value}>
        <Wrapper className="option-label">
          <span>{option.label}</span>
        </Wrapper>
      </Select.Option>
    ))}
    {props.options
      .filter((option) => option.value !== undefined && !option.hidden)
      .map((option) => (
        <Select.Option
          value={option.value}
          label={option.label}
          disabled={option.disabled}
          key={option.value}
        >
          <Wrapper className="option-label">
            {props.options.findIndex((option) => hasIcon(option.prefixIcon)) >
              -1 && option.prefixIcon}
            {<span>{option.label}</span>}
          </Wrapper>
        </Select.Option>
      ))}
  </Select>
}

export const SelectPropertyView = (
  children: RecordConstructorToComp<
    typeof SelectChildrenMap & {
      hidden: typeof BoolCodeControl;
    }
  > & {
    defaultValue: { propertyView: (params: ControlParams) => ControlNode };
    value: { propertyView: (params: ControlParams) => ControlNode };
    style: { getPropertyView: () => ControlNode };
    labelStyle: { getPropertyView: () => ControlNode };
    inputFieldStyle: { getPropertyView: () => ControlNode };
    childrenInputFieldStyle: { getPropertyView: () => ControlNode };
  }
) => {
  const editorModeStatus = useEditorStore((state) => state.editorModeStatus);
  return (
  <>
    <Section name={sectionNames.basic}>
      {children.options.propertyView({})}
      {children.defaultValue.propertyView({
        label: trans("prop.defaultValue"),
      })}
      {placeholderPropertyView(children)}
    </Section>

    {["logic", "both"].includes(editorModeStatus) && (
      <>
        <>
          <SelectInputValidationSection {...children} showCustomTags />
          <FormDataPropertyView {...children} />
        </>
        <Section name={sectionNames.interaction}>
          {children.onEvent.getPropertyView()}
          {disabledPropertyView(children)}
          {hiddenPropertyView(children)}
          {showDataLoadingIndicatorsPropertyView(children as any)}
          {children.tabIndex.propertyView({ label: trans("prop.tabIndex") })}
        </Section>
      </>
    )}

    {["layout", "both"].includes(editorModeStatus) &&
      children.label.getPropertyView()}

    {["logic", "both"].includes(editorModeStatus) && (
      <Section name={sectionNames.advanced}>
        {allowClearPropertyView(children)}
        {showSearchPropertyView(children)}
      </Section>
    )}

    {["layout", "both"].includes(
      editorModeStatus
    ) && (
        <>
          <Section name={sectionNames.style}>
            {children.style.getPropertyView()}
          </Section>
          <Section name={sectionNames.labelStyle}>
            {children.labelStyle.getPropertyView()}
          </Section>
          <Section name={sectionNames.inputFieldStyle}>
            {children.inputFieldStyle.getPropertyView()}
          </Section>
          <Section name={sectionNames.childrenInputFieldStyle}>
            {children.childrenInputFieldStyle.getPropertyView()}
          </Section>
        </>
      )}
  </>
);
};

export const baseSelectRefMethods = refMethods<BaseSelectRef>([
  focusMethod,
  blurMethod,
]);
