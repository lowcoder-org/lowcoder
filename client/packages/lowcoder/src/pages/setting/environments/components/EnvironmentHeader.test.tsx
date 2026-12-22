import { render, screen } from "@testing-library/react";
import { trans } from "i18n";
import { setupUser } from "test/user.test.helpers";
import { stubMatchMedia } from "test/browser.test.helpers";
import { componentTest, makeEnvironment } from "test/environments/environments.test.helpers";
import EnvironmentHeader from "./EnvironmentHeader";

describe("EnvironmentHeader", () => {
  // antd's grid asks the window for media queries, which jsdom lacks
  beforeEach(() => stubMatchMedia(false));

  componentTest("shows name, id and stage of the environment", () => {
    render(<EnvironmentHeader environment={makeEnvironment({ environmentName: "Staging", environmentId: "env-9", environmentType: "PROD" })} onEditClick={jest.fn()} />);

    expect(screen.getByRole("heading", { name: "Staging" })).toBeInTheDocument();
    expect(screen.getByText(`${trans("environments.id")}: env-9`)).toBeInTheDocument();
    expect(screen.getByText("PROD")).toBeInTheDocument();
  });

  componentTest("an environment without a name shows the translated placeholder", () => {
    render(<EnvironmentHeader environment={makeEnvironment({ environmentName: undefined })} onEditClick={jest.fn()} />);

    expect(screen.getByRole("heading", { name: trans("environments.unnamedEnvironment") })).toBeInTheDocument();
  });

  componentTest("the master tag appears only for a master environment", () => {
    const { rerender } = render(<EnvironmentHeader environment={makeEnvironment({ isMaster: false })} onEditClick={jest.fn()} />);
    expect(screen.queryByText(trans("environments.master"))).not.toBeInTheDocument();

    rerender(<EnvironmentHeader environment={makeEnvironment({ isMaster: true })} onEditClick={jest.fn()} />);

    expect(screen.getByText(trans("environments.master"))).toBeInTheDocument();
  });

  componentTest("the unlicensed tag appears only when the license is explicitly false", () => {
    const { rerender } = render(<EnvironmentHeader environment={makeEnvironment({ isLicensed: undefined })} onEditClick={jest.fn()} />);
    expect(screen.queryByText(trans("environments.detail_unlicensed"))).not.toBeInTheDocument();

    rerender(<EnvironmentHeader environment={makeEnvironment({ isLicensed: true })} onEditClick={jest.fn()} />);
    expect(screen.queryByText(trans("environments.detail_unlicensed"))).not.toBeInTheDocument();

    rerender(<EnvironmentHeader environment={makeEnvironment({ isLicensed: false })} onEditClick={jest.fn()} />);

    expect(screen.getByText(trans("environments.detail_unlicensed"))).toBeInTheDocument();
  });

  componentTest("the edit button calls onEditClick", async () => {
    const user = setupUser();
    const onEditClick = jest.fn();
    render(<EnvironmentHeader environment={makeEnvironment()} onEditClick={onEditClick} />);

    await user.click(screen.getByRole("button", { name: new RegExp(trans("environments.unlicensed_editEnvironment")) }));

    expect(onEditClick).toHaveBeenCalledTimes(1);
  });
});
