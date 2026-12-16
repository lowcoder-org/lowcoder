// the helper comes first: it replaces the production store module with the test store before anything else imports it
import { mountAppRoot, renderPropertyView } from "test/compHarness.test.helpers";
import copy from "copy-to-clipboard";
import { Route } from "react-router-dom";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { DrawerComp } from "./drawerComp";
import { stubElementSizes, stubMatchMedia } from "test/browser.test.helpers";
import { registerRestorer } from "test/teardown.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { firedEvents, recordedEvents } from "test/displayComps/displayComps.test.helpers";
import { trans } from "i18n";
import { JSONObject } from "util/jsonTypes";
import { CanvasContainerID } from "constants/domLocators";
import {
  COLD_RENDER_TIMEOUT_MS,
  cssRulesOf,
  ownCssOf,
  DRAWER_CHILD_NAME,
  DRAWER_NAME,
  hookNamed,
  overlayHooksDsl,
  runMethod,
} from "test/hooks/hooks.test.helpers";

jest.mock("copy-to-clipboard");

const OBSERVED_WIDTH_PX = 800;
const DRAWER_TEXT = "in drawer";
/** The `top` declaration of the close button's rule (not `margin-top` and the like). */
const TOP_DECLARATION = /(?:^|[\s{;])top: \d+px;/;
const DRAG_PX = 60;
const EXTRA_DRAG_PX = 40;
const CLOSE_ICON_CLASS = "anticon-close";
type App = Awaited<ReturnType<typeof mountAppRoot>>;

beforeEach(() => {
  stubMatchMedia(false);
  stubElementSizes(OBSERVED_WIDTH_PX);
});

/** Renders the view as the page of an application in this view mode (`/apps/<id>/<viewMode>`). */
const inViewMode = (viewMode: string, node: React.ReactNode) => (
  <Route
    path="/apps/:applicationId/:viewMode"
    location={{ pathname: `/apps/app-1/${viewMode}`, search: "", hash: "", state: undefined }}
  >
    {node}
  </Route>
);

/** An app whose drawer hook has the given settings; the drawer holds a button named `DRAWER_CHILD_NAME`. */
async function mountDrawer(settings: Record<string, unknown> = {}, options: { visible?: boolean; viewMode?: string } = {}) {
  const dsl: any = overlayHooksDsl(options.visible ?? true);
  const drawer = dsl.hooks.find((hook: any) => hook.name === DRAWER_NAME);
  drawer.comp = { ...drawer.comp, onEvent: recordedEvents("open", "close"), ...settings };
  const app = await mountAppRoot(dsl);
  const view = app.render({
    views: (root: any) => {
      const drawerView = <div data-testid="drawer-host">{hookNamed(root, DRAWER_NAME).getView()}</div>;
      return options.viewMode ? inViewMode(options.viewMode, drawerView) : drawerView;
    },
  });
  await act(async () => {});
  return { app, view };
}

const drawerComp = (app: App) => hookNamed(app.root(), DRAWER_NAME).children.comp;
const isVisible = (app: App) => drawerComp(app).children.visible.getView().value;
/** What the drawer exposes to the rest of the app as `drawer1.visible`. */
const exposedVisible = (app: App) => (app.root().children.hooks as any).nameAndExposingInfo()[DRAWER_NAME].propertyValue.visible;
const drawer = () => document.querySelector(".ant-drawer") as HTMLElement | null;
const panel = () => document.querySelector(".ant-drawer-content-wrapper") as HTMLElement;
/** The close button the drawer draws in its body (the antd header close button is turned off). */
const closeButton = () =>
  (Array.from(document.querySelectorAll(".ant-drawer-body button")) as HTMLElement[]).find((button) => !button.textContent) ?? null;
const resizeHandles = () => Array.from(document.querySelectorAll(".react-resizable-handle")) as HTMLElement[];

describe("drawer hook: visibility", () => {
  test("shows nothing while it is not visible", async () => {
    await mountDrawer({}, { visible: false });

    expect(drawer()).toBeNull();
    expect(screen.queryByText(DRAWER_TEXT)).not.toBeInTheDocument();
  }, COLD_RENDER_TIMEOUT_MS);

  test("shows its title and the comps it holds when visible", async () => {
    await mountDrawer({ title: "Filters" });

    expect(await screen.findByText(DRAWER_TEXT)).toBeInTheDocument();
    expect(screen.getByText("Filters")).toBeInTheDocument();
  }, COLD_RENDER_TIMEOUT_MS);

  test("the openDrawer and closeDrawer methods change what it exposes and shows", async () => {
    const { app } = await mountDrawer({}, { visible: false });
    expect(isVisible(app)).toBe(false);

    act(() => {
      runMethod(drawerComp(app), "openDrawer");
    });
    expect(isVisible(app)).toBe(true);
    expect(exposedVisible(app)).toBe(true);
    expect(await screen.findByText(DRAWER_TEXT)).toBeInTheDocument();

    act(() => {
      runMethod(drawerComp(app), "closeDrawer");
    });
    expect(isVisible(app)).toBe(false);
    expect(exposedVisible(app)).toBe(false);
    await waitFor(() => expect(drawer()?.classList.contains("ant-drawer-open")).toBe(false));
  }, COLD_RENDER_TIMEOUT_MS);

  test("appends to the canvas container when the page has one", async () => {
    const canvas = document.createElement("div");
    canvas.id = CanvasContainerID;
    document.body.appendChild(canvas);
    registerRestorer(() => canvas.remove());

    await mountDrawer();

    await screen.findByText(DRAWER_TEXT);
    expect(canvas.querySelector(".ant-drawer")).not.toBeNull();
  }, COLD_RENDER_TIMEOUT_MS);

  test("appends to the body when there is no canvas container", async () => {
    await mountDrawer();

    await screen.findByText(DRAWER_TEXT);
    expect(drawer()?.parentElement).toBe(document.body);
  }, COLD_RENDER_TIMEOUT_MS);

  test("takes the layer from zIndex", async () => {
    await mountDrawer({ zIndex: 2345 });
    await screen.findByText(DRAWER_TEXT);

    expect(drawer()?.style.zIndex).toBe("2345");
  }, COLD_RENDER_TIMEOUT_MS);
});

describe("drawer hook: events and closing", () => {
  test("raises the open event once the drawer has opened", async () => {
    await mountDrawer();

    await waitFor(() => expect(firedEvents()).toEqual(["open"]));
  }, COLD_RENDER_TIMEOUT_MS);

  test("the close button closes it and raises the close event", async () => {
    const user = setupUser();
    const { app } = await mountDrawer();
    await screen.findByText(DRAWER_TEXT);
    await waitFor(() => expect(firedEvents()).toEqual(["open"]));

    await user.click(closeButton() as HTMLElement);

    expect(isVisible(app)).toBe(false);
    expect(firedEvents()).toEqual(["open", "close"]);
  }, COLD_RENDER_TIMEOUT_MS);

  test("a click on the mask closes it by default and raises the close event", async () => {
    const { app } = await mountDrawer();
    await screen.findByText(DRAWER_TEXT);

    fireEvent.click(document.querySelector(".ant-drawer-mask") as HTMLElement);

    expect(isVisible(app)).toBe(false);
    expect(firedEvents()).toContain("close");
  }, COLD_RENDER_TIMEOUT_MS);

  test("a click on the mask does nothing when maskClosable is off", async () => {
    const { app } = await mountDrawer({ maskClosable: "false" });
    await screen.findByText(DRAWER_TEXT);

    fireEvent.click(document.querySelector(".ant-drawer-mask") as HTMLElement);

    expect(isVisible(app)).toBe(true);
  }, COLD_RENDER_TIMEOUT_MS);

  /** antd's drawer closes on the keydown of the Escape key (key code 27) on its panel. */
  const pressEscape = () => fireEvent.keyDown(document.querySelector(".ant-drawer-content") as HTMLElement, { key: "Escape", keyCode: 27 });

  test("the Escape key closes it", async () => {
    const { app } = await mountDrawer();
    await screen.findByText(DRAWER_TEXT);

    pressEscape();

    expect(isVisible(app)).toBe(false);
  }, COLD_RENDER_TIMEOUT_MS);

  test("the Escape key does nothing when escapeClosable is off", async () => {
    const { app } = await mountDrawer({ escapeClosable: "false" });
    await screen.findByText(DRAWER_TEXT);

    pressEscape();

    expect(isVisible(app)).toBe(true);
  }, COLD_RENDER_TIMEOUT_MS);

  test("without the close button it can still be closed from outside, and the close event is raised", async () => {
    const { app } = await mountDrawer({ toggleClose: "false" });
    await screen.findByText(DRAWER_TEXT);
    expect(closeButton()).toBeNull();

    fireEvent.click(document.querySelector(".ant-drawer-mask") as HTMLElement);

    expect(isVisible(app)).toBe(false);
    expect(firedEvents()).toContain("close");
  }, COLD_RENDER_TIMEOUT_MS);

  test("the mask keeps antd's own background by default", async () => {
    await mountDrawer();
    await screen.findByText(DRAWER_TEXT);

    expect((document.querySelector(".ant-drawer-mask") as HTMLElement).style.background).toBe("");
  }, COLD_RENDER_TIMEOUT_MS);

  test("showMask off draws the mask transparent", async () => {
    await mountDrawer({ showMask: "false" });
    await screen.findByText(DRAWER_TEXT);

    expect((document.querySelector(".ant-drawer-mask") as HTMLElement).style.background).toBe("transparent");
  }, COLD_RENDER_TIMEOUT_MS);
});

describe("drawer hook: close icon", () => {
  test("draws the default cross", async () => {
    await mountDrawer();
    await screen.findByText(DRAWER_TEXT);

    expect(closeButton()?.querySelector(`.${CLOSE_ICON_CLASS}`)).not.toBeNull();
  }, COLD_RENDER_TIMEOUT_MS);

  test("draws the icon of closeIcon instead when one is set", async () => {
    await mountDrawer({ closeIcon: "/icon:antd/starfilled" });
    await screen.findByText(DRAWER_TEXT);

    expect(closeButton()?.querySelector(".anticon-star")).not.toBeNull();
    expect(closeButton()?.querySelector(`.${CLOSE_ICON_CLASS}`)).toBeNull();
  }, COLD_RENDER_TIMEOUT_MS);
});

describe("drawer hook: styling the close button and the scrollbar", () => {
  test.each([
    ["is on the left by default", {}, "left: 0;"],
    ["moves to the right with closePosition", { closePosition: "right" }, "right: 0;"],
  ])("the close button %s", async (_label, settings, declaration) => {
    await mountDrawer(settings);
    await screen.findByText(DRAWER_TEXT);

    expect(cssRulesOf(closeButton() as HTMLElement)).toContain(declaration);
    expect(cssRulesOf(closeButton() as HTMLElement)).not.toContain(declaration.startsWith("left") ? "right: 0;" : "left: 0;");
  }, COLD_RENDER_TIMEOUT_MS);

  test.each([
    ["is shown by default", {}, "block"],
    ["is hidden when drawerScrollbar is off", { drawerScrollbar: "false" }, "none"],
  ])("the scrollbar of the grid %s", async (_label, settings, display) => {
    await mountDrawer(settings);
    await screen.findByText(DRAWER_TEXT);

    expect(cssRulesOf(document.querySelector(".ant-drawer-content") as HTMLElement)).toMatch(new RegExp(`::-webkit-scrollbar ?\\{ ?display: ${display};`));
  }, COLD_RENDER_TIMEOUT_MS);

  test("the close button sits 2px from the top of a drawer that has a title", async () => {
    await mountDrawer({ title: "Filters" });
    await screen.findByText(DRAWER_TEXT);

    expect(ownCssOf(closeButton() as HTMLElement)).toMatch(/(?:^|[\s{;])top: 2px;/);
  }, COLD_RENDER_TIMEOUT_MS);

  // COV-DEF-629: the close button of a drawer without a title is placed as if there were one (plans/coverage-defects.md)
  describe("a drawer without a title", () => {
    beforeEach(async () => {
      await mountDrawer({ title: "" });
      await screen.findByText(DRAWER_TEXT);
    }, COLD_RENDER_TIMEOUT_MS);

    it("draws its close button with a top position of its own", () => {
      expect(ownCssOf(closeButton() as HTMLElement)).toMatch(TOP_DECLARATION);
    });

    it.failing("COV-DEF-629 draws its close button at the very top (0px)", () => {
      expect(ownCssOf(closeButton() as HTMLElement)).toMatch(/(?:^|[\s{;])top: 0px;/);
    });
  });
});

describe("drawer hook: autoHeight of the comp", () => {
  test("is false whatever the height setting says, as a drawer is no grid item that grows with its content", async () => {
    const { app } = await mountDrawer({ autoHeight: "auto" });

    expect(drawerComp(app).children.autoHeight.getView()).toBe(true);
    expect(drawerComp(app).autoHeight()).toBe(false);
  }, COLD_RENDER_TIMEOUT_MS);
});

describe("drawer hook: size", () => {
  test("is 378px wide by default", async () => {
    await mountDrawer();
    await screen.findByText(DRAWER_TEXT);

    expect(panel().style.width).toBe("378px");
  }, COLD_RENDER_TIMEOUT_MS);

  test.each([
    ["a number as pixels", "500", "500px"],
    ["a length as it is", "40vw", "40vw"],
  ])("takes %s for the width", async (_label, width, expected) => {
    await mountDrawer({ width });
    await screen.findByText(DRAWER_TEXT);

    expect(panel().style.width).toBe(expected);
  }, COLD_RENDER_TIMEOUT_MS);

  test("a top drawer of fixed height is 378px high unless given, and takes the given height", async () => {
    await mountDrawer({ placement: "top", autoHeight: "fixed" });
    await screen.findByText(DRAWER_TEXT);
    expect(panel().style.height).toBe("378px");
  }, COLD_RENDER_TIMEOUT_MS);

  test("a bottom drawer of fixed height takes the given height", async () => {
    await mountDrawer({ placement: "bottom", autoHeight: "fixed", height: "250" });
    await screen.findByText(DRAWER_TEXT);
    expect(panel().style.height).toBe("250px");
  }, COLD_RENDER_TIMEOUT_MS);

  test("a top drawer of automatic height has no height of its own", async () => {
    await mountDrawer({ placement: "top", autoHeight: "auto", height: "250" });
    await screen.findByText(DRAWER_TEXT);
    expect(panel().style.height).toBe("");
  }, COLD_RENDER_TIMEOUT_MS);

  test("opens on the side of its placement", async () => {
    await mountDrawer({ placement: "left" });
    await screen.findByText(DRAWER_TEXT);

    expect(drawer()?.className).toContain("ant-drawer-left");
  }, COLD_RENDER_TIMEOUT_MS);
});

describe("drawer hook: resizing", () => {
  test("a right drawer in the editor has one handle", async () => {
    await mountDrawer();
    await screen.findByText(DRAWER_TEXT);

    expect(resizeHandles()).toHaveLength(1);
  }, COLD_RENDER_TIMEOUT_MS);

  test("a top drawer of automatic height has none, and one of fixed height has one", async () => {
    const first = await mountDrawer({ placement: "top", autoHeight: "auto" });
    await screen.findByText(DRAWER_TEXT);
    expect(resizeHandles()).toHaveLength(0);
    first.view.unmount();

    await mountDrawer({ placement: "top", autoHeight: "fixed" });
    await screen.findByText(DRAWER_TEXT);
    expect(resizeHandles()).toHaveLength(1);
  }, COLD_RENDER_TIMEOUT_MS);

  test.each(["view", "preview"])("has no handle in the %s mode of a finished app", async (viewMode) => {
    await mountDrawer({}, { viewMode });
    await screen.findByText(DRAWER_TEXT);

    expect(resizeHandles()).toHaveLength(0);
  }, COLD_RENDER_TIMEOUT_MS);

  test("dragging the handle of a right drawer stores the new width", async () => {
    const user = setupUser();
    const { app } = await mountDrawer();
    await screen.findByText(DRAWER_TEXT);

    await user.pointer([
      { keys: "[MouseLeft>]", target: resizeHandles()[0], coords: { clientX: 100, clientY: 10 } },
      { coords: { clientX: 100 - DRAG_PX, clientY: 10 } },
      { keys: "[/MouseLeft]" },
    ]);

    expect(Number(drawerComp(app).children.width.toJsonValue())).toBe(OBSERVED_WIDTH_PX + DRAG_PX);
    expect(drawerComp(app).children.height.toJsonValue()).toBe("");
  }, COLD_RENDER_TIMEOUT_MS);

  test("dragging the handle of a bottom drawer stores the new height and leaves the width", async () => {
    const user = setupUser();
    const { app } = await mountDrawer({ placement: "bottom", autoHeight: "fixed" });
    await screen.findByText(DRAWER_TEXT);
    const dragUpBy = (dy: number) =>
      user.pointer([
        { keys: "[MouseLeft>]", target: resizeHandles()[0], coords: { clientX: 10, clientY: 100 } },
        { coords: { clientX: 10, clientY: 100 - dy } },
        { keys: "[/MouseLeft]" },
      ]);

    await dragUpBy(DRAG_PX);
    const afterShortDrag = Number(drawerComp(app).children.height.toJsonValue());
    await dragUpBy(DRAG_PX + EXTRA_DRAG_PX);
    const afterLongDrag = Number(drawerComp(app).children.height.toJsonValue());

    console.log("[drawer] height after short/long drag", afterShortDrag, afterLongDrag);
    expect(afterShortDrag).toBeGreaterThan(0);
    // the stored height follows the distance dragged
    expect(Math.abs(afterLongDrag - afterShortDrag)).toBe(EXTRA_DRAG_PX);
    expect(drawerComp(app).children.width.toJsonValue()).toBe("");
  }, COLD_RENDER_TIMEOUT_MS);
});

describe("drawer hook: property view", () => {
  async function renderPanel(value: Record<string, unknown>) {
    await renderPropertyView(DrawerComp, value as JSONObject);
    await screen.findByText(trans("drawer.placement"));
  }
  const has = (label: string) => screen.queryAllByText(label).length > 0;

  test("a side drawer offers the width and no height setting", async () => {
    await renderPanel({ placement: "right" });

    expect(has(trans("drawer.width"))).toBe(true);
    expect(has(trans("drawer.height"))).toBe(false);
    expect(has(trans("drawer.closePosition"))).toBe(true);
    expect(has(trans("prop.drawerScrollbar"))).toBe(true);
    expect(has(trans("prop.escapeClose"))).toBe(true);
    expect(has(trans("prop.zIndex"))).toBe(true);
  }, COLD_RENDER_TIMEOUT_MS);

  test("a top drawer offers the height setting of the height mode, and the height only when it is fixed", async () => {
    await renderPanel({ placement: "top", autoHeight: "fixed" });
    expect(has(trans("drawer.width"))).toBe(false);
    expect(has(trans("drawer.height"))).toBe(true);
  }, COLD_RENDER_TIMEOUT_MS);

  test("a top drawer of automatic height offers no height value", async () => {
    await renderPanel({ placement: "top", autoHeight: "auto" });
    expect(has(trans("drawer.width"))).toBe(false);
    expect(has(trans("drawer.height"))).toBe(false);
  }, COLD_RENDER_TIMEOUT_MS);

  test("the close icon is offered only with the close button enabled", async () => {
    await renderPanel({ toggleClose: "true" });
    expect(has(trans("drawer.closeIcon"))).toBe(true);
  }, COLD_RENDER_TIMEOUT_MS);

  test("a drawer without the close button has no close icon setting", async () => {
    await renderPanel({ toggleClose: "false" });
    expect(has(trans("drawer.closeIcon"))).toBe(false);
  }, COLD_RENDER_TIMEOUT_MS);

  test("the title alignment is offered only for a drawer with a title", async () => {
    await renderPanel({ title: "Filters" });
    expect(has(trans("drawer.titleAlign"))).toBe(true);
  }, COLD_RENDER_TIMEOUT_MS);

  test("a drawer without a title has no title alignment", async () => {
    await renderPanel({ title: "" });
    expect(has(trans("drawer.titleAlign"))).toBe(false);
  }, COLD_RENDER_TIMEOUT_MS);
});
