import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MountedAppRoot } from "test/compHarness.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { useEditorLayoutStore } from "pages/editor/editorLayoutStore";
import { ExternalEditorContext } from "util/context/ExternalEditorContext";
import { registerRestorer, restoreLocalStorageItem } from "test/teardown.test.helpers";
import { PreloadConfigModal } from "./preloadConfigModal";
import { mountEditor, SLOW_UI_TEST_MS, spyOnConsole } from "./preLoadFixtures.test.helpers";

// the handles are rendered in the order of `resizeHandles`: s, n, w, e, sw, nw, se, ne
const SOUTH_EAST_HANDLE = 6;
const SCRIPT_CODE = "console.log('modal script ran');";
const CSS_CODE = "a { color: red; }";

let app: MountedAppRoot;
let changeExternalState: jest.Mock;

async function renderModal(open = true) {
  app = await mountEditor({ ui: { items: {}, layout: {} }, hooks: [], preload: { script: SCRIPT_CODE, css: CSS_CODE } } as any);
  const children = app.root().children.preload.children;
  changeExternalState = jest.fn();
  return render(
    app.wrap(
      <ExternalEditorContext.Provider value={{ showScriptsAndStyleModal: open, changeExternalState } as any}>
        <PreloadConfigModal {...(children as any)} />
      </ExternalEditorContext.Provider>
    )
  );
}

beforeEach(() => {
  spyOnConsole("log");
  // the size is persisted to `editor_panel_style`; the entry (or its absence) and the in-memory size both go back
  restoreLocalStorageItem("editor_panel_style");
  const initial = useEditorLayoutStore.getState().panelStyle.scriptsAndStyles;
  registerRestorer(() => useEditorLayoutStore.setState((state) => ({ panelStyle: { ...state.panelStyle, scriptsAndStyles: initial } })));
});

describe("PreloadConfigModal", () => {
  it("shows the title and the three tabs, with the JavaScript tab first", async () => {
    await renderModal();
    expect(screen.getByText("Scripts and Styles")).toBeInTheDocument();
    expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual(["JavaScript", "CSS", "Global CSS"]);
    expect(screen.getByRole("tab", { name: "JavaScript" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByText("Add a Global Method or Variable to the Current Application.")).toBeInTheDocument();
  });

  it("is not shown when the editor does not ask for it", async () => {
    await renderModal(false);
    expect(screen.queryByText("Scripts and Styles")).toBeNull();
  });

  it("switches between the tabs and shows the pane of each", async () => {
    const user = setupUser();
    await renderModal();
    await user.click(screen.getByRole("tab", { name: "CSS" }));
    expect(screen.getByRole("tab", { name: "CSS" })).toHaveAttribute("aria-selected", "true");
    expect(await screen.findByText(/Add Styles to the Current Application/)).toBeInTheDocument();
    await user.click(screen.getByRole("tab", { name: "Global CSS" }));
    expect(screen.getByRole("tab", { name: "Global CSS" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tab", { name: "JavaScript" })).toHaveAttribute("aria-selected", "false");
  }, SLOW_UI_TEST_MS);

  it("dims the page behind it except on the CSS tab, where the page must stay visible", async () => {
    const user = setupUser();
    await renderModal();
    expect(document.querySelector(".ant-modal-mask")).not.toBeNull();
    await user.click(screen.getByRole("tab", { name: "CSS" }));
    await waitFor(() => expect(document.querySelector(".ant-modal-mask")).toBeNull());
    await user.click(screen.getByRole("tab", { name: "Global CSS" }));
    await waitFor(() => expect(document.querySelector(".ant-modal-mask")).not.toBeNull());
  });

  it("asks the editor to close it from the close button", async () => {
    const user = setupUser();
    await renderModal();
    await user.click(document.querySelector(".handle > div")!);
    expect(changeExternalState).toHaveBeenCalledWith({ showScriptsAndStyleModal: false });
  });

  it("does not fail when the editor gives no way to change its state", async () => {
    app = await mountEditor({ ui: { items: {}, layout: {} }, hooks: [] } as any);
    const children = app.root().children.preload.children;
    render(
      app.wrap(
        <ExternalEditorContext.Provider value={{ showScriptsAndStyleModal: true } as any}>
          <PreloadConfigModal {...(children as any)} />
        </ExternalEditorContext.Provider>
      )
    );
    const user = setupUser();
    await user.click(document.querySelector(".handle > div")!);
    expect(screen.getByText("Scripts and Styles")).toBeInTheDocument();
  });

  it("resizes live while a handle is dragged and saves the size only when the drag ends", async () => {
    useEditorLayoutStore.getState().setScriptsAndStylesSize({ w: 700, h: 500 });
    await renderModal();
    const wrapper = () => screen.getByText("Scripts and Styles").closest("div[style]") as HTMLElement;
    const handle = document.querySelectorAll(".react-resizable-handle")[SOUTH_EAST_HANDLE] as HTMLElement;
    fireEvent.mouseDown(handle, { clientX: 100, clientY: 100, button: 0 });
    fireEvent.mouseMove(document, { clientX: 160, clientY: 130 });
    expect(wrapper().style.width).toBe("760px");
    expect(wrapper().style.height).toBe("530px");
    expect(useEditorLayoutStore.getState().panelStyle.scriptsAndStyles).toEqual({ w: 700, h: 500 });
    fireEvent.mouseUp(document, { clientX: 160, clientY: 130 });
    expect(useEditorLayoutStore.getState().panelStyle.scriptsAndStyles).toEqual({ w: 760, h: 530 });
  });

  it("does not shrink below the minimum size", async () => {
    useEditorLayoutStore.getState().setScriptsAndStylesSize({ w: 500, h: 420 });
    await renderModal();
    const handle = document.querySelectorAll(".react-resizable-handle")[SOUTH_EAST_HANDLE] as HTMLElement;
    fireEvent.mouseDown(handle, { clientX: 400, clientY: 400, button: 0 });
    fireEvent.mouseMove(document, { clientX: 100, clientY: 100 });
    fireEvent.mouseUp(document, { clientX: 100, clientY: 100 });
    expect(useEditorLayoutStore.getState().panelStyle.scriptsAndStyles).toEqual({ w: 480, h: 400 });
  });

  it("starts at the saved size", async () => {
    useEditorLayoutStore.getState().setScriptsAndStylesSize({ w: 777, h: 555 });
    await renderModal();
    const wrapper = screen.getByText("Scripts and Styles").closest("div[style]") as HTMLElement;
    expect(wrapper.style.width).toBe("777px");
    expect(wrapper.style.height).toBe("555px");
  });
});
