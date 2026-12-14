import { changeChildAction } from "lowcoder-core";
import React from "react";
import { customSelectOptions } from "./customSelectOptions";
import { SelectUIView } from "./selectCompConstants";

type SingleSelectViewProps = Omit<React.ComponentProps<typeof SelectUIView>, "mode" | "extraOptions" | "onOpenChange" | "value"> & {
  value: string;
};

/**
 * The single select. Without "Allow Custom Tags" a value that is not an option is not shown. With it, such a value is kept,
 * a typed one can be chosen, and the typed text is forgotten when the list closes: antd clears its own search box then,
 * without reporting it, and the text would otherwise stay in the list.
 */
export function SingleSelectView({ value, ...props }: SingleSelectViewProps) {
  const { allowCustomTags } = props;
  const isOption = props.options.some((option) => option.value === value);
  // with custom tags a value need not be an option; an empty one still shows the placeholder
  const showsValue = isOption || (allowCustomTags && value !== "");

  return (
    <SelectUIView
      {...props}
      value={showsValue ? value : undefined}
      // typing is how a custom value is made
      showSearch={props.showSearch || allowCustomTags}
      extraOptions={customSelectOptions({ options: props.options, value, inputValue: props.inputValue, allowCustomTags })}
      onOpenChange={
        allowCustomTags
          ? (open) => {
              if (!open) {
                props.dispatch(changeChildAction("inputValue", "", false));
              }
            }
          : undefined
      }
    />
  );
}
