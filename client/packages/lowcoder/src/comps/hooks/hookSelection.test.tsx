// the helper comes first: it replaces the production store module with the test store before anything else imports it
import { mountAppRoot } from "test/compHarness.test.helpers";
import { selectCompsFromLeftPanel, shouldOpenOverlayOnCreate } from "./hookSelection";
import {
  hookNamed,
  DRAWER_CHILD_NAME,
  DRAWER_NAME,
  isOverlayVisible,
  MODAL_CHILD_NAME,
  MODAL_NAME,
  overlayHooksDsl,
  PAGE_BUTTON_NAME,
} from "test/hooks/hooks.test.helpers";

const MEETING_NAME = "meeting1";
const NESTED_CONTAINER_NAME = "nestedContainer";
const DEEP_BUTTON_NAME = "deepButton";
const names = (...selected: string[]) => new Set(selected);

async function mountOverlays(visible: boolean) {
  const app = await mountAppRoot(overlayHooksDsl(visible) as any);
  const select = (...selected: string[]) => selectCompsFromLeftPanel(app.editorState(), names(...selected));
  const visibility = () => ({
    drawer: isOverlayVisible(app.root(), DRAWER_NAME),
    modal: isOverlayVisible(app.root(), MODAL_NAME),
  });
  return { app, select, visibility };
}

describe("shouldOpenOverlayOnCreate", () => {
  test.each(["drawer", "modal"])("a new %s opens at once", (type) => {
    expect(shouldOpenOverlayOnCreate(type)).toBe(true);
  });

  test.each(["meeting", "toast", "chatController", "button", ""])("a new %j does not open", (type) => {
    expect(shouldOpenOverlayOnCreate(type)).toBe(false);
  });
});

describe("selectCompsFromLeftPanel", () => {
  test("records the selection with the left panel as its source", async () => {
    const { app, select } = await mountOverlays(false);

    select(PAGE_BUTTON_NAME);

    const state = app.store.getState();
    expect([...state.selectedCompNames]).toEqual([PAGE_BUTTON_NAME]);
    expect(state.selectSource).toBe("leftPanel");
  });

  test("selecting an overlay opens it and leaves the other one closed", async () => {
    const { select, visibility } = await mountOverlays(false);
    expect(visibility()).toEqual({ drawer: false, modal: false });

    select(DRAWER_NAME);

    expect(visibility()).toEqual({ drawer: true, modal: false });
  });

  test("selecting the other overlay closes the first and opens that one", async () => {
    const { select, visibility } = await mountOverlays(false);
    select(DRAWER_NAME);

    select(MODAL_NAME);

    expect(visibility()).toEqual({ drawer: false, modal: true });
  });

  test("selecting a comp inside an overlay opens that overlay and closes the other", async () => {
    const { select, visibility } = await mountOverlays(true);
    expect(visibility()).toEqual({ drawer: true, modal: true });

    select(MODAL_CHILD_NAME);
    expect(visibility()).toEqual({ drawer: false, modal: true });

    select(DRAWER_CHILD_NAME);
    expect(visibility()).toEqual({ drawer: true, modal: false });
  });

  test("selecting a comp of the page closes every overlay", async () => {
    const { select, visibility } = await mountOverlays(true);

    select(PAGE_BUTTON_NAME);

    expect(visibility()).toEqual({ drawer: false, modal: false });
  });

  test("selecting several comps records them but leaves the overlays as they are", async () => {
    const { app, select, visibility } = await mountOverlays(true);

    select(PAGE_BUTTON_NAME, DRAWER_NAME);

    expect([...app.store.getState().selectedCompNames].sort()).toEqual([DRAWER_NAME, PAGE_BUTTON_NAME].sort());
    expect(visibility()).toEqual({ drawer: true, modal: true });
  });

  test("an empty selection leaves the overlays as they are", async () => {
    const { select, visibility } = await mountOverlays(true);

    select();

    expect(visibility()).toEqual({ drawer: true, modal: true });
  });

  test("a selection of one empty name leaves the overlays as they are", async () => {
    const { select, visibility } = await mountOverlays(true);

    select("");

    expect(visibility()).toEqual({ drawer: true, modal: true });
  });

  test("selecting a name that no comp has closes every overlay", async () => {
    const { select, visibility } = await mountOverlays(true);

    select("noSuchComp");

    expect(visibility()).toEqual({ drawer: false, modal: false });
  });

  test("does not dispatch when every overlay already shows what the selection needs", async () => {
    const { app, select } = await mountOverlays(false);
    select(DRAWER_NAME);
    const dispatches = [DRAWER_NAME, MODAL_NAME].map((name) => {
      const visibleControl = hookNamed(app.root(), name).children.comp.children.visible;
      return jest.spyOn(visibleControl, "dispatch");
    });

    select(DRAWER_NAME);

    dispatches.forEach((dispatch) => expect(dispatch).not.toHaveBeenCalled());
    expect(isOverlayVisible(app.root(), DRAWER_NAME)).toBe(true);
  });

  test("a comp inside a container inside an overlay keeps that overlay open, and closes the other", async () => {
    const dsl: any = overlayHooksDsl(true);
    const modal = dsl.hooks.find((hook: any) => hook.name === MODAL_NAME);
    modal.comp.container = {
      items: {
        n1: {
          compType: "container",
          name: NESTED_CONTAINER_NAME,
          comp: {
            container: {
              items: { dp: { compType: "button", name: DEEP_BUTTON_NAME, comp: { text: "deep" } } },
              layout: { dp: { i: "dp", x: 0, y: 0, w: 6, h: 5 } },
            },
          },
        },
      },
      layout: { n1: { i: "n1", x: 0, y: 0, w: 12, h: 10 } },
    };
    const app = await mountAppRoot(dsl);

    selectCompsFromLeftPanel(app.editorState(), names(DEEP_BUTTON_NAME));

    expect(isOverlayVisible(app.root(), MODAL_NAME)).toBe(true);
    expect(isOverlayVisible(app.root(), DRAWER_NAME)).toBe(false);
  });

  test("a meeting hook that is not selected is left alone while the other overlays follow the selection", async () => {
    const dsl = overlayHooksDsl(true);
    dsl.hooks.push({ compType: "meeting", name: MEETING_NAME, comp: {} } as any);
    const app = await mountAppRoot(dsl as any);

    selectCompsFromLeftPanel(app.editorState(), names(DRAWER_NAME));

    expect(isOverlayVisible(app.root(), DRAWER_NAME)).toBe(true);
    expect(isOverlayVisible(app.root(), MODAL_NAME)).toBe(false);
  });

  test("selecting a meeting hook (a remote overlay without a visible control) closes the other overlays and does not throw", async () => {
    const dsl = overlayHooksDsl(true);
    dsl.hooks.push({ compType: "meeting", name: MEETING_NAME, comp: {} } as any);
    const app = await mountAppRoot(dsl as any);

    expect(() => selectCompsFromLeftPanel(app.editorState(), names(MEETING_NAME))).not.toThrow();

    expect(isOverlayVisible(app.root(), DRAWER_NAME)).toBe(false);
    expect(isOverlayVisible(app.root(), MODAL_NAME)).toBe(false);
    expect([...app.store.getState().selectedCompNames]).toEqual([MEETING_NAME]);
  });
});
