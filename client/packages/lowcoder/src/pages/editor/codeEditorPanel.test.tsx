import "@testing-library/jest-dom";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { resetEditorLayoutStore } from "test/editorShell/editorShell.test.helpers";
import { restoreProperty } from "test/teardown.test.helpers";
import { trans } from "i18n";
import { CompNameContext } from "comps/editorState";
import { useEditorLayoutStore } from "pages/editor/editorLayoutStore";
import { CodeEditorPanel } from "pages/editor/codeEditorPanel";

const COLD_TEST_TIMEOUT_MS = 20000;
const COMP_NAME = "table1";

function mountPanel(props: { breadcrumb?: string[]; onVisibleChange?: jest.Mock; compName?: string } = {}) {
  resetEditorLayoutStore();
  const onVisibleChange = props.onVisibleChange ?? jest.fn();
  const view = render(
    <div>
      <div>
        <CompNameContext.Provider value={props.compName ?? COMP_NAME}>
          <CodeEditorPanel editor={<div>the code editor</div>} breadcrumb={props.breadcrumb} onVisibleChange={onVisibleChange} />
        </CompNameContext.Provider>
      </div>
    </div>
  );
  return { view, onVisibleChange };
}
const openButton = () => document.querySelector(".code-editor-panel-open-button") as HTMLElement;
const open = async () => {
  fireEvent.click(openButton());
  await screen.findByText("the code editor");
};
const popupVisible = () => {
  const popup = document.querySelector<HTMLElement>(".rc-trigger-popup, [class*='trigger-popup']");
  return !!popup && popup.style.display !== "none";
};

describe("CodeEditorPanel", () => {
  it("is closed until its button is clicked, then shows the editor under the name of the component", async () => {
    mountPanel({ breadcrumb: ["onChange", "script"] });
    expect(screen.queryByText("the code editor")).not.toBeInTheDocument();
    await open();
    expect(screen.getByText(`${COMP_NAME} / onChange / script`)).toBeInTheDocument();
  }, COLD_TEST_TIMEOUT_MS);

  it("leaves out empty parts of the title", async () => {
    mountPanel({ breadcrumb: ["", "script"], compName: "" });
    await open();
    expect(screen.getByText("script")).toBeInTheDocument();
  }, COLD_TEST_TIMEOUT_MS);

  it("tells the owner when it opens and closes", async () => {
    const { onVisibleChange } = mountPanel();
    await open();
    await waitFor(() => expect(onVisibleChange).toHaveBeenCalledWith(true));
    fireEvent.click(screen.getByText(trans("codeEditor.fold")));
    await waitFor(() => expect(onVisibleChange).toHaveBeenLastCalledWith(false));
  }, COLD_TEST_TIMEOUT_MS);

  it("starts from the saved size", async () => {
    mountPanel();
    const saved = useEditorLayoutStore.getState().panelStyle.codeEditor;
    await open();
    const wrapper = screen.getByText("the code editor").parentElement!.parentElement as HTMLElement;
    expect(wrapper.style.width).toBe(`${saved.w}px`);
    expect(wrapper.style.height).toBe(`${saved.h}px`);
  }, COLD_TEST_TIMEOUT_MS);

  it("the pin button keeps the panel open when the mask is clicked", async () => {
    mountPanel();
    await open();
    const pin = screen.getByText(trans("codeEditor.fold")).previousElementSibling as HTMLElement;
    fireEvent.click(pin);
    const mask = document.querySelector(".rc-trigger-popup-mask") as HTMLElement;
    fireEvent.mouseDown(mask);
    fireEvent.click(mask);
    expect(screen.getByText("the code editor")).toBeVisible();
    // unpinned, a click on the mask closes it
    fireEvent.click(pin);
    fireEvent.mouseDown(mask);
    fireEvent.click(mask);
    await waitFor(() => expect(screen.getByText("the code editor")).not.toBeVisible());
  }, COLD_TEST_TIMEOUT_MS);

  it("tells the owner the panel is closed when it is removed while open", async () => {
    const { view, onVisibleChange } = mountPanel();
    await open();
    onVisibleChange.mockClear();
    view.unmount();
    expect(onVisibleChange).toHaveBeenCalledWith(false);
  }, COLD_TEST_TIMEOUT_MS);

  // the handles are drawn in the order of `resizeHandles` of the panel: s, n, w, e, sw, nw, se, ne
  const SE_HANDLE = 6;
  const DRAG_RIGHT_PX = 50;
  const DRAG_DOWN_PX = 30;
  const wrapper = () => screen.getByText("the code editor").parentElement!.parentElement as HTMLElement;

  it("dragging the south-east corner resizes the panel live and saves the size when the drag ends", async () => {
    mountPanel();
    await open();
    const saved = useEditorLayoutStore.getState().panelStyle.codeEditor;
    const handle = document.querySelectorAll(".react-resizable-handle")[SE_HANDLE] as HTMLElement;
    fireEvent.mouseDown(handle, { clientX: 100, clientY: 100 });
    fireEvent.mouseMove(document, { clientX: 100 + DRAG_RIGHT_PX, clientY: 100 + DRAG_DOWN_PX });
    expect(wrapper().style.width).toBe(`${saved.w + DRAG_RIGHT_PX}px`);
    expect(wrapper().style.height).toBe(`${saved.h + DRAG_DOWN_PX}px`);
    // still the saved size in the store while the drag lasts
    expect(useEditorLayoutStore.getState().panelStyle.codeEditor).toEqual(saved);
    fireEvent.mouseUp(document, { clientX: 100 + DRAG_RIGHT_PX, clientY: 100 + DRAG_DOWN_PX });
    expect(useEditorLayoutStore.getState().panelStyle.codeEditor).toEqual({ w: saved.w + DRAG_RIGHT_PX, h: saved.h + DRAG_DOWN_PX });
  }, COLD_TEST_TIMEOUT_MS);

  it("does not become smaller than the minimum size", async () => {
    mountPanel();
    await open();
    const handle = document.querySelectorAll(".react-resizable-handle")[SE_HANDLE] as HTMLElement;
    fireEvent.mouseDown(handle, { clientX: 1000, clientY: 1000 });
    fireEvent.mouseMove(document, { clientX: 0, clientY: 0 });
    fireEvent.mouseUp(document, { clientX: 0, clientY: 0 });
    expect(wrapper().style.width).toBe("480px");
    expect(wrapper().style.height).toBe("360px");
  }, COLD_TEST_TIMEOUT_MS);

  it("can be moved by its header, which is draggable only while the pointer is over it", async () => {
    mountPanel();
    await open();
    const header = screen.getByText(COMP_NAME).closest("div")!.parentElement as HTMLElement;
    // the panel is kept inside the window: jsdom has no window size
    for (const [key, value] of [["clientWidth", 1000], ["clientHeight", 800]] as const) {
      restoreProperty(document.documentElement, key, Object.getOwnPropertyDescriptor(document.documentElement, key));
      Object.defineProperty(document.documentElement, key, { configurable: true, value });
    }
    const rect = jest.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue({ left: 100, right: 700, top: 100, bottom: 500, width: 600, height: 400, x: 100, y: 100, toJSON: () => ({}) });
    const moveBy = (dx: number) => {
      fireEvent.mouseDown(header, { clientX: 200, clientY: 120 });
      fireEvent.mouseMove(document, { clientX: 200 + dx, clientY: 120 });
      fireEvent.mouseUp(document, { clientX: 200 + dx, clientY: 120 });
    };
    // not over the header: a drag does not move the panel
    moveBy(40);
    expect(wrapper().style.transform).not.toContain("40px");
    fireEvent.mouseOver(header);
    moveBy(40);
    expect(wrapper().style.transform).toContain("translate(40px,0px)");
    // a drag far to the right stops at the window edge: the panel (right edge 700, already moved 40) may travel 300 px more
    moveBy(900);
    expect(wrapper().style.transform).toContain("translate(340px,0px)");
    rect.mockRestore();
  }, COLD_TEST_TIMEOUT_MS);
});
