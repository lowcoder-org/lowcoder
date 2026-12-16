import { render, screen } from "@testing-library/react";
import { trans } from "i18n";
import { setupUser } from "test/user.test.helpers";
import { componentTest, spyHistoryPush } from "test/environments/environments.test.helpers";
import ErrorComponent from "./ErrorComponent";

const RETURN_PATH = "/setting/environments";

describe("ErrorComponent", () => {
  componentTest("shows the message, the not-found hint and the return button", () => {
    render(<ErrorComponent errorMessage="Workspace not found" returnPath={RETURN_PATH} returnLabel="Back to list" />);

    expect(screen.getByRole("heading", { name: "Workspace not found" })).toBeInTheDocument();
    expect(screen.getByText(trans("environments.error_itemNotFound"))).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Back to list/ })).toBeInTheDocument();
  });

  componentTest("the button navigates to the return path", async () => {
    const push = spyHistoryPush();
    const user = setupUser();
    render(<ErrorComponent errorMessage="x" returnPath={RETURN_PATH} returnLabel="Back to list" />);

    await user.click(screen.getByRole("button", { name: /Back to list/ }));

    expect(push).toHaveBeenCalledTimes(1);
    expect(push).toHaveBeenCalledWith(RETURN_PATH);
  });
});
