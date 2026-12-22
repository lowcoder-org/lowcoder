import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { evalFunc } from "lowcoder-core";
import { setGlobalSettings } from "comps/utils/globalSettings";
import { MountedAppRoot } from "test/compHarness.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { createTestStore } from "test/pageHarness.test.helpers";
import { registerRestorer } from "test/teardown.test.helpers";
import { PreloadComp } from "./preLoadComp";
import { mountEditor, restoreHostGlobal, spyOnConsole, stubFetchText } from "./preLoadFixtures.test.helpers";

const mockInstanceSuccess = jest.fn();
// the toast after a library install goes through the global message instance of lowcoder-design, which the app shell sets up
jest.mock("lowcoder-design/src/components/GlobalInstances", () => ({
  messageInstance: { success: (...args: unknown[]) => mockInstanceSuccess(...args) },
}));

const APP_PRELOAD_ID = "app-p7";
const ORG_CSS = "a { color: blue; }";
const ORG_GLOBAL_CSS = "html { margin: 0; }";
const ORG_SCRIPT = "console.log('org script ran');";
const ORG_LIB = "https://cdn.example.test/npm/p7org@1.0.0/dist/p7org.js";
const ORG_LIB_CODE = "window.p7OrgGlobal = 1;";
const APP_LIB = "https://cdn.example.test/npm/p7app@1.0.0/dist/p7app.js";
const APP_LIB_CODE = "window.p7AppGlobal = 1;";
const NEW_LIB = "https://cdn.example.test/npm/p7new@2.1.0/dist/p7new.js";

const sandboxHas = (name: string) =>
  evalFunc(`return typeof ${name} !== "undefined"`, {}, {}, { scope: "function" }) as boolean;

let app: MountedAppRoot;
let preload: InstanceType<typeof PreloadComp>;

async function mountPreload(preloadDsl: Record<string, unknown> = {}) {
  app = await mountEditor({ ui: { items: {}, layout: {} }, hooks: [], preload: preloadDsl } as any);
  preload = app.root().children.preload;
}

describe("PreloadComp.run", () => {
  it("applies the organisation's CSS, global CSS, libraries and script, then the app's own", async () => {
    const [log] = spyOnConsole("log");
    stubFetchText({ [ORG_LIB]: ORG_LIB_CODE, [APP_LIB]: APP_LIB_CODE });
    await mountPreload({ css: "b { color: red; }", globalCSS: "body { padding: 0; }", script: "console.log('app script ran');", libs: [APP_LIB] });
    setGlobalSettings({
      orgCommonSettings: {
        preloadCSS: ORG_CSS,
        preloadGlobalCSS: ORG_GLOBAL_CSS,
        preloadJavaScript: ORG_SCRIPT,
        preloadLibs: [ORG_LIB],
        runJavaScriptInHost: false,
      } as any,
    });

    await preload.run(APP_PRELOAD_ID);

    expect(document.querySelector(`#style-for-${APP_PRELOAD_ID}`)?.textContent).toBe(`.${APP_PRELOAD_ID} a{color:blue;}.${APP_PRELOAD_ID} b{color:red;}`);
    expect(document.querySelector("#style-for-body")?.textContent).toBe("body html{margin:0;}body body{padding:0;}");
    expect(sandboxHas("p7OrgGlobal")).toBe(true);
    expect(sandboxHas("p7AppGlobal")).toBe(true);
    expect(log.mock.calls.map((call) => call[0])).toEqual(["org script ran", "app script ran"]);
  });

  it("works without any organisation settings: only the app's own parts run", async () => {
    stubFetchText({ [APP_LIB]: APP_LIB_CODE });
    await mountPreload({ css: "b { color: red; }", libs: [APP_LIB] });
    await preload.run(APP_PRELOAD_ID);
    expect(document.querySelector(`#style-for-${APP_PRELOAD_ID}`)?.textContent).toBe(`.${APP_PRELOAD_ID} b{color:red;}`);
    expect(sandboxHas("p7AppGlobal")).toBe(true);
  });

  it("runs the scripts in the host page when the organisation asks for it", async () => {
    stubFetchText({});
    await mountPreload({});
    restoreHostGlobal("__p7HostRun");
    setGlobalSettings({ orgCommonSettings: { preloadJavaScript: "window.__p7HostRun = 'host';", runJavaScriptInHost: true } as any });
    await preload.run(APP_PRELOAD_ID);
    expect((window as any).__p7HostRun).toBe("host");
    expect(preload.children.script.runInHost).toBe(true);
    expect(preload.children.libs.runInHost).toBe(true);
  });
});

describe("PreloadComp.clear", () => {
  it("clears every part: the styles are removed and the sandbox is emptied", async () => {
    stubFetchText({ [APP_LIB]: APP_LIB_CODE });
    await mountPreload({ css: "b { color: red; }", globalCSS: "body { padding: 0; }", script: "window.p7ScriptGlobal = 1;", libs: [APP_LIB] });
    await preload.run(APP_PRELOAD_ID);
    expect(document.querySelector(`#style-for-${APP_PRELOAD_ID}`)).not.toBeNull();
    expect(sandboxHas("p7ScriptGlobal")).toBe(true);

    const results = await preload.clear();

    expect(results.map((result) => result.status)).toEqual(["fulfilled", "fulfilled", "fulfilled", "fulfilled"]);
    expect(document.querySelector(`#style-for-${APP_PRELOAD_ID}`)).toBeNull();
    expect(document.querySelector("#style-for-body")).toBeNull();
    expect(sandboxHas("p7ScriptGlobal")).toBe(false);
    expect(sandboxHas("p7AppGlobal")).toBe(false);
  });

  it("reports a part that fails to clear without stopping the others", async () => {
    await mountPreload({});
    const failureCause = new Error("clear failed");
    const spy = jest.spyOn(preload.children.script, "clear").mockRejectedValue(failureCause);
    registerRestorer(() => spy.mockRestore());
    const results = await preload.clear();
    expect(results.filter((result) => result.status === "rejected")).toEqual([{ status: "rejected", reason: failureCause }]);
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(3);
  });
});

describe("PreloadComp.getJSLibraryPropertyView", () => {
  const renderView = () => render(app.wrap(() => <>{app.root().children.preload.getJSLibraryPropertyView()}</>, createTestStore().store));

  it("shows the library section with its empty list, an add button and the action form", async () => {
    await mountPreload({});
    renderView();
    expect(screen.getByText("JavaScript Library")).toBeInTheDocument();
    expect(screen.getByText("No JavaScript Libraries Added")).toBeInTheDocument();
    expect(screen.getByText("Action Input")).toBeInTheDocument();
    expect(screen.getByText("Apply Action")).toBeInTheDocument();
  });

  it("lists the libraries the app has", async () => {
    stubFetchText({ [APP_LIB]: APP_LIB_CODE });
    await mountPreload({ libs: [APP_LIB] });
    renderView();
    expect(screen.getByText("p7app")).toBeInTheDocument();
    expect(screen.queryByText("No JavaScript Libraries Added")).toBeNull();
  });

  describe("adding a library through the plus button", () => {
    /** The plus icon is the only icon in the header of the library section. */
    const openModal = (user: ReturnType<typeof setupUser>) => user.click(document.querySelector(".section-header svg")!);

    it("downloads the library, adds it to the app and closes the dialog", async () => {
      const fetched = stubFetchText({ [NEW_LIB]: "window.p7New = 1;" });
      const user = setupUser();
      await mountPreload({});
      renderView();
      await openModal(user);
      await user.type(await screen.findByPlaceholderText("https://cdn.example.com/example.min.js"), NEW_LIB);
      await user.click(screen.getByText("Add New"));
      await waitFor(() => expect(app.root().children.preload.children.libs.getView().map((lib: any) => lib.getView())).toEqual([NEW_LIB]));
      expect(fetched.requested()).toContain(NEW_LIB);
      expect(mockInstanceSuccess).toHaveBeenCalled();
      await waitFor(() => expect(screen.queryByPlaceholderText("https://cdn.example.com/example.min.js")).toBeNull());
    });

    it("refuses an address that is not http(s) before downloading anything", async () => {
      const fetched = stubFetchText({});
      const user = setupUser();
      await mountPreload({});
      renderView();
      await openModal(user);
      await user.type(await screen.findByPlaceholderText("https://cdn.example.com/example.min.js"), "ftp://example.test/lib.js");
      expect(await screen.findByText("Invalid URL")).toBeInTheDocument();
      expect(screen.getByText("Add New").closest("button")).toBeDisabled();
      expect(fetched.requested()).toEqual([]);
    });

    it("refuses a library the app already has", async () => {
      stubFetchText({ [APP_LIB]: APP_LIB_CODE });
      const user = setupUser();
      await mountPreload({ libs: [APP_LIB] });
      renderView();
      await openModal(user);
      await user.type(await screen.findByPlaceholderText("https://cdn.example.com/example.min.js"), APP_LIB);
      expect(await screen.findByText("JavaScript Library Already Exists")).toBeInTheDocument();
      expect(screen.getByText("Add New").closest("button")).toBeDisabled();
    });

    it("keeps the library out of the app when the download fails", async () => {
      stubFetchText({ [NEW_LIB]: new Error("offline") });
      spyOnConsole("warn");
      const user = setupUser();
      await mountPreload({});
      renderView();
      await openModal(user);
      await user.type(await screen.findByPlaceholderText("https://cdn.example.com/example.min.js"), NEW_LIB);
      await user.click(screen.getByText("Add New"));
      expect(await screen.findByText("JavaScript Library Installation Failed")).toBeInTheDocument();
      expect(screen.getByText(/offline/)).toBeInTheDocument();
      expect(app.root().children.preload.children.libs.getView()).toEqual([]);
    });
  });
});
