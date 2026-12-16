import { render, screen } from "@testing-library/react";
import { SelectedComps } from "lowcoder-design/src/components/selectedComps";
import { setupUser } from "test/user.test.helpers";

describe("[SelectedComps]", () => {
  it("shows how many components are selected and lists them", () => {
    render(<SelectedComps comps={["button1", "input2", "table3"]} onChange={jest.fn()} delete={jest.fn()} />);
    expect(screen.getByText("3 components are selected")).toBeInTheDocument();
    expect(screen.getByText("Click component to view its properties")).toBeInTheDocument();
    for (const name of ["button1", "input2", "table3"]) {
      expect(screen.getByRole("button", { name })).toBeInTheDocument();
    }
  });

  it("reports the name of the clicked component", async () => {
    const user = setupUser();
    const onChange = jest.fn();
    render(<SelectedComps comps={["button1", "input2"]} onChange={onChange} delete={jest.fn()} />);
    await user.click(screen.getByRole("button", { name: "input2" }));
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith("input2");
  });

  it("deletes the whole selection from the batch delete button", async () => {
    const user = setupUser();
    const del = jest.fn();
    render(<SelectedComps comps={["button1"]} onChange={jest.fn()} delete={del} />);
    await user.click(screen.getByRole("button", { name: "Batch delete" }));
    expect(del).toHaveBeenCalledTimes(1);
  });

  it("counts an empty selection", () => {
    render(<SelectedComps comps={[]} onChange={jest.fn()} delete={jest.fn()} />);
    expect(screen.getByText("0 components are selected")).toBeInTheDocument();
  });
});
