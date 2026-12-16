import { act, screen } from "@testing-library/react";
import { ThemeContext } from "comps/utils/themeContext";
import { defaultTheme } from "constants/themeConstants";
import { restoreProperty } from "test/teardown.test.helpers";
import {
  appDsl,
  declaredStyle,
  gridItem,
  renderApp,
  simpleContainerData,
} from "comps/comps/containerComp/containerFixtures.test.helpers";
import { AppLayoutComp } from "./appLayoutComp";

const TEXT_DSL = (settings: Record<string, unknown> = {}) => ({
  ...appDsl([gridItem("c1", "container", "container1", { container: { showHeader: false, body: { 0: { view: simpleContainerData([{ id: "b1", name: "bodyText", text: "CANVAS-TEXT" }]) } } } })]),
  settings,
});

type Theme = Record<string, unknown>;

/** Renders the app with the theme that the app would get from its application settings, around the canvas. */
async function renderThemed(settings: Record<string, unknown>, theme?: Theme, themeId = "custom-theme", readOnly = false) {
  const rendered = await renderApp(TEXT_DSL(settings), { readOnly });
  rendered.view.unmount();
  const view = rendered.app.render({
    views: (root) => (
      <ThemeContext.Provider value={{ theme: theme as any, themeId }}>{root.children.ui.getView()}</ThemeContext.Provider>
    ),
  });
  await screen.findByText("CANVAS-TEXT");
  return { ...rendered, view };
}

const canvas = () => document.querySelector<HTMLElement>(".lowcoder-app-canvas")!;
const background = (property = "background-color") => declaredStyle(canvas(), property);
const OWN_SETTINGS = { preventAppStylesOverwriting: false };

describe("canvas background colour", () => {
  it("is the default canvas colour when there is neither a theme nor a setting", async () => {
    await renderThemed({});
    expect(background()?.toLowerCase()).toBe(defaultTheme.canvas.toLowerCase());
  });

  it("ignores the theme while the app prevents style overwriting (the default)", async () => {
    await renderThemed({}, { canvas: "#112233" });
    expect(background()?.toLowerCase()).toBe(defaultTheme.canvas.toLowerCase());
  });

  it("follows the theme once the app allows it", async () => {
    await renderThemed(OWN_SETTINGS, { canvas: "#112233" });
    expect(background()).toBe("#112233");
  });

  it("falls back to the grid colour of the app when the theme has none", async () => {
    await renderThemed({ ...OWN_SETTINGS, gridBg: "#445566" }, {});
    expect(background()).toBe("#445566");
  });

  it("prefers the theme to the grid colour of the app when both are set", async () => {
    await renderThemed({ ...OWN_SETTINGS, gridBg: "#445566" }, { canvas: "#112233" });
    expect(background()).toBe("#112233");
  });

  it("uses the grid colour of the app when it prevents style overwriting, even with a theme", async () => {
    await renderThemed({ preventAppStylesOverwriting: true, gridBg: "#445566" }, { canvas: "#112233" });
    expect(background()).toBe("#445566");
  });

  it("a preview theme always shows its own colour, whatever the app prevents", async () => {
    await renderThemed({ preventAppStylesOverwriting: true, gridBg: "#445566" }, { canvas: "#778899" }, "preview-theme");
    expect(background()).toBe("#778899");
  });

  it("a preview theme without a colour shows the default one", async () => {
    await renderThemed({ gridBg: "#445566" }, {}, "preview-theme");
    expect(background()?.toLowerCase()).toBe(defaultTheme.canvas.toLowerCase());
  });
});

describe("canvas background image", () => {
  const IMAGE = "url(https://example.test/app.png)";
  const THEME_IMAGE = "url(https://example.test/theme.png)";

  it("is the image of the app's settings", async () => {
    await renderThemed({ gridBgImage: IMAGE }, {});
    expect(background("background-image")).toContain("app.png");
  });

  it("is the theme's image once the app allows it, before the app's own", async () => {
    await renderThemed({ ...OWN_SETTINGS, gridBgImage: IMAGE }, { gridBgImage: THEME_IMAGE });
    expect(background("background-image")).toContain("theme.png");
  });

  it("is the app's image when it prevents style overwriting", async () => {
    await renderThemed({ preventAppStylesOverwriting: true, gridBgImage: IMAGE }, { gridBgImage: THEME_IMAGE });
    expect(background("background-image")).toContain("app.png");
  });

  it("is only the theme's image in a preview", async () => {
    await renderThemed({ gridBgImage: IMAGE }, { gridBgImage: THEME_IMAGE }, "preview-theme");
    expect(background("background-image")).toContain("theme.png");
  });

  it("is the image of the preview theme, or none, never the app's", async () => {
    await renderThemed({ gridBgImage: IMAGE }, {}, "preview-theme");
    expect(background("background-image") ?? "").not.toContain("app.png");
  });
});

describe("canvas size", () => {
  it("is as wide as the maximum width of the app", async () => {
    await renderThemed({ maxWidth: { dropdown: "800" } });
    expect(declaredStyle(canvas(), "max-width")).toBe("800px");
  });

  it("is not wider than 1920 by default", async () => {
    await renderThemed({});
    expect(declaredStyle(canvas(), "max-width")).toBe("1920px");
  });
});

describe("canvas for a viewer and for the editor", () => {
  it("has the editor scroll container and the drag selection only in the editor", async () => {
    await renderApp(TEXT_DSL());
    await screen.findByText("CANVAS-TEXT");
    expect(document.getElementById("__canvas_container__")).toBeTruthy();
  });

  it("has neither for a viewer", async () => {
    await renderApp(TEXT_DSL(), { readOnly: true });
    await screen.findByText("CANVAS-TEXT");
    expect(document.getElementById("__canvas_container__")).toBeNull();
    expect(canvas()).toBeTruthy();
  });
});

describe("the layout of the app root", () => {
  it("is a simple container that reports all its comps with their parameters for the editor", async () => {
    const { app } = await renderApp(TEXT_DSL());
    await screen.findByText("CANVAS-TEXT");
    const layout = app.root().children.ui.getComp() as unknown as AppLayoutComp;
    expect(layout.getPositionParams()).toBeDefined();
    expect(Object.keys(layout.getAllCompItems()).sort()).toEqual(["b1", "c1"]);
    expect(layout.nameAndExposingInfo()).toHaveProperty("container1");
    expect(layout.nameAndExposingInfo()).toHaveProperty("bodyText");
  });
});

describe("selecting several comps by dragging a box over the canvas", () => {
  const TWO_TEXTS = {
    ...appDsl([
      gridItem("t1", "text", "nearText", { text: "NEAR" }),
      gridItem("t2", "text", "farText", { text: "FAR" }, 1),
    ]),
  };

  /** jsdom measures nothing: the item with this id is where the test says, everything else is at the origin with no size. */
  function placeItems(rects: Record<string, { left: number; top: number; width: number; height: number }>) {
    restoreProperty(Element.prototype, "getBoundingClientRect", Object.getOwnPropertyDescriptor(Element.prototype, "getBoundingClientRect"));
    Element.prototype.getBoundingClientRect = function (this: Element) {
      const rect = rects[this.id] ?? { left: 0, top: 0, width: 0, height: 0 };
      return { ...rect, right: rect.left + rect.width, bottom: rect.top + rect.height, x: rect.left, y: rect.top, toJSON: () => ({}) };
    };
  }

  const selected = (app: Awaited<ReturnType<typeof renderApp>>["app"]) => Array.from(app.store.getState().selectedCompNames).sort();
  const selectionArea = () => canvas().firstElementChild as HTMLElement;
  /** jsdom leaves pageX/pageY undefined, the selector reads them. */
  const mouseEvent = (target: Document | Element, type: string, point: { x: number; y: number }, button = 0) => {
    const event = new MouseEvent(type, { bubbles: true, clientX: point.x, clientY: point.y, button });
    Object.defineProperty(event, "pageX", { value: point.x });
    Object.defineProperty(event, "pageY", { value: point.y });
    act(() => {
      target.dispatchEvent(event);
    });
  };
  const drawBox = (area: HTMLElement, to: { x: number; y: number }, from = { x: 0, y: 0 }) => {
    mouseEvent(area, "mousedown", from);
    mouseEvent(document, "mousemove", to);
    mouseEvent(document, "mouseup", to);
  };

  async function renderTwo() {
    const rendered = await renderApp(TWO_TEXTS);
    await screen.findByText("NEAR");
    placeItems({ t1: { left: 10, top: 10, width: 50, height: 50 }, t2: { left: 600, top: 600, width: 50, height: 50 } });
    return rendered;
  }

  it("selects the comps that the box touches", async () => {
    const { app } = await renderTwo();
    drawBox(selectionArea(), { x: 100, y: 100 });
    expect(selected(app)).toEqual(["nearText"]);
  });

  it("selects all comps when the box covers them all", async () => {
    const { app } = await renderTwo();
    drawBox(selectionArea(), { x: 700, y: 700 });
    expect(selected(app)).toEqual(["farText", "nearText"]);
  });

  it("selects a comp whatever the corner the box is drawn from", async () => {
    const { app } = await renderTwo();
    drawBox(selectionArea(), { x: 560, y: 560 }, { x: 700, y: 700 });
    expect(selected(app)).toEqual(["farText"]);
  });

  it("selects nothing when the box touches no comp", async () => {
    const { app } = await renderTwo();
    drawBox(selectionArea(), { x: 300, y: 300 }, { x: 200, y: 200 });
    expect(selected(app)).toEqual([]);
  });

  it("a click on the empty canvas clears the selection", async () => {
    const { app } = await renderTwo();
    app.editorState().setSelectedCompNames(new Set(["nearText"]));
    mouseEvent(selectionArea(), "mousedown", { x: 400, y: 400 });
    mouseEvent(document, "mouseup", { x: 400, y: 400 });
    expect(selected(app)).toEqual([]);
  });

  it("shows the box while it is drawn and removes it when the mouse is released", async () => {
    await renderTwo();
    const box = () => Array.from(selectionArea().querySelectorAll<HTMLElement>("div")).filter((div) => div.style.background === "rgba(51, 119, 255, 0.1)");
    mouseEvent(selectionArea(), "mousedown", { x: 10, y: 20 });
    mouseEvent(document, "mousemove", { x: 110, y: 80 });
    expect(box()).toHaveLength(1);
    expect([box()[0].style.left, box()[0].style.top, box()[0].style.width, box()[0].style.height]).toEqual(["10px", "20px", "100px", "60px"]);
    mouseEvent(document, "mouseup", { x: 110, y: 80 });
    expect(box()).toHaveLength(0);
  });

  it("ignores the right mouse button", async () => {
    const { app } = await renderTwo();
    app.editorState().setSelectedCompNames(new Set(["farText"]));
    mouseEvent(selectionArea(), "mousedown", { x: 0, y: 0 }, 2);
    mouseEvent(document, "mousemove", { x: 100, y: 100 });
    mouseEvent(document, "mouseup", { x: 100, y: 100 });
    expect(selected(app)).toEqual(["farText"]);
  });

  it("does nothing on a mouse move without a button pressed first", async () => {
    const { app } = await renderTwo();
    mouseEvent(document, "mousemove", { x: 100, y: 100 });
    expect(selected(app)).toEqual([]);
  });
});
