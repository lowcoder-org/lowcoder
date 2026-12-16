import { render, screen } from "@testing-library/react";
import { useState } from "react";
import {
  Switch,
  SwitchJsIcon,
  SwitchWrapper,
  TacoSwitch,
} from "lowcoder-design/src/components/Switch";
import { setupUser } from "test/user.test.helpers";

describe("[Switch]", () => {
  it("shows the value and asks for the opposite on click", async () => {
    const user = setupUser();
    const onChange = jest.fn();
    const { rerender } = render(<Switch value={false} onChange={onChange} />);
    const box = screen.getByRole("checkbox");
    expect(box).not.toBeChecked();
    await user.click(box);
    expect(onChange).toHaveBeenLastCalledWith(true);
    rerender(<Switch value onChange={onChange} />);
    expect(box).toBeChecked();
    await user.click(box);
    expect(onChange).toHaveBeenLastCalledWith(false);
  });

  it("stays controlled: it does not flip until the owner passes the new value", async () => {
    const user = setupUser();
    render(<Switch value={false} onChange={jest.fn()} />);
    await user.click(screen.getByRole("checkbox"));
    expect(screen.getByRole("checkbox")).not.toBeChecked();
  });

  it("does not report a click while disabled", async () => {
    const user = setupUser();
    const onChange = jest.fn();
    render(<Switch value={false} onChange={onChange} disabled />);
    await user.click(screen.getByRole("checkbox"));
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByRole("checkbox")).toBeDisabled();
  });

  it("passes other input attributes through", () => {
    render(<Switch value={false} onChange={jest.fn()} aria-label="dark mode" />);
    expect(screen.getByRole("checkbox", { name: "dark mode" })).toBeInTheDocument();
  });
});

describe("[SwitchJsIcon]", () => {
  it("shows the coloured icon when checked and the grey one when not, and toggles on click", async () => {
    const user = setupUser();
    const onChange = jest.fn();
    const { rerender } = render(<SwitchJsIcon checked={false} onChange={onChange} />);
    expect(screen.getByText("icon-Js-Gray.svg")).toBeInTheDocument();
    await user.click(screen.getByText("icon-Js-Gray.svg"));
    expect(onChange).toHaveBeenLastCalledWith(true);
    rerender(<SwitchJsIcon checked onChange={onChange} />);
    expect(screen.getByText("icon-Js-colors.svg")).toBeInTheDocument();
    await user.click(screen.getByText("icon-Js-colors.svg"));
    expect(onChange).toHaveBeenLastCalledWith(false);
  });
});

describe("[SwitchWrapper]", () => {
  it("renders children, the label and the last node, and the tooltip on hover", async () => {
    const user = setupUser();
    render(
      <SwitchWrapper label="Visible" tooltip="whether it shows" lastNode={<i>last</i>} placement="bottom">
        <input type="checkbox" aria-label="inner" />
      </SwitchWrapper>
    );
    expect(screen.getByRole("checkbox", { name: "inner" })).toBeInTheDocument();
    expect(screen.getByText("last")).toBeInTheDocument();
    await user.hover(screen.getByText("Visible"));
    expect(await screen.findByText("whether it shows")).toBeInTheDocument();
  });

  it("renders without a label", () => {
    render(
      <SwitchWrapper>
        <input type="checkbox" aria-label="inner" />
      </SwitchWrapper>
    );
    expect(screen.getByRole("checkbox", { name: "inner" })).toBeInTheDocument();
  });
});

describe("[TacoSwitch]", () => {
  it("labels the switch and reports the new state", async () => {
    const user = setupUser();
    function Host() {
      const [checked, setChecked] = useState(false);
      return <TacoSwitch label="Enabled" checked={checked} onChange={setChecked} />;
    }
    render(<Host />);
    expect(screen.getByText("Enabled")).toBeInTheDocument();
    await user.click(screen.getByRole("checkbox"));
    expect(screen.getByRole("checkbox")).toBeChecked();
    await user.click(screen.getByRole("checkbox"));
    expect(screen.getByRole("checkbox")).not.toBeChecked();
  });

  it("tolerates a missing onChange and respects disabled", async () => {
    const user = setupUser();
    render(<TacoSwitch label="Enabled" checked={false} />);
    await user.click(screen.getByRole("checkbox"));
    expect(screen.getByRole("checkbox")).not.toBeChecked();
    expect(screen.getByRole("checkbox")).not.toBeDisabled();
  });

  it("does not report while disabled", async () => {
    const user = setupUser();
    const onChange = jest.fn();
    render(<TacoSwitch label="Enabled" checked={false} onChange={onChange} disabled />);
    await user.click(screen.getByRole("checkbox"));
    expect(onChange).not.toHaveBeenCalled();
  });
});
