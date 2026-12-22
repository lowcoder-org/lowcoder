// the helper comes first: it replaces the production store module with the test store before anything else imports it
import { mountAppRoot, renderPropertyView } from "test/compHarness.test.helpers";
import copy from "copy-to-clipboard";
import { Route } from "react-router-dom";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { ModalComp } from "./modalComp";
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
  hookNamed,
  MODAL_CHILD_NAME,
  MODAL_NAME,
  overlayHooksDsl,
  runMethod,
} from "test/hooks/hooks.test.helpers";

jest.mock("copy-to-clipboard");

const OBSERVED_WIDTH_PX = 800;
/** Longest wait of a condition that depends on antd's open and close motion, under the load of the full suite. */
const WAIT_MS = 10000;
const DRAG_EAST_PX = 100;
const SHORT_DRAG_PX = 40;
const EXTRA_DRAG_PX = 40;
const MODAL_TEXT = "in modal";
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

/** An app whose modal hook has the given settings; the modal holds a button named `MODAL_CHILD_NAME`. */
async function mountModal(settings: Record<string, unknown> = {}, options: { visible?: boolean; viewMode?: string } = {}) {
  const dsl: any = overlayHooksDsl(options.visible ?? true);
  const modal = dsl.hooks.find((hook: any) => hook.name === MODAL_NAME);
  modal.comp = { ...modal.comp, onEvent: recordedEvents("open", "close"), ...settings };
  const app = await mountAppRoot(dsl);
  const view = app.render({
    views: (root: any) => {
      const modalView = <div data-testid="modal-host">{hookNamed(root, MODAL_NAME).getView()}</div>;
      return options.viewMode ? inViewMode(options.viewMode, modalView) : modalView;
    },
  });
  await act(async () => {});
  return { app, view };
}

const modalComp = (app: App) => hookNamed(app.root(), MODAL_NAME).children.comp;
const isVisible = (app: App) => modalComp(app).children.visible.getView().value;
const dialog = () => document.querySelector(".ant-modal") as HTMLElement | null;
const closeButton = () => document.querySelector(".ant-modal-close") as HTMLElement | null;
/** antd's dialog closes on the keydown of the Escape key (key code 27) on its wrapper. */
const pressEscape = () => fireEvent.keyDown(document.querySelector(".ant-modal-wrap") as HTMLElement, { key: "Escape", keyCode: 27 });
const resizeHandles = () => Array.from(document.querySelectorAll(".react-resizable-handle")) as HTMLElement[];

describe("modal hook: visibility", () => {
  test("shows nothing while it is not visible", async () => {
    await mountModal({}, { visible: false });

    expect(dialog()).toBeNull();
    expect(screen.queryByText(MODAL_TEXT)).not.toBeInTheDocument();
  }, COLD_RENDER_TIMEOUT_MS);

  test("shows its title and the comps it holds when visible", async () => {
    await mountModal({ title: "Order details" });

    expect(await screen.findByText(MODAL_TEXT)).toBeInTheDocument();
    expect(screen.getByText("Order details")).toBeInTheDocument();
    expect(dialog()).not.toBeNull();
  }, COLD_RENDER_TIMEOUT_MS);

  test("the openModal and closeModal methods change what it exposes and shows", async () => {
    const { app } = await mountModal({}, { visible: false });
    expect(isVisible(app)).toBe(false);

    act(() => {
      runMethod(modalComp(app), "openModal");
    });
    expect(isVisible(app)).toBe(true);
    expect(await screen.findByText(MODAL_TEXT)).toBeInTheDocument();

    act(() => {
      runMethod(modalComp(app), "closeModal");
    });
    expect(isVisible(app)).toBe(false);
    await waitFor(() => expect(screen.queryByText(MODAL_TEXT)).not.toBeInTheDocument());
  }, COLD_RENDER_TIMEOUT_MS);

  test("appends to the canvas container when the page has one, else to the body", async () => {
    const canvas = document.createElement("div");
    canvas.id = CanvasContainerID;
    document.body.appendChild(canvas);
    registerRestorer(() => canvas.remove());

    await mountModal();

    await screen.findByText(MODAL_TEXT);
    expect(canvas.querySelector(".ant-modal")).not.toBeNull();
  }, COLD_RENDER_TIMEOUT_MS);

  test("appends to the body when there is no canvas container", async () => {
    await mountModal();

    await screen.findByText(MODAL_TEXT);
    expect(document.getElementById(CanvasContainerID)).toBeNull();
    expect(dialog()?.closest(".ant-modal-root")?.parentElement).toBe(document.body);
  }, COLD_RENDER_TIMEOUT_MS);
});

describe("modal hook: events and closing", () => {
  test("raises the open event once the dialog has opened", async () => {
    await mountModal();

    await waitFor(() => expect(firedEvents()).toEqual(["open"]));
  }, COLD_RENDER_TIMEOUT_MS);

  test("the close button closes it, and the close event follows", async () => {
    const user = setupUser();
    const { app } = await mountModal();
    await screen.findByText(MODAL_TEXT);

    await user.click(closeButton() as HTMLElement);

    expect(isVisible(app)).toBe(false);
    await waitFor(() => expect(firedEvents()).toContain("close"));
  }, COLD_RENDER_TIMEOUT_MS);

  test("a click on the mask closes it by default", async () => {
    const { app } = await mountModal();
    await screen.findByText(MODAL_TEXT);

    fireEvent.click(document.querySelector(".ant-modal-wrap") as HTMLElement);

    expect(isVisible(app)).toBe(false);
  }, COLD_RENDER_TIMEOUT_MS);

  test("a click on the mask does nothing when maskClosable is off", async () => {
    const { app } = await mountModal({ maskClosable: "false" });
    await screen.findByText(MODAL_TEXT);

    fireEvent.click(document.querySelector(".ant-modal-wrap") as HTMLElement);

    expect(isVisible(app)).toBe(true);
  }, COLD_RENDER_TIMEOUT_MS);

  test("the Escape key closes it", async () => {
    const { app } = await mountModal();
    await screen.findByText(MODAL_TEXT);

    pressEscape();

    expect(isVisible(app)).toBe(false);
  }, COLD_RENDER_TIMEOUT_MS);

  test("with the close button disabled there is no close button and neither the mask nor Escape closes it", async () => {
    const { app } = await mountModal({ toggleClose: "false" });
    await screen.findByText(MODAL_TEXT);
    expect(closeButton()).toBeNull();

    fireEvent.click(document.querySelector(".ant-modal-wrap") as HTMLElement);
    pressEscape();

    expect(isVisible(app)).toBe(true);
  }, COLD_RENDER_TIMEOUT_MS);

  test("the mask can be left out", async () => {
    await mountModal({ showMask: "false" });
    await screen.findByText(MODAL_TEXT);

    expect(document.querySelector(".ant-modal-mask")).toBeNull();
  }, COLD_RENDER_TIMEOUT_MS);

  test("takes the layer from zIndex", async () => {
    await mountModal({ zIndex: 1234 });
    await screen.findByText(MODAL_TEXT);

    expect((document.querySelector(".ant-modal-wrap") as HTMLElement).style.zIndex).toBe("1234");
  }, COLD_RENDER_TIMEOUT_MS);

  test("the close event follows closeModal() when the close button is enabled", async () => {
    const { app } = await mountModal();
    await screen.findByText(MODAL_TEXT);
    await waitFor(() => expect(firedEvents()).toEqual(["open"]));

    act(() => {
      runMethod(modalComp(app), "closeModal");
    });

    await waitFor(() => expect(firedEvents()).toEqual(["open", "close"]));
  }, COLD_RENDER_TIMEOUT_MS);

  // COV-DEF-627: no close event when the modal is closed without a close button (plans/coverage-defects.md)
  describe("close event of a modal without a close button", () => {
    let app: App;

    beforeEach(async () => {
      ({ app } = await mountModal({ toggleClose: "false" }));
      await screen.findByText(MODAL_TEXT, undefined, { timeout: WAIT_MS });
      await waitFor(() => expect(firedEvents()).toEqual(["open"]), { timeout: WAIT_MS });
      act(() => {
        runMethod(modalComp(app), "closeModal");
      });
      await waitFor(() => expect(screen.queryByText(MODAL_TEXT)).not.toBeInTheDocument(), { timeout: WAIT_MS });
    }, COLD_RENDER_TIMEOUT_MS);

    it("is closed by closeModal() whatever the close button setting is", () => {
      expect(isVisible(app)).toBe(false);
      expect(firedEvents()).toContain("open");
    });

    it.failing("COV-DEF-627 raises the close event when closeModal() closes a modal that has no close button", () => {
      expect(firedEvents()).toContain("close");
    });
  });
});

describe("modal hook: size", () => {
  test("is 60% wide by default", async () => {
    await mountModal();
    await screen.findByText(MODAL_TEXT);

    expect((dialog() as HTMLElement).style.width).toBe("60%");
  }, COLD_RENDER_TIMEOUT_MS);

  test.each([
    ["a number as pixels", "500", "500px"],
    ["a length as it is", "40vw", "40vw"],
    ["a percentage as it is", "70%", "70%"],
  ])("takes %s for the width", async (_label, width, expected) => {
    await mountModal({ width });
    await screen.findByText(MODAL_TEXT);

    expect((dialog() as HTMLElement).style.width).toBe(expected);
  }, COLD_RENDER_TIMEOUT_MS);

  test("has the height of a fixed-height modal, 222px unless given", async () => {
    await mountModal({ autoHeight: "fixed" });
    await screen.findByText(MODAL_TEXT);
    const body = () => document.querySelector(".ant-modal-body") as HTMLElement;

    expect(body().style.height).toBe("222px");
  }, COLD_RENDER_TIMEOUT_MS);

  test("takes the given height of a fixed-height modal, and ignores it for an automatic one", async () => {
    await mountModal({ autoHeight: "fixed", height: "300" });
    await screen.findByText(MODAL_TEXT);
    expect((document.querySelector(".ant-modal-body") as HTMLElement).style.height).toBe("300px");
  }, COLD_RENDER_TIMEOUT_MS);

  test("has no body height of its own with automatic height", async () => {
    await mountModal({ autoHeight: "auto", height: "300" });
    await screen.findByText(MODAL_TEXT);
    expect((document.querySelector(".ant-modal-body") as HTMLElement).style.height).toBe("");
  }, COLD_RENDER_TIMEOUT_MS);
});

describe("modal hook: padding of the grid", () => {
  const gridMinHeight = () => (document.querySelector(".react-grid-layout > div") as HTMLElement).style.minHeight;

  test.each([
    ["the default", undefined, "216px"],
    ["a single value", "8px", "206px"],
  ])("a modal with %s padding keeps the grid at 222px minus twice the padding", async (_label, padding, expected) => {
    await mountModal(padding ? { style: { padding } } : {});
    await screen.findByText(MODAL_TEXT);

    expect(gridMinHeight()).toBe(expected);
  }, COLD_RENDER_TIMEOUT_MS);

  // COV-DEF-628: a padding of several values gives the grid a NaN height (plans/coverage-defects.md)
  describe("a padding of two values", () => {
    beforeEach(async () => {
      await mountModal({ style: { padding: "10px 20px" } });
      await screen.findByText(MODAL_TEXT);
    }, COLD_RENDER_TIMEOUT_MS);

    it("still shows the modal and its comps, with a grid that can be measured", () => {
      expect(screen.getByText(MODAL_TEXT)).toBeInTheDocument();
      expect(document.querySelector(".react-grid-layout > div")).not.toBeNull();
    });

    it.failing("COV-DEF-628 keeps a valid minimum height for the grid", () => {
      expect(gridMinHeight()).toMatch(/^\d+(\.\d+)?px$/);
    });
  });
});

describe("modal hook: scrollbar of the grid", () => {
  /** The wrapper `modalRender` puts around the dialog's content: the element the style of the modal is written for. */
  const styledWrapper = () => (document.querySelector(".ant-modal-content") as HTMLElement).parentElement as HTMLElement;

  test.each([
    ["is hidden by default", {}, "display: none"],
    ["is shown when modalScrollbar is on", { modalScrollbar: "true" }, "display: block"],
  ])("the scrollbar of the grid %s", async (_label, settings, declaration) => {
    await mountModal({ autoHeight: "fixed", ...settings });
    await screen.findByText(MODAL_TEXT);

    expect(cssRulesOf(styledWrapper())).toMatch(new RegExp(`::-webkit-scrollbar \\{ ?${declaration};`));
  }, COLD_RENDER_TIMEOUT_MS);
});

describe("modal hook: autoHeight of the comp", () => {
  test("is false whatever the height setting says, as a modal is no grid item that grows with its content", async () => {
    const { app } = await mountModal({ autoHeight: "auto" });

    expect(modalComp(app).children.autoHeight.getView()).toBe(true);
    expect(modalComp(app).autoHeight()).toBe(false);
  }, COLD_RENDER_TIMEOUT_MS);
});

describe("modal hook: resize handles", () => {
  test("an automatic-height modal in the editor can be resized in width only", async () => {
    await mountModal();
    await screen.findByText(MODAL_TEXT);

    expect(resizeHandles()).toHaveLength(2);
  }, COLD_RENDER_TIMEOUT_MS);

  test("a fixed-height modal in the editor can be resized in width and height", async () => {
    await mountModal({ autoHeight: "fixed" });
    await screen.findByText(MODAL_TEXT);

    expect(resizeHandles()).toHaveLength(3);
  }, COLD_RENDER_TIMEOUT_MS);

  test.each(["view", "preview"])("has no handle in the %s mode of a finished app", async (viewMode) => {
    await mountModal({ autoHeight: "fixed" }, { viewMode });
    await screen.findByText(MODAL_TEXT);

    expect(resizeHandles()).toHaveLength(0);
  }, COLD_RENDER_TIMEOUT_MS);

  test("dragging the east handle stores the new width in the modal", async () => {
    const user = setupUser();
    const { app } = await mountModal();
    await screen.findByText(MODAL_TEXT);
    const [, east] = resizeHandles(); // the handles come in the order west, east, south
    const widthBefore = modalComp(app).children.width.toJsonValue();

    await user.pointer([
      { keys: "[MouseLeft>]", target: east, coords: { clientX: 10, clientY: 10 } },
      { coords: { clientX: 10 + DRAG_EAST_PX, clientY: 10 } },
      { keys: "[/MouseLeft]" },
    ]);

    const widthAfter = modalComp(app).children.width.toJsonValue();
    console.log("[modal] width before/after drag", widthBefore, widthAfter);
    expect(widthBefore).toBe("");
    expect(Number(widthAfter)).toBe(OBSERVED_WIDTH_PX + DRAG_EAST_PX);
  }, COLD_RENDER_TIMEOUT_MS);

  test("dragging the south handle of a fixed-height modal stores the new height in the modal", async () => {
    const user = setupUser();
    const { app } = await mountModal({ autoHeight: "fixed" });
    await screen.findByText(MODAL_TEXT);
    const [, , south] = resizeHandles();
    const heightBefore = modalComp(app).children.height.toJsonValue();
    const dragSouthBy = (dy: number) =>
      user.pointer([
        { keys: "[MouseLeft>]", target: south, coords: { clientX: 10, clientY: 10 } },
        { coords: { clientX: 10, clientY: 10 + dy } },
        { keys: "[/MouseLeft]" },
      ]);

    await dragSouthBy(SHORT_DRAG_PX);
    const afterShortDrag = Number(modalComp(app).children.height.toJsonValue());
    await dragSouthBy(SHORT_DRAG_PX + EXTRA_DRAG_PX);
    const afterLongDrag = Number(modalComp(app).children.height.toJsonValue());

    console.log("[modal] height before/short/long drag", heightBefore, afterShortDrag, afterLongDrag);
    expect(heightBefore).toBe("");
    expect(afterShortDrag).toBeGreaterThan(0);
    // the stored height follows the distance dragged
    expect(afterLongDrag - afterShortDrag).toBe(EXTRA_DRAG_PX);
  }, COLD_RENDER_TIMEOUT_MS);
});

describe("modal hook: property view", () => {
  async function renderPanel(value: Record<string, unknown>) {
    await renderPropertyView(ModalComp, value as JSONObject);
    await screen.findByText(trans("modalComp.modalWidth"));
  }
  const has = (label: string) => screen.queryAllByText(label).length > 0;

  test("an automatic-height modal offers the width and no height or scrollbar setting", async () => {
    await renderPanel({ autoHeight: "auto" });

    expect(has(trans("modalComp.modalHeight"))).toBe(false);
    expect(has(trans("prop.modalScrollbar"))).toBe(false);
    expect(has(trans("prop.horizontalGridCells"))).toBe(true);
    expect(has(trans("prop.maskClosable"))).toBe(true);
    expect(has(trans("prop.showMask"))).toBe(true);
    expect(has(trans("prop.toggleClose"))).toBe(true);
    expect(has(trans("prop.zIndex"))).toBe(true);
  }, COLD_RENDER_TIMEOUT_MS);

  test("a fixed-height modal also offers the height and the scrollbar setting", async () => {
    await renderPanel({ autoHeight: "fixed" });

    expect(has(trans("modalComp.modalHeight"))).toBe(true);
    expect(has(trans("prop.modalScrollbar"))).toBe(true);
  }, COLD_RENDER_TIMEOUT_MS);

  test("the title alignment is offered only for a modal with a title", async () => {
    await renderPanel({ title: "Order" });
    expect(has(trans("modalComp.titleAlign"))).toBe(true);
  }, COLD_RENDER_TIMEOUT_MS);

  test("a modal without a title has no title alignment", async () => {
    await renderPanel({ title: "" });
    expect(has(trans("modalComp.titleAlign"))).toBe(false);
  }, COLD_RENDER_TIMEOUT_MS);
});
