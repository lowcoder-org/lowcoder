import { ControlPropertyViewWrapper, Input, KeyValueList } from "lowcoder-design";
import { ControlParams } from "../controls/controlParams";
import { ParamsJsonControl } from "../controls/paramsControl";
import { valueComp, withDefault, withType } from "../generators";
import { list } from "../generators/list";
import { buildQueryCommand } from "./queryCompUtils";
import { ChangeSetTypeDropdown } from "./sqlQuery/changeSetComp";

/**
 * The field name of one change-set row. React keeps the same input when the query panel switches between queries, so it
 * follows the value it is given (an initial value alone would leave the previous query's field in it) and hands every
 * change on at once: the design system's input otherwise delays changes, and for a moment ignores a new value.
 */
export function ChangeSetFieldInput({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return <Input value={value} debounce={0} allowClear autoComplete="off" placeholder={"field"} onChange={(e) => onChange(e.target.value)} />;
}

const SingleField = class extends buildQueryCommand({
  column: valueComp<string>(""),
  value: ParamsJsonControl,
}) {
  propertyView() {
    return (
      <div style={{ display: "flex", flexGrow: 1, gap: "8px" }}>
        <div style={{ width: "184px", flexGrow: 1 }}>
          <ChangeSetFieldInput
            value={this.children.column.getView()}
            onChange={(column) => this.dispatch(this.changeChildAction("column", column))}
          />
        </div>
        <div style={{ width: "232px", flexGrow: 1 }}>
          {this.children.value.propertyView({ placeholder: "value", indentWithTab: false })}
        </div>
      </div>
    );
  }
};
const Record = class extends list(SingleField) {
  override getView(): any {
    return super.getView().reduce((result: Record<string, Function>, cur) => {
      return {
        ...result,
        ...cur.children.value.getView(),
      };
    }, {});
  }

  propertyView(params: ControlParams) {
    return (
      <ControlPropertyViewWrapper {...params}>
        <KeyValueList
          list={super.getView().map((child) => child.propertyView())}
          onAdd={() => this.dispatch(this.pushAction({}))}
          onDelete={(item, index) => this.dispatch(this.deleteAction(index))}
        />
      </ControlPropertyViewWrapper>
    );
  }
};

export const InputChangeSet = class extends withType(
  {
    KEY_VALUE_PAIRS: withDefault(Record, [{ column: "", value: "" }]),
    OBJECT: ParamsJsonControl,
  },
  "KEY_VALUE_PAIRS"
) {
  propertyView(params: ControlParams & { label: string }) {
    return (
      <>
        <ChangeSetTypeDropdown
          label={params.label}
          value={this.children.compType.getView()}
          comp={this}
        />
        {this.children.comp.propertyView({
          styleName: "medium" as const,
          placeholder: `{{ form.data }}`,
          label: " ",
          placement: "bottom" as const,
        })}
      </>
    );
  }
};
