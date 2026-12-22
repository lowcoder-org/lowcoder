import ResizeObserverPolyfill from "resize-observer-polyfill";
import log from "loglevel";
import "test/pageHarness.test.helpers";
import { registerRestorer, restoreProperty } from "test/teardown.test.helpers";
import { restoreAppInitState } from "test/appShell/app.test.helpers";
import { appShellTest, restoreLibraryGlobals } from "test/appShell/appShell.test.helpers";

// the entry runs when it is imported: this file is the run in a page without #root and without a native ResizeObserver
jest.mock("virtual:globals", () => ({}), { virtual: true });
jest.mock("redux/store/store", () => require("test/pageHarness.test.helpers").createSingletonStoreModule());

describe("index entry in a page that cannot be booted", () => {
  appShellTest("installs the ResizeObserver polyfill and logs the failure of the boot instead of throwing", async () => {
    // loglevel binds its methods to the console again when the app sets the level: the console is what can be watched
    restoreLibraryGlobals();
    restoreAppInitState();
    const error = jest.spyOn(console, "error").mockImplementation(() => undefined);
    jest.spyOn(log, "debug").mockImplementation(() => undefined);
    registerRestorer(() => jest.restoreAllMocks());
    restoreProperty(window, "ResizeObserver", Object.getOwnPropertyDescriptor(window, "ResizeObserver"));
    delete (window as { ResizeObserver?: unknown }).ResizeObserver;
    expect(document.getElementById("root")).toBeNull();

    expect(() => require("index")).not.toThrow();

    expect(window.ResizeObserver).toBe(ResizeObserverPolyfill);
    expect(error).toHaveBeenCalledTimes(1);
    expect(String(error.mock.calls[0][0])).toContain("Target container is not a DOM element");
  });
});
