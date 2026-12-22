import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { draggingUtils } from "layout";
import { registerRestorer } from "test/teardown.test.helpers";
import { appDsl, gridItem, renderApp, simpleContainerData, installFakeClock } from "./containerFixtures.test.helpers";

const CONTAINER_ID = "c1";
const CONTAINER_NAME = "container1";

function containerDsl(container: Record<string, unknown>) {
  return appDsl([gridItem(CONTAINER_ID, "container", CONTAINER_NAME, { container })]);
}

const HEADER = simpleContainerData([{ id: "h1", name: "headText", text: "HEAD-TEXT" }]);
const BODY = simpleContainerData([
  { id: "b1", name: "bodyText", text: "BODY-TEXT" },
  { id: "b2", name: "bodyText2", text: "BODY-TEXT-2" },
]);
const FOOTER = simpleContainerData([{ id: "f1", name: "footText", text: "FOOT-TEXT" }]);
const FULL = { showHeader: true, showBody: true, showFooter: true, header: HEADER, body: { 0: { view: BODY } }, footer: FOOTER };

/** The time a drag over a grid needs before its placeholder settles and a drop is accepted. */
const DRAG_SETTLE_MS = 200;

describe("container with header, body and footer", () => {
  it.each([false, true])("renders the children of all three areas (readOnly=%s)", async (readOnly) => {
    await renderApp(containerDsl(FULL), { readOnly });
    expect(await screen.findByText("HEAD-TEXT")).toBeTruthy();
    expect(screen.getByText("BODY-TEXT")).toBeTruthy();
    expect(screen.getByText("FOOT-TEXT")).toBeTruthy();
  });

  it("does not render the header or the footer when they are switched off", async () => {
    await renderApp(containerDsl({ ...FULL, showHeader: false, showFooter: false }));
    expect(await screen.findByText("BODY-TEXT")).toBeTruthy();
    expect(screen.queryByText("HEAD-TEXT")).toBeNull();
    expect(screen.queryByText("FOOT-TEXT")).toBeNull();
  });

  it("still renders the body when header, body and footer are all switched off", async () => {
    await renderApp(containerDsl({ ...FULL, showHeader: false, showBody: false, showFooter: false }));
    expect(await screen.findByText("BODY-TEXT")).toBeTruthy();
  });

  it("does not render the body when it is off but another area is on", async () => {
    await renderApp(containerDsl({ ...FULL, showBody: false }));
    expect(await screen.findByText("HEAD-TEXT")).toBeTruthy();
    expect(screen.queryByText("BODY-TEXT")).toBeNull();
  });
});

// A user moves the pointer over a comp before clicking it. The wrapper of a comp keeps its click handler in a memo that is
// refreshed by hover or selection changes (`layout/compSelectionWrapper.tsx`, `selectableDivProps`), so the tests hover first,
// as a real pointer does, instead of firing a bare click. The mouse-over handler sits on a descendant of the grid item's
// element (the one with the grid key as id), so the event is fired on the comp's own view.
function hoverComp(text: string) {
  fireEvent.mouseOver(screen.getByText(text));
}

function clickAsUser(text: string, init: MouseEventInit = {}) {
  hoverComp(text);
  fireEvent.click(screen.getByText(text), init);
}

describe("selecting grid items", () => {
  const selected = (app: Awaited<ReturnType<typeof renderApp>>["app"]) =>
    Array.from(app.store.getState().selectedCompNames).sort();

  it("a click selects the clicked comp and replaces the previous selection", async () => {
    const { app } = await renderApp(containerDsl(FULL));
    await screen.findByText("BODY-TEXT");
    clickAsUser("BODY-TEXT");
    expect(selected(app)).toEqual(["bodyText"]);
    clickAsUser("BODY-TEXT-2");
    expect(selected(app)).toEqual(["bodyText2"]);
  });

  it("a shift-click adds a comp of the same container to the selection", async () => {
    const { app } = await renderApp(containerDsl(FULL));
    await screen.findByText("BODY-TEXT");
    clickAsUser("BODY-TEXT");
    clickAsUser("BODY-TEXT-2", { shiftKey: true });
    expect(selected(app)).toEqual(["bodyText", "bodyText2"]);
  });

  it("a shift-click on a selected comp removes it from the selection once the pointer has re-entered it", async () => {
    const { app } = await renderApp(containerDsl(FULL));
    await screen.findByText("BODY-TEXT");
    clickAsUser("BODY-TEXT");
    clickAsUser("BODY-TEXT-2", { shiftKey: true });
    // leaving and entering again refreshes the wrapper's click handler with the current selection
    fireEvent.mouseOut(screen.getByText("BODY-TEXT-2"));
    clickAsUser("BODY-TEXT-2", { shiftKey: true });
    expect(selected(app)).toEqual(["bodyText"]);
  });

  it("a shift-click does not add a comp when the selection holds comps of another container", async () => {
    const { app } = await renderApp(containerDsl(FULL));
    await screen.findByText("HEAD-TEXT");
    clickAsUser("HEAD-TEXT");
    // the enclosing container's own wrapper is hovered too, as the pointer entered the container before the child
    fireEvent.mouseOver(document.getElementById(CONTAINER_ID)!.firstElementChild!);
    clickAsUser("BODY-TEXT", { shiftKey: true });
    expect(selected(app)).toEqual(["headText"]);
  });

  it("is not possible in read-only mode", async () => {
    const { app } = await renderApp(containerDsl(FULL), { readOnly: true });
    await screen.findByText("BODY-TEXT");
    clickAsUser("BODY-TEXT");
    expect(selected(app)).toEqual([]);
  });

  describe("a shift-click on a comp that was just added to the selection", () => {
    let app: Awaited<ReturnType<typeof renderApp>>["app"];

    let beforeThirdClick: string[];
    let afterThirdClick: string[];

    beforeEach(async () => {
      ({ app } = await renderApp(containerDsl(FULL)));
      await screen.findByText("BODY-TEXT");
      clickAsUser("BODY-TEXT");
      clickAsUser("BODY-TEXT-2", { shiftKey: true });
      beforeThirdClick = selected(app);
      fireEvent.click(screen.getByText("BODY-TEXT-2"), { shiftKey: true });
      afterThirdClick = selected(app);
    });

    it("precondition: both comps were selected right before the third click", () => {
      expect(beforeThirdClick).toEqual(["bodyText", "bodyText2"]);
    });

    it("precondition: the third click selects something, a comp or its container, and never ends up with both comps", () => {
      expect(afterThirdClick.length).toBeGreaterThan(0);
      expect(afterThirdClick).not.toEqual(["bodyText", "bodyText2"]);
    });

    // COV-DEF-151: a shift-click on a comp that was just added to the selection, with the pointer not moved, selects the
    // enclosing container instead of removing the comp (plans/coverage-defects.md)
    it.failing("COV-DEF-151 removes it from the selection again without the pointer leaving it", () => {
      expect(afterThirdClick).toEqual(["bodyText"]);
    });
  });
});

describe("dropping a comp from the component panel", () => {
  // the grid reads what is being dragged from this shared object, which the real drag source fills
  function dragging(data: Record<string, unknown>) {
    Object.entries(data).forEach(([key, value]) => draggingUtils.setData(key, value));
    registerRestorer(() => draggingUtils.clearData());
  }

  /** The grids of the app, outermost first: the canvas, then the container's body. */
  const grids = () => Array.from(document.querySelectorAll<HTMLElement>(".react-grid-layout"));

  function dropOn(grid: HTMLElement) {
    fireEvent.dragEnter(grid);
    fireEvent.dragOver(grid, { clientX: 20, clientY: 20 });
    fireEvent.drop(grid, { clientX: 20, clientY: 20 });
  }

  const rootItems = (app: Awaited<ReturnType<typeof renderApp>>["app"]) =>
    Object.values(app.root().children.ui.getAllCompItems()).map((item: any) => item.children.name.getView());
  const containerItems = (app: Awaited<ReturnType<typeof renderApp>>["app"]) =>
    Object.values((app.root().children.ui.getAllCompItems()[CONTAINER_ID].children.comp as any).getCompTree().items).map((item: any) =>
      item.children.name.getView()
    );
  const bodyOnly = { showHeader: false, showFooter: false, body: { 0: { view: simpleContainerData([{ id: "b1", name: "bodyText", text: "BODY-TEXT" }]) } } };

  it("adds a new comp of the dragged type to the container that it is dropped on, and selects it", async () => {
    const { app } = await renderApp(containerDsl(bodyOnly));
    await screen.findByText("BODY-TEXT");
    dragging({ compType: "text" });
    dropOn(grids()[1]);
    await waitFor(() => expect(containerItems(app)).toContain("text1"));
    expect(containerItems(app).sort()).toEqual(["bodyText", "text1"]);
    expect(Array.from(app.store.getState().selectedCompNames)).toEqual(["text1"]);
    expect(app.store.getState().isDragging).toBe(false);
  });

  it("adds it to the app itself when it is dropped on the canvas", async () => {
    const { app } = await renderApp(containerDsl(bodyOnly));
    await screen.findByText("BODY-TEXT");
    dragging({ compType: "text" });
    dropOn(grids()[0]);
    await waitFor(() => expect(rootItems(app)).toContain("text1"));
    expect(containerItems(app)).not.toContain("text1");
  });

  it("names the new comp after the comps that exist, so that names stay unique", async () => {
    const { app } = await renderApp(containerDsl(bodyOnly));
    await screen.findByText("BODY-TEXT");
    dragging({ compType: "text" });
    dropOn(grids()[1]);
    await waitFor(() => expect(containerItems(app)).toContain("text1"));
    dragging({ compType: "text" });
    dropOn(grids()[1]);
    await waitFor(() => expect(containerItems(app)).toContain("text2"));
  });

  it("gives the new comp the initial value the drag brings along", async () => {
    const { app } = await renderApp(containerDsl(bodyOnly));
    await screen.findByText("BODY-TEXT");
    dragging({ compType: "text", compInitialValue: { text: "PRESET-TEXT" } });
    dropOn(grids()[1]);
    expect(await screen.findByText("PRESET-TEXT")).toBeTruthy();
    expect(containerItems(app)).toContain("text1");
  });

  it("gives the new comp the default value of its type when the drag brings none", async () => {
    const { app } = await renderApp(containerDsl(bodyOnly));
    await screen.findByText("BODY-TEXT");
    dragging({ compType: "container" });
    dropOn(grids()[1]);
    await waitFor(() => expect(containerItems(app)).toContain("container2"));
  });

  it("gives the new comp the size of the drag when it brings one", async () => {
    const { app } = await renderApp(containerDsl(bodyOnly));
    await screen.findByText("BODY-TEXT");
    dragging({ compType: "text", compLayout: { w: 7, h: 4 } });
    dropOn(grids()[1]);
    await waitFor(() => expect(containerItems(app)).toContain("text1"));
    const comp = app.root().children.ui.getAllCompItems()[CONTAINER_ID].children.comp as any;
    const layout = Object.values(comp.children.container.children.body.getView()["0"].children.view.children.layout.getView()) as any[];
    const added = layout.find((item) => item.i !== "b1");
    expect([added.w, added.h]).toEqual([7, 4]);
  });

  it("puts a comp dropped after others last in the order of the container", async () => {
    const { app } = await renderApp(containerDsl(bodyOnly));
    await screen.findByText("BODY-TEXT");
    dragging({ compType: "text" });
    dropOn(grids()[1]);
    await waitFor(() => expect(containerItems(app)).toContain("text1"));
    const comp = app.root().children.ui.getAllCompItems()[CONTAINER_ID].children.comp as any;
    const layout = Object.values(comp.children.container.children.body.getView()["0"].children.view.children.layout.getView()) as any[];
    const pos = (key: string) => layout.find((item) => item.i === key)?.pos;
    const addedKey = layout.find((item) => item.i !== "b1").i;
    expect(pos(addedKey)).toBeGreaterThan(pos("b1") ?? 0);
  });

  it("a dragged comp that is a hook (a modal) becomes a hook of the app and is selected", async () => {
    const { app } = await renderApp(containerDsl(bodyOnly));
    await screen.findByText("BODY-TEXT");
    dragging({ compType: "modal" });
    dropOn(grids()[1]);
    await waitFor(() => expect(Array.from(app.store.getState().selectedCompNames)).toEqual(["modal1"]));
    const hooks = Object.values(app.root().children.hooks.children).map((hook: any) => hook.children.name.getView());
    expect(hooks).toContain("modal1");
    expect(containerItems(app)).not.toContain("modal1");
  });

  it("a drop of nothing adds nothing and ends the dragging state", async () => {
    const { app } = await renderApp(containerDsl(bodyOnly));
    await screen.findByText("BODY-TEXT");
    const before = rootItems(app);
    fireEvent.dragOver(grids()[1], { clientX: 20, clientY: 20 });
    fireEvent.drop(grids()[1], { clientX: 20, clientY: 20 });
    expect(rootItems(app)).toEqual(before);
    expect(app.store.getState().isDragging).toBe(false);
  });

  it("does not accept a drop in a read-only app", async () => {
    const { app } = await renderApp(containerDsl(bodyOnly), { readOnly: true });
    await screen.findByText("BODY-TEXT");
    const before = rootItems(app);
    dragging({ compType: "text" });
    dropOn(grids()[1]);
    await act(async () => {});
    expect(rootItems(app)).toEqual(before);
    expect(app.store.getState().isDragging).toBe(false);
  });
});

describe("moving an existing comp by dragging it", () => {
  const dataTransfer = (dropEffect = "move") => ({
    setDragImage: jest.fn(),
    dropEffect,
    effectAllowed: "all",
    setData: jest.fn(),
    getData: jest.fn(),
  });
  const grids = () => Array.from(document.querySelectorAll<HTMLElement>(".react-grid-layout"));
  const source = () => document.querySelector<HTMLElement>('[data-comp-name="bodyText"]')!;
  const names = (items: Record<string, any>) => Object.values(items).map((item) => item.children.name.getView());
  const topLevel = (app: Awaited<ReturnType<typeof renderApp>>["app"]) => names((app.root().children.ui as any).getTopCompItems());
  const inContainer = (app: Awaited<ReturnType<typeof renderApp>>["app"]) =>
    names((app.root().children.ui.getAllCompItems()[CONTAINER_ID].children.comp as any).getCompTree().items);

  async function renderMovable() {
    registerRestorer(() => draggingUtils.clearData());
    const rendered = await renderApp(
      containerDsl({ showHeader: false, showFooter: false, body: { 0: { view: simpleContainerData([{ id: "b1", name: "bodyText", text: "MOVE-ME" }]) } } }),
      { elementHeight: 600 }
    );
    await screen.findByText("MOVE-ME");
    return rendered;
  }

  /** The drag events of a browser, in their order: start, drag, over the target, drop, end. */
  async function drag(target: HTMLElement, dropEffect = "move") {
    const advance = installFakeClock();
    fireEvent.dragStart(source(), { dataTransfer: dataTransfer(), clientX: 10, clientY: 10 });
    fireEvent.drag(source(), { dataTransfer: dataTransfer(), clientX: 30, clientY: 300 });
    fireEvent.dragEnter(target);
    fireEvent.dragOver(target, { dataTransfer: dataTransfer(), clientX: 30, clientY: 300 });
    await advance(DRAG_SETTLE_MS);
    fireEvent.drop(target, { dataTransfer: dataTransfer(dropEffect), clientX: 30, clientY: 300 });
    fireEvent.dragEnd(source(), { dataTransfer: dataTransfer(dropEffect) });
  }

  it("starting to drag a comp selects it and starts the dragging state", async () => {
    const { app } = await renderMovable();
    fireEvent.dragStart(source(), { dataTransfer: dataTransfer(), clientX: 10, clientY: 10 });
    expect(app.store.getState().isDragging).toBe(true);
    expect(Array.from(app.store.getState().selectedCompNames)).toEqual(["bodyText"]);
  });

  it("dropping it on the canvas moves it out of the container into the app", async () => {
    const { app } = await renderMovable();
    await drag(grids()[0]);
    await waitFor(() => expect(topLevel(app)).toContain("bodyText"));
    await act(async () => {
      app.flush();
    });
    expect(inContainer(app)).toEqual([]);
    expect(topLevel(app).sort()).toEqual(["bodyText", "container1"]);
    expect(screen.getByText("MOVE-ME")).toBeTruthy();
  });

  it("a drop that the browser reports as cancelled (drop effect none) leaves it where it was", async () => {
    const { app } = await renderMovable();
    await drag(grids()[1], "none");
    await act(async () => {
      app.flush();
    });
    expect(inContainer(app)).toEqual(["bodyText"]);
    expect(topLevel(app)).toEqual(["container1"]);
  });
});

describe("measuring the grid", () => {
  const RESIZE_WAIT_MS = 3000;
  const bodyPositionParams = (app: Awaited<ReturnType<typeof renderApp>>["app"]) =>
    (app.root().children.ui.getAllCompItems()[CONTAINER_ID].children.comp as any).children.container.children.body
      .getView()["0"].children.view.children.positionParams.getView();
  const dsl = () => containerDsl({ showHeader: false, showFooter: false, body: { 0: { view: simpleContainerData([{ id: "b1", name: "bodyText", text: "MEASURED" }]) } } });

  it("records the width of the grid as its position params a second after it was measured", async () => {
    const { app } = await renderApp(dsl(), { elementHeight: 600 });
    await screen.findByText("MEASURED");
    await waitFor(
      () => {
        app.flush();
        expect(bodyPositionParams(app).containerWidth).toBe(800);
      },
      { timeout: RESIZE_WAIT_MS }
    );
    expect(bodyPositionParams(app)).toMatchObject({ cols: 24, margin: [0, 0], containerPadding: [0, 0] });
  });

  it("records the last width when the grid is resized again before the second has passed", async () => {
    const { app, sizes } = await renderApp(dsl(), { elementHeight: 600 });
    await screen.findByText("MEASURED");
    const grid = document.querySelectorAll<HTMLElement>(".react-grid-layout")[1];
    sizes.resize(grid, 500);
    sizes.resize(grid, 640);
    await waitFor(
      () => {
        app.flush();
        expect(bodyPositionParams(app).containerWidth).toBe(640);
      },
      { timeout: RESIZE_WAIT_MS }
    );
  });

  it("ignores a measurement without a height", async () => {
    const advance = installFakeClock();
    const { app, sizes } = await renderApp(dsl());
    await screen.findByText("MEASURED");
    const widthBefore = bodyPositionParams(app).containerWidth;
    sizes.resize(document.querySelectorAll<HTMLElement>(".react-grid-layout")[1], 640);
    await advance(RESIZE_WAIT_MS);
    app.flush();
    expect(bodyPositionParams(app).containerWidth).toBe(widthBefore);
    expect(widthBefore).not.toBe(640);
  });
});
