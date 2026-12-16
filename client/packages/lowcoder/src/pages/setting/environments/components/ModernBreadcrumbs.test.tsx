import { render, screen } from "@testing-library/react";
import { setupUser } from "test/user.test.helpers";
import { componentTest } from "test/environments/environments.test.helpers";
import ModernBreadcrumbs from "./ModernBreadcrumbs";

describe("ModernBreadcrumbs", () => {
  componentTest("shows every item title in order", () => {
    render(
      <ModernBreadcrumbs
        items={[
          { key: "environments", title: "Environments" },
          { key: "environment", title: "Staging" },
          { key: "workspace", title: "Sales" },
        ]}
      />
    );

    expect(screen.getAllByRole("listitem").map((item) => item.textContent).filter((text) => text)).toEqual(["Environments", "Staging", "Sales"]);
  });

  componentTest("clicking an item calls only its own handler", async () => {
    const user = setupUser();
    const onEnvironments = jest.fn();
    const onEnvironment = jest.fn();
    render(
      <ModernBreadcrumbs
        items={[
          { key: "environments", title: "Environments", onClick: onEnvironments },
          { key: "environment", title: "Staging", onClick: onEnvironment },
        ]}
      />
    );

    await user.click(screen.getByText("Environments"));

    expect(onEnvironments).toHaveBeenCalledTimes(1);
    expect(onEnvironment).not.toHaveBeenCalled();
  });

  componentTest("an item without a handler can be clicked without error", async () => {
    const user = setupUser();
    render(<ModernBreadcrumbs items={[{ key: "current", title: "Current" }]} />);

    await user.click(screen.getByText("Current"));

    expect(screen.getByText("Current")).toBeInTheDocument();
  });

  componentTest("without items it renders an empty breadcrumb", () => {
    const { container } = render(<ModernBreadcrumbs />);

    expect(container.querySelector("nav")).toBeInTheDocument();
    expect(container.querySelectorAll("li:not(.ant-breadcrumb-separator)")).toHaveLength(0);
  });

  componentTest("other breadcrumb props such as className reach the breadcrumb", () => {
    const { container } = render(<ModernBreadcrumbs className="extra" items={[{ key: "a", title: "A" }]} />);

    expect(container.querySelector("nav")).toHaveClass("extra");
  });
});
