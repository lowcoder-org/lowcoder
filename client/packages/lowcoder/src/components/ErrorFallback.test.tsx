import { screen } from "@testing-library/react";
import { ALL_APPLICATIONS_URL } from "constants/routesURL";
import history from "util/history";
import { renderPage } from "test/pageHarness.test.helpers";
import { setupUser } from "test/user.test.helpers";
import ErrorFallback from "./ErrorFallback";
import { registerRestorer } from "test/teardown.test.helpers";

const DEFAULT_TEXT = "Something went wrong while displaying this webpage";
const BRANDED_TEXT = "Our apologies";
const BRANDED_IMAGE = "https://cdn.example.com/error.png";
const GLOBAL_BRANDING = (config_set: object) => ({ ui: { enterprise: { globalBranding: { config_set } } } }) as any;

describe("[ErrorFallback]", () => {
  it("shows the default text and an icon without branding", () => {
    const { container } = renderPage(<ErrorFallback />);
    expect(screen.getByRole("heading", { name: DEFAULT_TEXT })).toBeInTheDocument();
    expect(container.querySelector("img")).not.toBeInTheDocument();
    expect(container.querySelector(".anticon-exclamation-circle")).toBeInTheDocument();
  });

  it("prefers the message of the caller over the branding text", () => {
    renderPage(<ErrorFallback errorMessage="Boom" />, { preloadedState: GLOBAL_BRANDING({ errorPageText: BRANDED_TEXT }) });
    expect(screen.getByRole("heading", { name: "Boom" })).toBeInTheDocument();
  });

  it("uses the branding text when there is no message", () => {
    renderPage(<ErrorFallback />, { preloadedState: GLOBAL_BRANDING({ errorPageText: BRANDED_TEXT }) });
    expect(screen.getByRole("heading", { name: BRANDED_TEXT })).toBeInTheDocument();
  });

  it("shows the branded image instead of the icon", () => {
    const { container } = renderPage(<ErrorFallback />, { preloadedState: GLOBAL_BRANDING({ errorPageImage: BRANDED_IMAGE }) });
    expect(container.querySelector("img")).toHaveAttribute("src", BRANDED_IMAGE);
    expect(container.querySelector(".anticon-exclamation-circle")).not.toBeInTheDocument();
  });

  it("leads back to the application list", async () => {
    const push = jest.spyOn(history, "push").mockImplementation(() => {});
    registerRestorer(() => push.mockRestore());
    renderPage(<ErrorFallback />);
    await setupUser().click(screen.getByRole("button", { name: "Go to Apps" }));
    expect(push).toHaveBeenCalledWith(ALL_APPLICATIONS_URL);
  });
});
