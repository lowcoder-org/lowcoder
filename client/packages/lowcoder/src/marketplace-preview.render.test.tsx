import { waitFor } from "@testing-library/react";
import { stubElementSizes, stubMatchMedia } from "test/browser.test.helpers";
import { registerRestorer } from "test/teardown.test.helpers";
import { appShellTest } from "test/appShell/appShell.test.helpers";
import {
  CAPTURE_APP_ID, CAPTURE_ERROR_ATTRIBUTE, CAPTURE_READY_ATTRIBUTE, CAPTURE_VIEW, ORG_SETTINGS, PAYLOAD_URL, prepareCapturePage,
} from "test/appShell/marketplacePreview.test.helpers";
import { INPUT_COMP_VALUE } from "test/appShell/appView.test.helpers";

// `marketplace-preview.tsx` is a page entry that renders when it is imported: this file has one scenario, in its own module registry.
jest.mock("virtual:globals", () => ({}), { virtual: true });
jest.mock("redux/store/store", () => require("test/pageHarness.test.helpers").createSingletonStoreModule());

beforeEach(() => {
  stubMatchMedia(false);
  stubElementSizes();
});

describe("marketplace capture entry with an application that cannot be rendered", () => {
  appShellTest("shows an error marker instead of the canvas", async () => {
    const consoleError = jest.spyOn(console, "error").mockImplementation(() => undefined);
    registerRestorer(() => consoleError.mockRestore());
    // the application info is readable for the settings, then throws while the capture component renders its context value
    const applicationInfoView = {
      applicationId: CAPTURE_APP_ID,
      get applicationType(): number {
        throw new Error("application type unreadable");
      },
    };
    const { root } = prepareCapturePage({ ok: true, body: { ...CAPTURE_VIEW, applicationInfoView } });

    require("marketplace-preview");

    await waitFor(() => expect(root.querySelector(`[${CAPTURE_ERROR_ATTRIBUTE}="true"]`)).not.toBeNull(), { timeout: 15000 });
    expect(root.querySelector("#marketplace-canvas")).toBeNull();
  });
});
