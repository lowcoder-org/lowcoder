import { fireEvent, render, screen } from "@testing-library/react";
import { EditorContext } from "comps/editorState";
import { createEditorStore, EditorStoreProvider } from "comps/editorStore";
import { BottomResComp, BottomResCompResult } from "types/bottomRes";
import { stubMatchMedia } from "test/browser.test.helpers";
import { restoreProperty } from "test/teardown.test.helpers";
import { BottomResultPanel } from "./BottomResultPanel";

const COMP_NAME = "query1";
const DEFAULT_BOTTOM_PX = 285 + 4;
const RECT = { left: 100, top: 100, right: 200, bottom: 150, width: 100, height: 50, x: 100, y: 100, toJSON: () => ({}) };
const VIEWPORT = { width: 1000, height: 800 };

function mount(options: { result?: BottomResCompResult | null; bottom?: number; selected?: string } = {}) {
  stubMatchMedia(false);
  const result = options.result === undefined ? ({ success: true, data: "payload", dataType: "default", title: "query1" } as BottomResCompResult) : options.result;
  const showResultComp = jest.fn((name?: string) =>
    name === COMP_NAME ? ({ result: () => result } as unknown as BottomResComp) : undefined
  );
  const setShowResultCompName = jest.fn();
  const editorState = { showResultComp, setShowResultCompName } as any;
  const store = createEditorStore();
  store.getState().setShowResultCompName(options.selected ?? COMP_NAME);
  const view = render(
    <EditorStoreProvider store={store}>
      <EditorContext.Provider value={editorState}>
        <BottomResultPanel bottom={options.bottom as number} />
      </EditorContext.Provider>
    </EditorStoreProvider>
  );
  return { ...view, showResultComp, setShowResultCompName, store };
}

/** The CSS the styled wrapper of the panel produced (the panel is the parent of the title bar). */
function panelCss() {
  const classes = Array.from(screen.getByText(/query1/).closest("div")!.parentElement!.parentElement!.classList);
  const all = Array.from(document.querySelectorAll("style")).map((s) => s.textContent).join("").replace(/\s+/g, " ");
  return classes.map((c) => (all.match(new RegExp(`\\.${c}\\{[^}]*\\}`)) ?? [""])[0]).join(" ");
}

describe("[BottomResultPanel]", () => {
  it("renders the result of the selected query", () => {
    const { showResultComp } = mount();
    expect(screen.getByText("payload")).toBeInTheDocument();
    expect(screen.getByText(/query1/)).toBeInTheDocument();
    expect(showResultComp).toHaveBeenCalledWith(COMP_NAME);
  });

  it("renders nothing when the selected query has no result", () => {
    const { container } = mount({ result: null });
    expect(container).toBeEmptyDOMElement();
  });

  it("renders nothing when no query is selected", () => {
    const { container } = mount({ selected: "other" });
    expect(container).toBeEmptyDOMElement();
  });

  it("closes by clearing the selected result name", () => {
    const { setShowResultCompName } = mount();
    const icons = document.querySelectorAll("svg");
    fireEvent.click(icons[icons.length - 1]);
    expect(setShowResultCompName).toHaveBeenCalledWith(undefined);
  });

  it("sits 4px above the bottom panel it is given", () => {
    mount({ bottom: 100 });
    expect(panelCss()).toContain("bottom:104px");
  });

  it("uses the standard offset without a bottom value", () => {
    mount();
    expect(panelCss()).toContain(`bottom:${DEFAULT_BOTTOM_PX}px`);
  });

  it("is fixed to the right edge next to the right panel", () => {
    mount();
    expect(panelCss()).toContain("position:fixed");
    expect(panelCss()).toContain("right:calc(313px + 4px)");
  });

  describe("dragging", () => {
    function stubLayout() {
      restoreProperty(Element.prototype, "getBoundingClientRect", Object.getOwnPropertyDescriptor(Element.prototype, "getBoundingClientRect"));
      Element.prototype.getBoundingClientRect = function () {
        return RECT as DOMRect;
      };
      for (const [name, value] of [["clientWidth", VIEWPORT.width], ["clientHeight", VIEWPORT.height]] as const) {
        restoreProperty(document.documentElement, name, Object.getOwnPropertyDescriptor(document.documentElement, name));
        Object.defineProperty(document.documentElement, name, { configurable: true, value });
      }
    }

    const titleBar = () => screen.getByText(/query1/).closest("div")!.parentElement as HTMLElement;
    const movable = () => titleBar().parentElement as HTMLElement;

    async function drag(dx: number, dy: number, { armed = true } = {}) {
      const bar = titleBar();
      if (armed) {
        fireEvent.mouseOver(bar);
      }
      fireEvent.mouseDown(movable(), { clientX: 150, clientY: 125 });
      fireEvent.mouseMove(document, { clientX: 150 + dx, clientY: 125 + dy });
      fireEvent.mouseUp(document, { clientX: 150 + dx, clientY: 125 + dy });
    }

    it("does not move before the pointer is over the header", async () => {
      stubLayout();
      mount();
      await drag(30, 20, { armed: false });
      expect(movable().style.transform).toBe("translate(0px,0px)");
    });

    it("moves with the pointer once the header is hovered", async () => {
      stubLayout();
      mount();
      await drag(30, 20);
      expect(movable().style.transform).toBe("translate(30px,20px)");
    });

    it("is frozen again when the pointer leaves the header", async () => {
      stubLayout();
      mount();
      fireEvent.mouseOver(titleBar());
      fireEvent.mouseOut(titleBar());
      await drag(30, 20, { armed: false });
      expect(movable().style.transform).toBe("translate(0px,0px)");
    });

    it("stays inside the window", async () => {
      stubLayout();
      mount();
      await drag(-900, -900);
      expect(movable().style.transform).toBe("translate(-100px,-100px)");
    });

    it("stays inside the window at the far edges", async () => {
      stubLayout();
      mount();
      await drag(5000, 5000);
      expect(movable().style.transform).toBe("translate(800px,650px)");
    });
  });
});
