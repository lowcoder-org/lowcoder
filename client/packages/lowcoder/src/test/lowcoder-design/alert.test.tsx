import { render, screen } from "@testing-library/react";
import { Alert } from "lowcoder-design/src/components/alert";

describe("[Alert]", () => {
  it.each(["success", "info", "warning", "error"] as const)("shows its label with the %s look and an icon", (type) => {
    const { container } = render(<Alert label="the message" type={type} />);
    expect(screen.getByText("the message")).toBeInTheDocument();
    expect(container.querySelector(`.ant-alert-${type}`)).not.toBeNull();
    expect(container.querySelector(".ant-alert-icon")).not.toBeNull();
  });

  it("passes other alert props through", () => {
    render(<Alert label="the message" type="info" description="more detail" />);
    expect(screen.getByText("more detail")).toBeInTheDocument();
  });
});
