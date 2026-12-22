import { act, screen, waitFor } from "@testing-library/react";
import log from "loglevel";
import { evalFunc } from "lowcoder-core";
import { buildComp, mountComp, renderPropertyView } from "test/compHarness.test.helpers";
import { registerRestorer } from "test/teardown.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { CSSComp, GlobalCSSComp, LibsComp, ScriptComp } from "./components";
import { restoreHostGlobal, spyOnConsole, stubFetchText } from "./preLoadFixtures.test.helpers";

const FIRST_URL = "https://cdn.example.test/npm/p7lib@1.2.3/dist/p7lib.js";
const SECOND_URL = "https://cdn.example.test/npm/p7other@2.0.0/dist/p7other.js";
const EXTERNAL_URL = "https://cdn.example.test/npm/p7external@3.0.0/dist/p7external.js";
const FIRST_CODE = "window.p7Lib = { version: 1 }; window.p7Second = 2;";
const SECOND_CODE = "window.p7Other = 'other';";
const HOST_MARKER = "__p7ScriptHostMarker";
const SANDBOX_GLOBAL = "p7SandboxGlobal";

const sandboxHas = (name: string) =>
  evalFunc(`return typeof ${name} !== "undefined"`, {}, {}, { scope: "function" }) as boolean;

beforeEach(() => {
  restoreHostGlobal(HOST_MARKER);
});

describe("LibsComp model", () => {
  it("lists the libraries of the app after the external ones of the organisation", async () => {
    stubFetchText({ [FIRST_URL]: FIRST_CODE, [SECOND_URL]: SECOND_CODE, [EXTERNAL_URL]: SECOND_CODE });
    const mounted = await mountComp(LibsComp, [FIRST_URL, SECOND_URL]);
    expect(mounted.comp().getAllLibs()).toEqual([FIRST_URL, SECOND_URL]);
    await mounted.comp().run("app", [EXTERNAL_URL]);
    expect(mounted.comp().getAllLibs()).toEqual([EXTERNAL_URL, FIRST_URL, SECOND_URL]);
  });

  it("downloads a library once, runs it in the sandbox and records the globals it defines", async () => {
    const fetched = stubFetchText({ [FIRST_URL]: FIRST_CODE });
    const mounted = await mountComp(LibsComp, [FIRST_URL]);
    await mounted.comp().loadScript(FIRST_URL);
    expect(mounted.comp().success[FIRST_URL]).toBe(true);
    expect(mounted.comp().globalVars[FIRST_URL]).toEqual(["p7Lib", "p7Second"]);
    expect((window as any).p7Lib).toBeUndefined();
    expect(sandboxHas("p7Lib")).toBe(true);
    await mounted.comp().loadScript(FIRST_URL);
    expect(fetched.requested()).toEqual([FIRST_URL]);
  });

  it("does not record a global twice when the library assigns it twice in one run", async () => {
    stubFetchText({ [FIRST_URL]: "window.p7Lib = 1; window.p7Lib = 2;" });
    const mounted = await mountComp(LibsComp, [FIRST_URL]);
    await mounted.comp().loadScript(FIRST_URL);
    expect(mounted.comp().globalVars[FIRST_URL]).toEqual(["p7Lib"]);
  });

  it("does not mark a library as loaded when its download fails", async () => {
    stubFetchText({ [FIRST_URL]: new Error("offline") });
    const mounted = await mountComp(LibsComp, [FIRST_URL]);
    await expect(mounted.comp().loadScript(FIRST_URL)).rejects.toThrow("offline");
    expect(mounted.comp().success[FIRST_URL]).toBeUndefined();
  });

  it("loads every library and logs the ones that fail without stopping the others", async () => {
    stubFetchText({ [FIRST_URL]: new Error("offline"), [SECOND_URL]: SECOND_CODE });
    const warn = jest.spyOn(log, "warn").mockImplementation(() => undefined);
    registerRestorer(() => warn.mockRestore());
    const mounted = await mountComp(LibsComp, [FIRST_URL, SECOND_URL]);
    await mounted.comp().loadAllLibs();
    expect(mounted.comp().success).toEqual({ [SECOND_URL]: true });
    expect(warn).toHaveBeenCalledWith(expect.objectContaining({ message: "offline" }));
  });

  it("logs a library whose code throws and goes on", async () => {
    stubFetchText({ [FIRST_URL]: "throw new Error('library code failed');", [SECOND_URL]: SECOND_CODE });
    const warn = jest.spyOn(log, "warn").mockImplementation(() => undefined);
    registerRestorer(() => warn.mockRestore());
    const mounted = await mountComp(LibsComp, [FIRST_URL, SECOND_URL]);
    await mounted.comp().loadAllLibs();
    expect(mounted.comp().success[FIRST_URL]).toBeUndefined();
    expect(mounted.comp().success[SECOND_URL]).toBe(true);
    expect(warn).toHaveBeenCalledWith(expect.objectContaining({ message: "library code failed" }));
  });

  it("run() loads the external libraries too and remembers the host mode", async () => {
    const fetched = stubFetchText({ [FIRST_URL]: FIRST_CODE, [EXTERNAL_URL]: SECOND_CODE });
    const mounted = await mountComp(LibsComp, [FIRST_URL]);
    await mounted.comp().run("app", [EXTERNAL_URL], true);
    expect(fetched.requested().sort()).toEqual([EXTERNAL_URL, FIRST_URL].sort());
    expect(mounted.comp().externalLibs).toEqual([EXTERNAL_URL]);
    expect(mounted.comp().runInHost).toBe(true);
  });

  it("run() with no arguments uses no external libraries and the sandbox", async () => {
    stubFetchText({ [FIRST_URL]: FIRST_CODE });
    const mounted = await mountComp(LibsComp, [FIRST_URL]);
    await mounted.comp().run("app");
    expect(mounted.comp().externalLibs).toEqual([]);
    expect(mounted.comp().runInHost).toBe(false);
  });

  it("clear() empties the sandbox window that the libraries filled", async () => {
    stubFetchText({ [FIRST_URL]: FIRST_CODE });
    const mounted = await mountComp(LibsComp, [FIRST_URL]);
    await mounted.comp().run("app");
    expect(sandboxHas("p7Lib")).toBe(true);
    await mounted.comp().clear();
    expect(sandboxHas("p7Lib")).toBe(false);
  });
});

describe("LibsComp property view", () => {
  it("says so when no library is added", async () => {
    await renderPropertyView(LibsComp, []);
    expect(screen.getByText("No JavaScript Libraries Added")).toBeInTheDocument();
  });

  it("lists the libraries by name and loads them when it opens", async () => {
    const fetched = stubFetchText({ [FIRST_URL]: FIRST_CODE, [SECOND_URL]: SECOND_CODE });
    await renderPropertyView(LibsComp, [FIRST_URL, SECOND_URL]);
    expect(screen.getByText("p7lib")).toBeInTheDocument();
    expect(screen.getByText("p7other")).toBeInTheDocument();
    expect(screen.queryByText("No JavaScript Libraries Added")).not.toBeInTheDocument();
    await waitFor(() => expect(fetched.requested().sort()).toEqual([FIRST_URL, SECOND_URL].sort()));
  });

  it("deletes a library of the app from the list and the model", async () => {
    stubFetchText({ [FIRST_URL]: FIRST_CODE });
    const user = setupUser();
    const { view, mounted } = await renderPropertyView(LibsComp, [FIRST_URL]);
    await user.click(view.container.querySelector("svg[aria-describedby]")!);
    await user.click(await screen.findByText("Delete"));
    await waitFor(() => expect(mounted.comp().getView()).toHaveLength(0));
    expect(await screen.findByText("No JavaScript Libraries Added")).toBeInTheDocument();
  });

  it("lists a library of the organisation without any menu: it cannot be deleted from the app", async () => {
    stubFetchText({ [FIRST_URL]: FIRST_CODE, [EXTERNAL_URL]: SECOND_CODE, [SECOND_URL]: SECOND_CODE });
    const { view, mounted } = await renderPropertyView(LibsComp, [FIRST_URL]);
    mounted.comp().externalLibs = [EXTERNAL_URL];
    // a change of the model makes the panel render again, now with the external library
    await act(async () => {
      mounted.dispatch(mounted.comp().pushAction(SECOND_URL));
    });
    expect(await screen.findByText("p7external")).toBeInTheDocument();
    // one menu icon per library of the app, none for the external one
    expect(view.container.querySelectorAll("svg[aria-describedby]")).toHaveLength(2);
  });
});

describe("ScriptComp", () => {
  it("runs nothing when there is no script", async () => {
    const [log] = spyOnConsole("log");
    buildComp(ScriptComp, "").runPreloadScript();
    expect(log).not.toHaveBeenCalled();
  });

  it("runs its script in the sandbox by default, without touching the host page", () => {
    const [log] = spyOnConsole("log");
    buildComp(ScriptComp, `console.log("sandbox ran"); window.${HOST_MARKER} = 1;`).runPreloadScript();
    expect(log).toHaveBeenCalledWith("sandbox ran");
    expect((window as any)[HOST_MARKER]).toBeUndefined();
  });

  it("run() runs the external script first, then its own, in the host page when asked", async () => {
    const order: string[] = [];
    restoreHostGlobal("__p7Record");
    (window as any).__p7Record = (value: string) => order.push(value);
    const comp = buildComp(ScriptComp, `window.__p7Record("own"); window.${HOST_MARKER} = "host";`);
    await comp.run("app", `window.__p7Record("external");`, true);
    expect(order).toEqual(["external", "own"]);
    expect((window as any)[HOST_MARKER]).toBe("host");
    expect(comp.runInHost).toBe(true);
  });

  it("run() with only its own script in the sandbox", async () => {
    const [log] = spyOnConsole("log");
    const comp = buildComp(ScriptComp, `console.log("own only")`);
    await comp.run("app");
    expect(log).toHaveBeenCalledWith("own only");
    expect(comp.runInHost).toBe(false);
  });

  it("clear() empties the sandbox window", async () => {
    const comp = buildComp(ScriptComp, `window.${SANDBOX_GLOBAL} = 1;`);
    await comp.run("app");
    expect(sandboxHas(SANDBOX_GLOBAL)).toBe(true);
    await comp.clear();
    expect(sandboxHas(SANDBOX_GLOBAL)).toBe(false);
  });
});

describe.each([
  ["CSSComp", CSSComp, "p7css", ".p7css"],
  ["GlobalCSSComp", GlobalCSSComp, "p7global", "p7global"],
])("%s", (_name, Comp, id, prefix) => {
  const styleNode = () => document.querySelector(`#style-for-${id}`);

  it("injects the external CSS and its own CSS, in that order, scoped to its id", async () => {
    const comp = buildComp(Comp, "b { color: red; }");
    await comp.run(id, "a { color: blue; }");
    expect(styleNode()?.textContent).toBe(`${prefix} a{color:blue;}${prefix} b{color:red;}`);
    expect(comp.id).toBe(id);
    expect(comp.externalCSS).toBe("a { color: blue; }");
  });

  it("injects only its own CSS when there is no external CSS", async () => {
    await buildComp(Comp, "b { color: red; }").run(id);
    expect(styleNode()?.textContent).toBe(`${prefix} b{color:red;}`);
  });

  it("skips blank sheets and replaces the style on a second run instead of adding another", async () => {
    await buildComp(Comp, "  ").run(id, "a { margin: 0; }");
    expect(styleNode()?.textContent).toBe(`${prefix} a{margin:0;}`);
    await buildComp(Comp, "c { margin: 1px; }").run(id, "");
    expect(document.querySelectorAll(`#style-for-${id}`)).toHaveLength(1);
    expect(styleNode()?.textContent).toBe(`${prefix} c{margin:1px;}`);
  });

  it("clear() removes the style it injected and keeps the styles of other ids", async () => {
    await buildComp(Comp, "b { color: red; }").run("p7keep");
    const comp = buildComp(Comp, "b { color: red; }");
    await comp.run(id);
    await comp.clear();
    expect(styleNode()).toBeNull();
    expect(document.querySelector("#style-for-p7keep")).not.toBeNull();
  });
});
