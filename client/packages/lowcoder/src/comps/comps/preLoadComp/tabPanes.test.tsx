import { render, screen, waitFor } from "@testing-library/react";
import { MountedAppRoot } from "test/compHarness.test.helpers";
import { registerRestorer } from "test/teardown.test.helpers";
import { CSSTabPane, JavaScriptTabPane } from "./tabPanes";
import { mountEditor, spyOnConsole } from "./preLoadFixtures.test.helpers";

const SCRIPT_CODE = "console.log('tab script ran');";
const CSS_CODE = "a { color: red; }";
const GLOBAL_CSS_CODE = "p { margin: 0; }";
const HOST_ID = "p7tab";

let app: MountedAppRoot;

async function mountPreload() {
  app = await mountEditor({
    ui: { items: {}, layout: {} },
    hooks: [],
    preload: { script: SCRIPT_CODE, css: CSS_CODE, globalCSS: GLOBAL_CSS_CODE },
  } as any);
  return app.root().children.preload;
}

describe("JavaScriptTabPane", () => {
  it("shows its help text and the code editor with the script", async () => {
    const preload = await mountPreload();
    render(app.wrap(<JavaScriptTabPane comp={preload.children.script} />));
    expect(screen.getByText("Add a Global Method or Variable to the Current Application.")).toBeInTheDocument();
    await waitFor(() => expect(document.body.textContent).toContain("tab script ran"));
  });

  it("runs the script of the app in the sandbox when it opens", async () => {
    const [log] = spyOnConsole("log");
    const preload = await mountPreload();
    render(app.wrap(<JavaScriptTabPane comp={preload.children.script} />));
    expect(log).toHaveBeenCalledWith("tab script ran");
  });

  it("runs nothing for an empty script", async () => {
    const [log] = spyOnConsole("log");
    app = await mountEditor({ ui: { items: {}, layout: {} }, hooks: [], preload: { script: "" } } as any);
    render(app.wrap(<JavaScriptTabPane comp={app.root().children.preload.children.script} />));
    expect(log).not.toHaveBeenCalled();
  });
});

describe("CSSTabPane", () => {
  it("shows its help text and the code editor with the CSS", async () => {
    const preload = await mountPreload();
    render(app.wrap(<CSSTabPane comp={preload.children.css} />));
    expect(screen.getByText(/Add Styles to the Current Application/)).toBeInTheDocument();
    await waitFor(() => expect(document.body.textContent).toContain("color: red"));
  });

  it("applies the CSS of the comp to the page when it opens, under the id the comp runs with", async () => {
    const preload = await mountPreload();
    await preload.children.css.run(HOST_ID);
    document.querySelector(`#style-for-${HOST_ID}`)!.textContent = "";
    render(app.wrap(<CSSTabPane comp={preload.children.css} />));
    await waitFor(() => expect(document.querySelector(`#style-for-${HOST_ID}`)?.textContent).toBe(`.${HOST_ID} a{color:red;}`));
  });

  it("does the same for the global CSS, without the class prefix", async () => {
    const preload = await mountPreload();
    await preload.children.globalCSS.run(HOST_ID);
    document.querySelector(`#style-for-${HOST_ID}`)!.textContent = "";
    render(app.wrap(<CSSTabPane comp={preload.children.globalCSS} isGlobal />));
    await waitFor(() => expect(document.querySelector(`#style-for-${HOST_ID}`)?.textContent).toBe(`${HOST_ID} p{margin:0;}`));
  });

  it("describes the CSS for the AI helper differently for the app CSS and the global CSS", async () => {
    const preload = await mountPreload();
    const editorViewSpy = jest.spyOn(preload.children.css, "editorView");
    const globalSpy = jest.spyOn(preload.children.globalCSS, "editorView");
    registerRestorer(() => {
      editorViewSpy.mockRestore();
      globalSpy.mockRestore();
    });
    render(app.wrap(<CSSTabPane comp={preload.children.css} />));
    render(app.wrap(<CSSTabPane comp={preload.children.globalCSS} isGlobal />));
    expect(editorViewSpy.mock.calls[0][0]).toMatchObject({ language: "css", aiHelp: { label: "App CSS", fieldName: "preloadCSS", targetId: "preload.css" } });
    expect(globalSpy.mock.calls[0][0]).toMatchObject({ language: "css", aiHelp: { label: "App Global CSS", fieldName: "preloadGlobalCSS", targetId: "preload.globalCSS" } });
  });
});
