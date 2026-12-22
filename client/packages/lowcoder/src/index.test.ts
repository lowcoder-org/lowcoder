import numbro from "numbro";
import Papa from "papaparse";
import { act } from "@testing-library/react";
import * as uuid from "uuid";
import log from "loglevel";
import { prepareRootElement } from "test/appShell/app.test.helpers";
import { registerRestorer } from "test/teardown.test.helpers";
import { loadTestComps } from "test/compHarness.test.helpers";
import { appShellTest, restoreLibraryGlobals } from "test/appShell/appShell.test.helpers";

// the entry runs when it is imported: this file is the run with the page's #root in place
jest.mock("virtual:globals", () => ({}), { virtual: true });
jest.mock("redux/store/store", () => require("test/pageHarness.test.helpers").createSingletonStoreModule());

describe("index entry", () => {
  appShellTest("puts the libraries on the window, logs the build settings and boots the app into #root", async () => {
    loadTestComps();
    restoreLibraryGlobals();
    const debug = jest.spyOn(log, "debug").mockImplementation(() => undefined);
    const error = jest.spyOn(console, "error").mockImplementation(() => undefined);
    registerRestorer(() => {
      debug.mockRestore();
      error.mockRestore();
    });
    const root = prepareRootElement();

    await act(async () => {
      require("index");
    });

    expect(window.numbro).toBe(numbro);
    expect(window.Papa).toBe(Papa);
    expect(window.uuid).toEqual(uuid);
    for (const name of ["supabase", "kinde", "alasql"] as const) {
      expect(window[name]).toBeDefined();
    }
    const logged = debug.mock.calls.map(([line]) => String(line));
    expect(logged).toEqual(
      expect.arrayContaining([
        "REACT_APP_EDITION: community",
        expect.stringMatching(/^REACT_APP_LANGUAGES:/),
        expect.stringMatching(/^REACT_APP_API_SERVICE_URL:/),
        expect.stringMatching(/^REACT_APP_NODE_SERVICE_URL:/),
        expect.stringMatching(/^REACT_APP_ENV:.*production$/),
        expect.stringMatching(/^REACT_APP_LOG_LEVEL:.*error$/),
      ])
    );
    // the app rendered its first frame into the page's root, and nothing failed
    expect(root.childElementCount).toBeGreaterThan(0);
    // the boot did not fail (the only console error is react-dom's deprecation notice of the test `act`)
    expect(error.mock.calls.map(([line]) => String(line)).filter((line) => !line.includes("ReactDOMTestUtils.act"))).toEqual([]);
  });
});
