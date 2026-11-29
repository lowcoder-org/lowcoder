import "@testing-library/jest-dom";
import { fireEvent, render, screen } from "@testing-library/react";
import React from "react";
import { changeChildAction } from "lowcoder-core";
// loaded first, as the application does: the comp modules import each other in a cycle
import "./queryComp";
import { ChangeSetFieldInput, InputChangeSet } from "./inputChangeSet";

/** The field name input of a change set: it shows the value it is given now, and typing changes that row's column. */
const input = () => screen.getByPlaceholderText("field") as HTMLInputElement;

describe("ChangeSetFieldInput", () => {
  test("shows the new value when the same input is given another query's field", () => {
    const { rerender } = render(<ChangeSetFieldInput value="field_A" onChange={jest.fn()} />);
    const first = input();
    expect(first).toHaveValue("field_A");

    rerender(<ChangeSetFieldInput value="field_B" onChange={jest.fn()} />);

    expect(input()).toBe(first);
    expect(input()).toHaveValue("field_B");
  });

  test("switching queries right after typing keeps each query's edit and field apart", () => {
    const onChangeA = jest.fn();
    const onChangeB = jest.fn();
    const { rerender } = render(<ChangeSetFieldInput value="field_A" onChange={onChangeA} />);

    fireEvent.change(input(), { target: { value: "field_A_x" } });
    rerender(<ChangeSetFieldInput value="field_B" onChange={onChangeB} />);

    expect(input()).toHaveValue("field_B");
    expect(onChangeA).toHaveBeenCalledWith("field_A_x");
    expect(onChangeB).not.toHaveBeenCalled();
  });

  test("hands the typed text to onChange at once", () => {
    const onChange = jest.fn();
    render(<ChangeSetFieldInput value="field_B" onChange={onChange} />);

    fireEvent.change(input(), { target: { value: "field_B_x" } });

    // no delay: a delayed change could reach the query that is selected by then
    expect(onChange).toHaveBeenCalledWith("field_B_x");
  });
});

describe("InputChangeSet", () => {
  test("typing in a row's field changes the column of that row only", () => {
    const dispatch = jest.fn();
    const comp = new InputChangeSet({
      dispatch,
      value: { compType: "KEY_VALUE_PAIRS", comp: [{ column: "first", value: "1" }, { column: "second", value: "2" }] },
    });
    const rows = Object.values((comp.children.comp as any).children) as any[];
    // the row's property view holds the value's code editor too, so only the field input is rendered
    const field = findElement(rows[1].propertyView(), ChangeSetFieldInput);
    expect(field.props.value).toBe("second");

    field.props.onChange("second_x");

    expect(dispatch).toHaveBeenCalledTimes(1);
    const action = dispatch.mock.calls[0][0];
    console.log("[inputChangeSet] dispatched", action.type, action.path);
    const expected = changeChildAction("column", "second_x", true);
    expect(action.path.slice(-expected.path.length)).toEqual(expected.path);
    expect(action.path).toContain("1");
    expect(action.value).toBe("second_x");
  });
});

/** The first element of `type` in a tree of React elements. */
function findElement(node: React.ReactNode, type: React.ElementType): React.ReactElement<any> {
  const pending: React.ReactNode[] = [node];
  while (pending.length > 0) {
    const next = pending.shift();
    if (Array.isArray(next)) {
      pending.push(...next);
    } else if (React.isValidElement<{ children?: React.ReactNode }>(next)) {
      if (next.type === type) {
        return next;
      }
      pending.push(next.props.children);
    }
  }
  throw new Error("no element of the type in the tree");
}
