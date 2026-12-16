// the helper comes first: it replaces the production store module with the test store before anything else imports it
import { mountAppRoot } from "test/compHarness.test.helpers";
import { act } from "@testing-library/react";
import { registerRestorer, restoreProperty } from "test/teardown.test.helpers";
import { CanvasContainerID } from "constants/domLocators";
import { DEFAULT_HOOK_NAMES } from "test/hooks/hooks.test.helpers";

const CANVAS_CLASS = "lowcoder-app-canvas";
const MOBILE_MAX_WIDTH = 767;
const TABLET_MIN_WIDTH = 768;
const TABLET_MAX_WIDTH = 1023;
const DESKTOP_MIN_WIDTH = 1024;
const WINDOW_HEIGHT = 700;
const MOBILE = { deviceType: "mobile", isMobile: true, isTablet: false, isDesktop: false };
const TABLET = { deviceType: "tablet", isMobile: false, isTablet: true, isDesktop: false };
const DESKTOP = { deviceType: "desktop", isMobile: false, isTablet: false, isDesktop: true };

function setWindowSize(width: number, height: number = WINDOW_HEIGHT) {
  Object.defineProperty(window, "innerWidth", { configurable: true, value: width });
  Object.defineProperty(window, "innerHeight", { configurable: true, value: height });
}

/** An element in the page whose `clientWidth` is `width` (jsdom has no layout). */
function addCanvas(attributes: { id?: string; className?: string }, width: number) {
  const element = document.createElement("div");
  if (attributes.id) element.id = attributes.id;
  if (attributes.className) element.className = attributes.className;
  Object.defineProperty(element, "clientWidth", { configurable: true, value: width });
  document.body.appendChild(element);
  registerRestorer(() => element.remove());
  return element;
}

/** Mounts an app with the default hooks, renders the screen info hook at this window size and returns what it exposes. */
async function mountScreenInfo(windowWidth: number) {
  restoreProperty(window, "innerWidth", Object.getOwnPropertyDescriptor(window, "innerWidth"));
  restoreProperty(window, "innerHeight", Object.getOwnPropertyDescriptor(window, "innerHeight"));
  setWindowSize(windowWidth);
  const app = await mountAppRoot({ ui: { items: {}, layout: {} }, hooks: [] } as any);
  const view = app.render({
    views: (root: any) => {
      const hook = Object.values(root.children.hooks.children).find(
        (h: any) => h.children.name.getView() === DEFAULT_HOOK_NAMES.screenInfo
      ) as any;
      return <>{hook.getView()}</>;
    },
  });
  await act(async () => {});
  return { app, view, exposed: () => (app.root().children.hooks as any).nameAndExposingInfo().screenInfo.propertyValue };
}

describe("screen info hook", () => {
  test("exposes the size of the window and its device type", async () => {
    const { exposed } = await mountScreenInfo(1280);

    expect(exposed()).toEqual({ width: 1280, height: WINDOW_HEIGHT, ...DESKTOP });
  });

  test.each([
    ["the widest mobile window", MOBILE_MAX_WIDTH, MOBILE],
    ["the narrowest tablet window", TABLET_MIN_WIDTH, TABLET],
    ["the widest tablet window", TABLET_MAX_WIDTH, TABLET],
    ["the narrowest desktop window", DESKTOP_MIN_WIDTH, DESKTOP],
    ["a very narrow window", 320, MOBILE],
  ])("%s (%d px wide) is of the type %j", async (_label, width, flags) => {
    const { exposed } = await mountScreenInfo(width);

    expect(exposed()).toMatchObject({ width, ...flags });
  });

  test("follows a resize of the window", async () => {
    const { exposed } = await mountScreenInfo(1280);

    act(() => {
      setWindowSize(600, 500);
      window.dispatchEvent(new Event("resize"));
    });

    expect(exposed()).toEqual({ width: 600, height: 500, ...MOBILE });
  });

  test("stops listening to the window when it unmounts", async () => {
    const added = jest.spyOn(window, "addEventListener");
    const removed = jest.spyOn(window, "removeEventListener");
    registerRestorer(() => {
      added.mockRestore();
      removed.mockRestore();
    });
    const { view } = await mountScreenInfo(1280);
    const registered = added.mock.calls.filter(([type]) => type === "resize").map(([, listener]) => listener);
    expect(registered.length).toBeGreaterThan(0);
    removed.mockClear();

    view.unmount();

    const unregistered = removed.mock.calls.filter(([type]) => type === "resize").map(([, listener]) => listener);
    expect(unregistered).toContain(registered[registered.length - 1]);
  });

  test("measures the canvas container instead of the window and exposes its width", async () => {
    addCanvas({ id: CanvasContainerID }, 700);

    const { exposed } = await mountScreenInfo(1400);

    expect(exposed()).toEqual({ width: 1400, height: WINDOW_HEIGHT, canvasWidth: 700, ...MOBILE });
  });

  test("falls back to the app canvas when the container has no width", async () => {
    addCanvas({ id: CanvasContainerID }, 0);
    addCanvas({ className: CANVAS_CLASS }, 900);

    const { exposed } = await mountScreenInfo(1400);

    expect(exposed()).toEqual({ width: 1400, height: WINDOW_HEIGHT, canvasWidth: 900, ...TABLET });
  });

  test("prefers the container over the app canvas when both have a width", async () => {
    addCanvas({ id: CanvasContainerID }, 1100);
    addCanvas({ className: CANVAS_CLASS }, 500);

    const { exposed } = await mountScreenInfo(400);

    expect(exposed()).toMatchObject({ canvasWidth: 1100, ...DESKTOP });
  });

  test("uses the window width when neither canvas has a width", async () => {
    addCanvas({ id: CanvasContainerID }, 0);

    const { exposed } = await mountScreenInfo(500);

    expect(exposed().canvasWidth).toBeUndefined();
    expect(exposed()).toMatchObject({ width: 500, ...MOBILE });
  });
});
