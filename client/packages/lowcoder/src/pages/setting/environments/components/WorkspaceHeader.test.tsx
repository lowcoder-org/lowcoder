import { render, screen } from "@testing-library/react";
import { stubMatchMedia } from "test/browser.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { componentTest, makeEnvironment, makeWorkspace } from "test/environments/environments.test.helpers";
import WorkspaceHeader from "./WorkspaceHeader";

const NOT_MANAGED_TIP = "Workspace must be managed before it can be deployed";
const MANAGED_TIP = "Deploy this workspace to another environment";
// noon in the local time zone of the test run: the component formats in the local zone, so it is the 15th everywhere
const CREATION_DATE = new Date(2024, 0, 15, 12).getTime();

const renderHeader = (workspace = makeWorkspace(), props: Partial<React.ComponentProps<typeof WorkspaceHeader>> = {}) =>
  render(
    <WorkspaceHeader
      workspace={workspace}
      environment={makeEnvironment({ environmentName: "Staging" })}
      isToggling={false}
      onToggleManagedStatus={jest.fn().mockResolvedValue(undefined)}
      onDeploy={jest.fn()}
      {...props}
    />
  );

describe("WorkspaceHeader", () => {
  // antd's grid asks the window for media queries, which jsdom lacks
  beforeEach(() => stubMatchMedia(false));

  componentTest("shows the workspace name, id, environment and the formatted creation date", () => {
    renderHeader(makeWorkspace({ name: "Sales", id: "ws-42", creationDate: CREATION_DATE }));

    expect(screen.getByRole("heading", { name: "Sales" })).toBeInTheDocument();
    expect(screen.getByText("ID: ws-42")).toBeInTheDocument();
    expect(screen.getByText("Staging")).toBeInTheDocument();
    expect(screen.getByText("Jan 15, 2024")).toBeInTheDocument();
  });

  componentTest("a workspace without a creation date shows N/A", () => {
    renderHeader(makeWorkspace({ creationDate: undefined }));

    expect(screen.getByText("N/A")).toBeInTheDocument();
  });

  componentTest("the avatar shows the upper-cased first letter of the name", () => {
    renderHeader(makeWorkspace({ name: "sales" }));

    expect(screen.getByText("S", { selector: ".ant-avatar-string" })).toBeInTheDocument();
  });

  componentTest("an unmanaged workspace is tagged Unmanaged, its switch is off and Deploy is disabled", () => {
    renderHeader(makeWorkspace({ managed: false }));

    expect(screen.getByText("Unmanaged")).toBeInTheDocument();
    expect(screen.getByRole("switch")).not.toBeChecked();
    expect(screen.getByRole("button", { name: /Deploy/ })).toBeDisabled();
  });

  componentTest("a managed workspace is tagged Managed, its switch is on and Deploy is enabled", () => {
    renderHeader(makeWorkspace({ managed: true }));

    expect(screen.getByRole("switch")).toBeChecked();
    expect(screen.getByRole("button", { name: /Deploy/ })).toBeEnabled();
    // the tag; the label of the switch reads "Managed:"
    expect(screen.getByText("Managed")).toBeInTheDocument();
  });

  componentTest("a workspace without a managed flag counts as unmanaged", () => {
    renderHeader(makeWorkspace({ managed: undefined }));

    expect(screen.getByRole("switch")).not.toBeChecked();
  });

  componentTest("hovering the enabled Deploy button explains what it does", async () => {
    const user = setupUser();
    renderHeader(makeWorkspace({ managed: true }));

    await user.hover(screen.getByRole("button", { name: /Deploy/ }));

    expect(await screen.findByText(MANAGED_TIP)).toBeInTheDocument();
    expect(screen.queryByText(NOT_MANAGED_TIP)).not.toBeInTheDocument();
  });

  componentTest("switching on asks for managed=true, switching off asks for managed=false", async () => {
    const user = setupUser();
    const onToggleManagedStatus = jest.fn().mockResolvedValue(undefined);
    const { rerender } = renderHeader(makeWorkspace({ managed: false }), { onToggleManagedStatus });

    await user.click(screen.getByRole("switch"));
    // antd's Switch passes the event as a second argument: only the flag is of interest
    expect(onToggleManagedStatus.mock.calls.map((call) => call[0])).toEqual([true]);

    rerender(
      <WorkspaceHeader
        workspace={makeWorkspace({ managed: true })}
        environment={makeEnvironment()}
        isToggling={false}
        onToggleManagedStatus={onToggleManagedStatus}
        onDeploy={jest.fn()}
      />
    );
    await user.click(screen.getByRole("switch"));

    expect(onToggleManagedStatus.mock.calls.map((call) => call[0])).toEqual([true, false]);
  });

  componentTest("while toggling the switch shows its loading state", () => {
    const { container } = renderHeader(makeWorkspace(), { isToggling: true });

    expect(container.querySelector(".ant-switch-loading")).toBeInTheDocument();
  });

  componentTest("Deploy calls onDeploy", async () => {
    const user = setupUser();
    const onDeploy = jest.fn();
    renderHeader(makeWorkspace({ managed: true }), { onDeploy });

    await user.click(screen.getByRole("button", { name: /Deploy/ }));

    expect(onDeploy).toHaveBeenCalledTimes(1);
  });
});
