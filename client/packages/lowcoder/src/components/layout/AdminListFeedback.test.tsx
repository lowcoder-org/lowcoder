import { render, screen } from "@testing-library/react";
import { setupUser } from "test/user.test.helpers";
import { AdminListError } from "./AdminListFeedback";

describe("[AdminListError]", () => {
  it("tells that the list could not be loaded and retries on request", async () => {
    const retry = jest.fn();
    render(<AdminListError retry={retry} />);
    expect(screen.getByRole("alert")).toHaveTextContent("We could not load this list. Please try again.");
    expect(retry).not.toHaveBeenCalled();
    await setupUser().click(screen.getByRole("button", { name: "Try again" }));
    expect(retry).toHaveBeenCalledTimes(1);
  });
});
