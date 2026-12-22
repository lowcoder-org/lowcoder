import { fireEvent, render } from "@testing-library/react";
import { useContext } from "react";
import { TableRowView } from "./TableRow";
import { TableRowContext } from "./tableContext";

function State() {
  const { hover, selected } = useContext(TableRowContext);
  return <td data-testid="state">{`${hover}/${selected}`}</td>;
}

const renderRow = () =>
  render(
    <table>
      <tbody>
        <TableRowView data-testid="row">
          <State />
        </TableRowView>
      </tbody>
    </table>
  );

describe("TableRowView", () => {
  test("starts neither hovered nor selected, and is not in the tab order", () => {
    const view = renderRow();
    expect(view.getByTestId("state").textContent).toBe("false/false");
    expect(view.getByTestId("row").tabIndex).toBe(-1);
  });

  test("tells its cells about the hover, and forgets it when the pointer leaves", () => {
    const view = renderRow();
    fireEvent.mouseEnter(view.getByTestId("row"));
    expect(view.getByTestId("state").textContent).toBe("true/false");
    fireEvent.mouseLeave(view.getByTestId("row"));
    expect(view.getByTestId("state").textContent).toBe("false/false");
  });

  test("tells its cells about the focus, and forgets it on blur", () => {
    const view = renderRow();
    fireEvent.focus(view.getByTestId("row"));
    expect(view.getByTestId("state").textContent).toBe("false/true");
    fireEvent.blur(view.getByTestId("row"));
    expect(view.getByTestId("state").textContent).toBe("false/false");
  });

  test("hands its ref to the row element", () => {
    const ref = { current: null as HTMLTableRowElement | null };
    render(
      <table>
        <tbody>
          <TableRowView ref={ref} />
        </tbody>
      </table>
    );
    expect(ref.current?.tagName).toBe("TR");
  });
});
