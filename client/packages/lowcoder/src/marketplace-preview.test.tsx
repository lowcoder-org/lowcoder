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

const UNAVAILABLE_NPM = "External components are unavailable in layout previews";

describe("marketplace capture entry with a payload", () => {
  // The entry renders once, when it is imported, and the shared teardown undoes the page after the test: one test follows the
  // whole capture, and each step below is one behaviour of the entry.
  appShellTest("fetches the payload, stores the application, loads the font and renders the capture canvas", async () => {
    const { loaders } = require("comps/comps/remoteComp/loaders") as { loaders: { npm: (info: any) => Promise<any> } };
    const originalNpm = jest.fn(async (info: unknown) => info);
    const previousNpm = loaders.npm;
    loaders.npm = originalNpm;
    registerRestorer(() => {
      loaders.npm = previousNpm;
    });
    const { getGlobalSettings } = require("comps/utils/globalSettings");
    const { reduxStore } = require("redux/store/store");
    const dispatchSpy = jest.spyOn(reduxStore, "dispatch");
    registerRestorer(() => dispatchSpy.mockRestore());
    const { root, fetchMock } = prepareCapturePage({ ok: true, body: CAPTURE_VIEW });

    require("marketplace-preview");
    const canvas = await waitFor(
      () => {
        const node = root.querySelector("#marketplace-canvas") as HTMLElement;
        expect(node).not.toBeNull();
        return node;
      },
      { timeout: 15000 }
    );

    // step 1: the payload is fetched without credentials
    expect(fetchMock).toHaveBeenCalledWith(PAYLOAD_URL, { credentials: "omit" });
    // step 2: the application is put into the global settings and the store
    expect(getGlobalSettings()).toMatchObject({ applicationId: CAPTURE_APP_ID, isViewMode: true, orgCommonSettings: ORG_SETTINGS });
    const published = dispatchSpy.mock.calls.map(([a]: any[]) => a).find((a: any) => a.type === "FETCH_APP_PUBLISH_DETAIL_SUCCESS");
    expect(published).toEqual({ type: "FETCH_APP_PUBLISH_DETAIL_SUCCESS", payload: CAPTURE_VIEW });
    expect(root.hasAttribute(CAPTURE_ERROR_ATTRIBUTE)).toBe(false);
    // step 3: the Ubuntu font is added to the page
    const style = Array.from(document.head.querySelectorAll("style")).find((s) => s.textContent?.includes("font-family:Ubuntu"));
    expect(style?.textContent).toContain("@font-face");
    // step 4: the canvas has the fixed capture size and reports when the grid of the lazily loaded canvas exists
    expect(canvas.style.width).toBe("1280px");
    expect(canvas.style.height).toBe("800px");
    await waitFor(() => expect(canvas.getAttribute(CAPTURE_READY_ATTRIBUTE)).toBe("true"), { timeout: 10000 });
    expect(canvas.querySelector(".react-grid-layout")).not.toBeNull();
    await waitFor(() =>
      expect(Array.from(canvas.querySelectorAll("input")).some((i) => (i as HTMLInputElement).value === INPUT_COMP_VALUE)).toBe(true)
    );
    // step 5: only the lowcoder-comps package may be loaded, without an application scope
    await expect(loaders.npm({ packageName: "some-other-pkg", appId: "a" })).rejects.toThrow(UNAVAILABLE_NPM);
    expect(originalNpm).not.toHaveBeenCalled();
    await expect(loaders.npm({ packageName: "lowcoder-comps", appId: "a", version: "1.0.0" })).resolves.toEqual({
      packageName: "lowcoder-comps",
      appId: "none",
      version: "1.0.0",
    });
    expect(originalNpm).toHaveBeenCalledTimes(1);
  });
});
