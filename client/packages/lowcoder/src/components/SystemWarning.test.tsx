import { screen } from "@testing-library/react";
import { renderPage } from "test/pageHarness.test.helpers";
import { SystemWarning } from "./SystemWarning";

const WARNING_TEXT = "Scheduled maintenance at midnight";

describe("[SystemWarning]", () => {
  it("shows the warning of the system config", () => {
    renderPage(<SystemWarning />, {
      preloadedState: { ui: { config: { systemConfig: { warning: WARNING_TEXT } } } } as any,
    });
    expect(screen.getByText(WARNING_TEXT)).toBeInTheDocument();
  });

  it("renders nothing when the system config has no warning", () => {
    const { container } = renderPage(<SystemWarning />, {
      preloadedState: { ui: { config: { systemConfig: { warning: "" } } } } as any,
    });
    expect(container).toBeEmptyDOMElement();
  });

  it("renders nothing while the system config is not loaded", () => {
    const { container, store } = renderPage(<SystemWarning />);
    expect(store.getState().ui.config.systemConfig).toBeUndefined();
    expect(container).toBeEmptyDOMElement();
  });
});
