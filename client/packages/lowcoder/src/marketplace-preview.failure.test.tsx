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

describe("marketplace capture entry without a payload", () => {
  appShellTest("marks the page as failed when the payload is not available", async () => {
    const { root } = prepareCapturePage({ ok: false });

    require("marketplace-preview");

    await waitFor(() => expect(root.getAttribute(CAPTURE_ERROR_ATTRIBUTE)).toBe("true"));
    expect(root.querySelector("#marketplace-canvas")).toBeNull();
  });
});
