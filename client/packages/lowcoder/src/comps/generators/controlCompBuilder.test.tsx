import { render, screen } from "@testing-library/react";
import { controlItem } from "lowcoder-design";
import { StringControl } from "comps/controls/codeControl";
import { buildComp } from "test/compHarness.test.helpers";
import { ControlItemCompBuilder, ControlNodeCompBuilder } from "./controlCompBuilder";

const FILTER_TEXT = "my control";

describe("ControlItemCompBuilder", () => {
  it("refuses to build a comp without control item data", () => {
    const builder = new ControlItemCompBuilder({ text: StringControl }, (props) => props.text);
    expect(() => builder.build()).toThrow("miss data");
  });

  it("builds a comp whose property view is a control item that wraps the property view of the children", () => {
    const Comp = new ControlItemCompBuilder({ text: StringControl }, (props) => props.text)
      .setPropertyViewFn(() => <span>own property view</span>)
      .setControlItemData({ filterText: FILTER_TEXT })
      .build();
    const comp = buildComp(Comp, { text: "a" });

    const view = comp.getPropertyView() as any;

    expect(view.__control__).toBe(true);
    expect(view.key).toBe(FILTER_TEXT);
    render(<>{view}</>);
    expect(screen.getByText("own property view")).toBeInTheDocument();
  });

  it("still builds the view of the comp from its children", () => {
    const Comp = new ControlItemCompBuilder({ text: StringControl }, (props) => `view of ${props.text}`)
      .setPropertyViewFn(() => <span />)
      .setControlItemData({ filterText: FILTER_TEXT })
      .build();
    expect(buildComp(Comp, { text: "a" }).getView()).toBe("view of a");
  });
});

describe("ControlNodeCompBuilder", () => {
  it("returns what the property view function returns, called with the children and the dispatch of the comp", () => {
    const seen: Array<{ children: unknown; dispatch: unknown }> = [];
    const node = controlItem({ filterText: FILTER_TEXT }, <span>node content</span>);
    const Comp = new ControlNodeCompBuilder({ text: StringControl }, (props) => props.text)
      .setPropertyViewFn((children, dispatch) => {
        seen.push({ children, dispatch });
        return node;
      })
      .build();
    const comp = buildComp(Comp, { text: "a" });

    expect(comp.getPropertyView()).toBe(node);

    expect(seen).toHaveLength(1);
    expect(seen[0].children).toBe(comp.children);
    expect(seen[0].dispatch).toBe(comp.dispatch);
  });

  it("returns nothing when no property view function was set", () => {
    const Comp = new ControlNodeCompBuilder({ text: StringControl }, (props) => props.text).build();
    expect(buildComp(Comp, { text: "a" }).getPropertyView()).toBeUndefined();
  });
});
