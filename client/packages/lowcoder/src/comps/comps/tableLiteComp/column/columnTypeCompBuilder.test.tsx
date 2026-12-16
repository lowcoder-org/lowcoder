import { render, screen } from "@testing-library/react";
import { StringControl } from "comps/controls/codeControl";
import { evalAndReduce } from "comps/utils";
import { ColumnTypeCompBuilder } from "./columnTypeCompBuilder";

const childrenMap = { text: StringControl };
const builder = () =>
  new ColumnTypeCompBuilder(
    childrenMap,
    (props) => <span data-testid="cell">{`${props.text}|${(props as any).tableSize ?? "-"}`}</span>,
    (nodeValue) => nodeValue.text.value.toUpperCase(),
    (props) => props.text
  );
const propertyView = () => <></>;

describe("building a column type", () => {
  test("needs a property view", () => {
    expect(() => builder().build()).toThrow("need property view fn");
  });

  test("the edit view and the style view are accepted, and the builder stays chainable", () => {
    const b = builder();
    expect(b.setEditViewFn(() => <></>)).toBe(b);
    expect(b.setStylePropertyViewFn(propertyView)).toBe(b);
    expect(b.setPropertyViewFn(propertyView)).toBe(b);
    expect(() => b.build()).not.toThrow();
  });

  test("the builder does not change the children it was given", () => {
    const children: any = { text: StringControl };
    new ColumnTypeCompBuilder(children, () => null, () => "").setPropertyViewFn(propertyView).build();
    expect(Object.keys(children)).toEqual(["text"]);
  });
});

describe("a column type built with it", () => {
  const Comp = builder().setPropertyViewFn(propertyView).build();
  const make = (text: string) => evalAndReduce(new Comp({ value: { text } } as any)) as any;

  test("draws what the view function returns, with the settings the table gives the cell", () => {
    const comp = make("abc");
    render(<>{comp.getView()({ tableSize: "small" })}</>);
    expect(screen.getByTestId("cell").textContent).toBe("abc|small");
  });

  test("a cell without table settings draws with the column settings only", () => {
    render(<>{make("abc").getView()({})}</>);
    expect(screen.getByTestId("cell").textContent).toBe("abc|-");
  });

  test("the display value is what the display function makes of the evaluated children", () => {
    expect(make("abc").getDisplayValue()).toBe("ABC");
  });

  test("a comp that has not been evaluated has no display value", () => {
    expect(new Comp({ value: { text: "abc" } } as any).getDisplayValue()).toBeNull();
  });

  test("the display value follows a change of the text", () => {
    let comp = make("abc");
    comp = evalAndReduce(comp.reduce(comp.changeChildAction("text", "xyz")));
    expect(comp.getDisplayValue()).toBe("XYZ");
  });

  // `componentWillUnmount` has no caller (a comp is not a React component), and its cleanup acts on the instance the
  // constructor ran for, not on the evaluated copy: the evaluated comp keeps its display value
  test("going away runs the cleanup work of the comp once, and the evaluated comp keeps working", () => {
    const comp = make("abc");
    const work = jest.fn();
    comp.cleanupFunctions.push(work);
    comp.componentWillUnmount();
    comp.componentWillUnmount();
    expect(work).toHaveBeenCalledTimes(1);
    expect(comp.getDisplayValue()).toBe("ABC");
    expect(render(<>{comp.getView()({})}</>).getByTestId("cell").textContent).toBe("abc|-");
  });

  test("the builder runs the cleanup work registered with it once, and forgets it", () => {
    const b = builder().setPropertyViewFn(propertyView);
    const work = jest.fn();
    (b as any).cleanupFunctions.push(work);
    b.cleanup();
    b.cleanup();
    expect(work).toHaveBeenCalledTimes(1);
  });
});

describe("the cell view of a type with options and icons", () => {
  const WithOptions = new ColumnTypeCompBuilder(
    { text: StringControl },
    (props: any) => (
      <span data-testid="cell">
        {[
          props.text,
          props.options?.map((o: any) => `${o.label}:${o.prefixIcon}:${o.suffixIcon}`).join(),
          props.avatars?.map((a: any) => `${a.label}:${a.AvatarIcon}`).join(),
          props.prefixIcon,
          props.suffixIcon,
          props.iconTrue,
          props.iconFalse,
          props.iconNull,
        ].join("|")}
      </span>
    ),
    () => ""
  )
    .setPropertyViewFn(propertyView)
    .build();

  test("is drawn when the table passes options, avatars and icons in the cell settings", () => {
    const comp = evalAndReduce(new WithOptions({ value: { text: "abc" } } as any)) as any;
    const settings = {
      options: [{ label: "a", prefixIcon: "x", suffixIcon: "y" }],
      avatars: [{ label: "b", AvatarIcon: "z" }],
      prefixIcon: "p",
      suffixIcon: "s",
      iconTrue: "t",
      iconFalse: "f",
      iconNull: "n",
      tagColors: [],
    };
    render(<>{comp.getView()(settings)}</>);
    expect(screen.getByTestId("cell").textContent).toBe("abc|a:x:y|b:z|p|s|t|f|n");
  });
});
