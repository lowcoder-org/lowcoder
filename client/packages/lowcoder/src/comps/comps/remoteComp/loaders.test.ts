import { registerRestorer, restoreProperty } from "test/teardown.test.helpers";
import { NPM_PLUGIN_ASSETS_BASE_URL, ASSETS_BASE_URL } from "constants/npmPlugins";
import { PUBLIC_APP_ID } from "constants/publicApp";
import { sdkConfig } from "constants/sdkConfig";
import { trans } from "i18n";
import { RemoteCompInfo } from "types/remoteComp";
import { loaders } from "./loaders";

const COMP_NAME = "Chart";
const PACKAGE_NAME = "lowcoder-comps";
const PACKAGE_VERSION = "1.2.3";
const APP_ID = "app-77";
const SDK_BASE_URL = "https://sdk.example.test";
/** What the loader returns for a component the module exports. */
const EXPORTED = class ExportedComp {};

const info = (overrides: Partial<RemoteCompInfo> = {}): RemoteCompInfo & { appId?: string } => ({
  isRemote: true,
  source: "npm",
  packageName: PACKAGE_NAME,
  compName: COMP_NAME,
  packageVersion: PACKAGE_VERSION,
  ...overrides,
});

/** Makes `import(entry)` resolve to a module with the given default export (the loaders import a computed address). */
function serveModule(entry: string, moduleValue: unknown) {
  // `__esModule`: the compiled dynamic import hands a module without it over as the default export itself
  // the registry keeps a module an earlier test served under the same address
  jest.resetModules();
  jest.doMock(entry, () => ({ __esModule: true, ...(moduleValue as object) }), { virtual: true });
  registerRestorer(() => {
    jest.dontMock(entry);
    jest.resetModules();
  });
}

function setBundleType(type: string) {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "REACT_APP_BUNDLE_TYPE");
  (globalThis as any).REACT_APP_BUNDLE_TYPE = type;
  restoreProperty(globalThis, "REACT_APP_BUNDLE_TYPE", descriptor);
}

function silenceConsoleLog() {
  const spy = jest.spyOn(console, "log").mockImplementation(() => {});
  registerRestorer(() => spy.mockRestore());
  return spy;
}

const npmEntry = (appId: string, version: string) => `${NPM_PLUGIN_ASSETS_BASE_URL}/${appId}/${PACKAGE_NAME}@${version}/index.js`;

describe("npm loader", () => {
  it("imports the package of the application at its version and returns the named component", async () => {
    serveModule(npmEntry(APP_ID, PACKAGE_VERSION), { default: { [COMP_NAME]: EXPORTED } });

    await expect(loaders.npm({ ...info(), appId: APP_ID })).resolves.toBe(EXPORTED);
  });

  it.each([
    ["no application id", undefined],
    ["an empty application id", ""],
    ["the id of the public app", PUBLIC_APP_ID],
  ])("takes the package that is not bound to an application for %s", async (_label, appId) => {
    serveModule(npmEntry("none", PACKAGE_VERSION), { default: { [COMP_NAME]: EXPORTED } });

    await expect(loaders.npm({ ...info(), appId })).resolves.toBe(EXPORTED);
  });

  it("asks for the latest version when the info names none", async () => {
    serveModule(npmEntry(APP_ID, "latest"), { default: { [COMP_NAME]: EXPORTED } });

    await expect(loaders.npm({ ...info({ packageVersion: undefined }), appId: APP_ID })).resolves.toBe(EXPORTED);
  });

  it("reads the package from the SDK server in an SDK build that has a base url", async () => {
    setBundleType("sdk");
    const descriptor = Object.getOwnPropertyDescriptor(sdkConfig, "baseURL");
    sdkConfig.baseURL = SDK_BASE_URL;
    restoreProperty(sdkConfig, "baseURL", descriptor);
    serveModule(`${SDK_BASE_URL}/${ASSETS_BASE_URL}/${APP_ID}/${PACKAGE_NAME}@${PACKAGE_VERSION}/index.js`, {
      default: { [COMP_NAME]: EXPORTED },
    });

    await expect(loaders.npm({ ...info(), appId: APP_ID })).resolves.toBe(EXPORTED);
  });

  it("keeps the own server in an SDK build that has no base url", async () => {
    setBundleType("sdk");
    const descriptor = Object.getOwnPropertyDescriptor(sdkConfig, "baseURL");
    sdkConfig.baseURL = "";
    restoreProperty(sdkConfig, "baseURL", descriptor);
    serveModule(npmEntry(APP_ID, PACKAGE_VERSION), { default: { [COMP_NAME]: EXPORTED } });

    await expect(loaders.npm({ ...info(), appId: APP_ID })).resolves.toBe(EXPORTED);
  });

  it("fails with the component-not-found message when the package does not export the component", async () => {
    silenceConsoleLog();
    serveModule(npmEntry(APP_ID, PACKAGE_VERSION), { default: { Other: EXPORTED } });

    await expect(loaders.npm({ ...info(), appId: APP_ID })).rejects.toThrow(trans("npm.compNotFound", { compName: COMP_NAME }));
  });

  it("fails with the same message when the package has no default export", async () => {
    silenceConsoleLog();
    serveModule(npmEntry(APP_ID, PACKAGE_VERSION), {});

    await expect(loaders.npm({ ...info(), appId: APP_ID })).rejects.toThrow(trans("npm.compNotFound", { compName: COMP_NAME }));
  });

  it("fails with the same message, and logs the cause, when the package cannot be loaded", async () => {
    const log = silenceConsoleLog();

    await expect(loaders.npm({ ...info(), appId: "nothing-is-served-for-this-app" })).rejects.toThrow(
      trans("npm.compNotFound", { compName: COMP_NAME })
    );

    expect(log).toHaveBeenCalledWith(
      "Error during remote component loading",
      expect.objectContaining({ message: expect.stringContaining("Cannot find module") })
    );
  });
});

describe("bundle loader", () => {
  const bundleEntry = (version: string) => `/${PACKAGE_NAME}/${version}/index.js?v=${(globalThis as any).REACT_APP_COMMIT_ID}`;

  it("imports the bundle of the package at its version and returns the named component", async () => {
    serveModule(bundleEntry(PACKAGE_VERSION), { default: { [COMP_NAME]: EXPORTED } });

    await expect(loaders.bundle(info({ source: "bundle" }))).resolves.toBe(EXPORTED);
  });

  it("asks for the latest version when the info names none", async () => {
    serveModule(bundleEntry("latest"), { default: { [COMP_NAME]: EXPORTED } });

    await expect(loaders.bundle(info({ source: "bundle", packageVersion: undefined }))).resolves.toBe(EXPORTED);
  });

  it("fails with the component-not-found message when the bundle does not export the component", async () => {
    serveModule(bundleEntry(PACKAGE_VERSION), { default: {} });

    await expect(loaders.bundle(info({ source: "bundle" }))).rejects.toThrow(trans("npm.compNotFound", { compName: COMP_NAME }));
  });

  it("fails with the same message when the bundle has no default export", async () => {
    serveModule(bundleEntry(PACKAGE_VERSION), {});

    await expect(loaders.bundle(info({ source: "bundle" }))).rejects.toThrow(trans("npm.compNotFound", { compName: COMP_NAME }));
  });
});
