import "@testing-library/jest-dom";
import { act, createEvent, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { mountAppRoot, MountedAppRoot } from "test/compHarness.test.helpers";
import { resetEditorLayoutStore, mountGlobalInstances } from "test/editorShell/editorShell.test.helpers";
import { restoreLocalStorageItem, restoreProperty } from "test/teardown.test.helpers";
import { trans } from "i18n";
import { LeftLayersContent } from "pages/editor/LeftLayersContent";

// The colour pickers belong to another unit (components/ThemeSettingsSelector); the panel only hands their result to
// `handleColorChange`. A stand-in with a "pick" button per picker gives the panel the same call (`configChange`).
jest.mock("components/ThemeSettingsSelector", () => {
  const React = require("react");
  return {
    __esModule: true,
    default: (props: any) =>
      React.createElement(
        "div",
        { "data-testid": `picker-${props.themeSettingKey}` },
        React.createElement(
          "button",
          { onClick: () => props.configChange({ themeSettingKey: props.themeSettingKey, color: "#123456" }) },
          `pick ${props.themeSettingKey}`
        )
      ),
  };
});

const LOG_TAG = "[LeftLayersContent]";
const COLD_TEST_TIMEOUT_MS = 20000;
const COLLISION_KEY = "disableCollision";

const DSL = {
  ui: {
    items: {
      t1: { compType: "text", comp: { text: "first" }, name: "text1" },
      t2: { compType: "text", comp: { text: "second" }, name: "text2" },
      b1: { compType: "button", comp: { text: "go" }, name: "button1" },
    },
    layout: {
      t1: { i: "t1", x: 0, y: 0, w: 6, h: 5, pos: 2 },
      t2: { i: "t2", x: 6, y: 0, w: 6, h: 5, pos: 0 },
      b1: { i: "b1", x: 0, y: 5, w: 6, h: 5, pos: 1 },
    },
  },
  hooks: [],
};

async function mountPanel(dsl: unknown = DSL) {
  resetEditorLayoutStore();
  restoreLocalStorageItem(COLLISION_KEY);
  mountGlobalInstances();
  const app = await mountAppRoot(dsl as any);
  const view = app.render({ views: (root) => <LeftLayersContent uiComp={root.children.ui} /> });
  return { app, view };
}

const titles = () => Array.from(document.querySelectorAll(".ant-tree-title")).map((node) => node.textContent);
const checkboxOf = (name: string) =>
  within(screen.getByText(name).closest(".ant-tree-treenode") as HTMLElement).getByRole("checkbox") as HTMLElement;
const isShownChecked = (name: string) => checkboxOf(name).getAttribute("aria-checked") === "true";
const itemOf = (app: MountedAppRoot, key: string) => (app.editorState().getUIComp().getTopCompItems() as any)[key];
/** The stored style of a component: reading `style.getView()` outside a render would call hooks. */
const styleOf = (app: MountedAppRoot, key: string) => itemOf(app, key).children.comp.children.style.toJsonValue() as Record<string, string>;
/** The text field of the bulk action (the tree has a hidden screen-reader input of its own). */
const valueInput = () => document.querySelector("input.ant-input") as HTMLInputElement;
const actionButton = () => screen.getByRole("button", { name: /^Action/ });

describe("LeftLayersContent tree", () => {
  it("lists the top level components in the order of their layer position", async () => {
    await mountPanel();
    console.log(LOG_TAG, "titles", titles());
    expect(titles()).toEqual(["text2", "button1", "text1"]);
  }, COLD_TEST_TIMEOUT_MS);

  it("a module app takes the layer position from the module container layout", async () => {
    resetEditorLayoutStore();
    mountGlobalInstances();
    const moduleDsl = {
      ui: {
        compType: "module",
        comp: {
          container: {
            items: { t1: { compType: "text", comp: { text: "a" }, name: "text1" }, t2: { compType: "text", comp: { text: "b" }, name: "text2" } },
            layout: { t1: { i: "t1", x: 0, y: 0, w: 6, h: 5, pos: 3 }, t2: { i: "t2", x: 0, y: 5, w: 6, h: 5, pos: 1 } },
          },
        },
      },
      hooks: [],
    };
    const app = await mountAppRoot(moduleDsl as any, { isModule: true });
    app.render({ views: (root) => <LeftLayersContent uiComp={root.children.ui} /> });
    expect(titles()).toEqual(["text2", "text1"]);
  }, COLD_TEST_TIMEOUT_MS);

  it("shows the Layers section title and the activate switch", async () => {
    await mountPanel();
    expect(screen.getByText(trans("leftPanel.layers"))).toBeInTheDocument();
    expect(screen.getByText(trans("leftPanel.activatelayers"))).toBeInTheDocument();
    expect(screen.getByRole("switch")).toBeInTheDocument();
  }, COLD_TEST_TIMEOUT_MS);

  it("an aggregation app (navigation layout) shows no layers at all", async () => {
    resetEditorLayoutStore();
    mountGlobalInstances();
    const app = await mountAppRoot(DSL as any);
    // the panel reads the layout type of the app from the editor state; a navigation layout is an aggregation app
    jest.spyOn(app.editorState(), "getAppType").mockReturnValue("nav");
    app.render({ views: (root) => <LeftLayersContent uiComp={root.children.ui} /> });
    expect(screen.getByText(trans("leftPanel.layers"))).toBeInTheDocument();
    expect(screen.queryByRole("switch")).not.toBeInTheDocument();
    expect(titles()).toEqual([]);
  }, COLD_TEST_TIMEOUT_MS);

  it("checking a component selects it in the editor", async () => {
    const { app } = await mountPanel();
    fireEvent.click(checkboxOf("text1"));
    expect(Array.from(app.editorState().selectedCompNames)).toEqual(["text1"]);
  }, COLD_TEST_TIMEOUT_MS);
});

describe("LeftLayersContent layers switch", () => {
  it("switching the layers on stores the setting in the app and remembers it in the browser", async () => {
    const { app } = await mountPanel();
    expect(app.root().children.settings.getView().disableCollision).toBe(false);
    expect(localStorage.getItem(COLLISION_KEY)).toBe("false");
    fireEvent.click(screen.getByRole("switch"));
    expect(app.root().children.settings.getView().disableCollision).toBe(true);
    await waitFor(() => expect(localStorage.getItem(COLLISION_KEY)).toBe("true"));
    fireEvent.click(screen.getByRole("switch"));
    expect(app.root().children.settings.getView().disableCollision).toBe(false);
    await waitFor(() => expect(localStorage.getItem(COLLISION_KEY)).toBe("false"));
  }, COLD_TEST_TIMEOUT_MS);

  it("opens with the switch on when the app already has the layers on", async () => {
    await mountPanel({ ...DSL, settings: { disableCollision: true } });
    expect(screen.getByRole("switch")).toBeChecked();
    expect(localStorage.getItem(COLLISION_KEY)).toBe("true");
  }, COLD_TEST_TIMEOUT_MS);
});

describe("LeftLayersContent bulk actions", () => {
  async function chooseAction(label: string) {
    fireEvent.mouseEnter(actionButton());
    fireEvent.click(actionButton());
    fireEvent.click(await screen.findByText(label));
  }
  const applyButton = () => screen.getByRole("button", { name: "Apply Action" });

  it("applies the typed value of a chosen action to the checked component and to no other", async () => {
    const { app } = await mountPanel();
    fireEvent.click(checkboxOf("text1"));
    await chooseAction("Hide Component");
    fireEvent.change(valueInput(), { target: { value: "true" } });
    await waitFor(() => expect(applyButton()).toBeEnabled());
    fireEvent.click(applyButton());
    act(() => app.flush());
    const hidden = (key: string) => itemOf(app, key).children.comp.children.hidden.getView();
    console.log(LOG_TAG, "hidden", hidden("t1"), hidden("t2"), hidden("b1"));
    expect(hidden("t1")).toBe(true);
    expect(hidden("t2")).toBe(false);
    expect(hidden("b1")).toBe(false);
  }, COLD_TEST_TIMEOUT_MS);

  it("applies a nested style property of the checked component", async () => {
    const { app } = await mountPanel();
    fireEvent.click(checkboxOf("text1"));
    await chooseAction("Margin");
    fireEvent.change(valueInput(), { target: { value: "7px" } });
    await waitFor(() => expect(applyButton()).toBeEnabled());
    fireEvent.click(applyButton());
    act(() => app.flush());
    console.log(LOG_TAG, "style margin", styleOf(app, "t1"));
    expect(styleOf(app, "t1").margin).toBe("7px");
    expect(styleOf(app, "t2").margin).toBeUndefined();
  }, COLD_TEST_TIMEOUT_MS);

  it("the apply button is disabled until an action is chosen", async () => {
    await mountPanel();
    expect(applyButton()).toBeDisabled();
  }, COLD_TEST_TIMEOUT_MS);

  it("an action applied with nothing checked changes nothing", async () => {
    const { app } = await mountPanel();
    await chooseAction("Hide Component");
    fireEvent.change(valueInput(), { target: { value: "true" } });
    await waitFor(() => expect(applyButton()).toBeEnabled());
    fireEvent.click(applyButton());
    act(() => app.flush());
    expect(itemOf(app, "t1").children.comp.children.hidden.getView()).toBe(false);
  }, COLD_TEST_TIMEOUT_MS);

  /** The pickers read the checked components of the last time the panel was drawn again: typing in the value field does that. */
  function refreshPanel() {
    fireEvent.change(valueInput(), { target: { value: "x" } });
  }

  it("a colour picked for the checked component is set on its style", async () => {
    const { app } = await mountPanel();
    fireEvent.click(checkboxOf("text1"));
    refreshPanel();
    fireEvent.click(screen.getByText("pick background"));
    act(() => app.flush());
    console.log(LOG_TAG, "style after a picked colour", styleOf(app, "t1"));
    expect(styleOf(app, "t1").background).toBe("#123456");
    expect(styleOf(app, "t2").background).toBeUndefined();
  }, COLD_TEST_TIMEOUT_MS);

  it("each colour picker sets its own style property", async () => {
    const { app } = await mountPanel();
    fireEvent.click(checkboxOf("text2"));
    refreshPanel();
    fireEvent.click(screen.getByText("pick border"));
    fireEvent.click(screen.getByText("pick text"));
    act(() => app.flush());
    expect(styleOf(app, "t2").border).toBe("#123456");
    expect(styleOf(app, "t2").text).toBe("#123456");
  }, COLD_TEST_TIMEOUT_MS);
});

describe("LeftLayersContent dragging layers", () => {
  const ROW_HEIGHT_PX = 26;
  const INDENT_WIDTH_PX = 24;
  const UPPER_HALF_Y = 5;
  const LOWER_HALF_Y = 20;
  const DRAG_DSL = { ...DSL, ui: { ...DSL.ui, layout: { t1: { ...DSL.ui.layout.t1, pos: 0 }, t2: { ...DSL.ui.layout.t2, pos: 1 }, b1: { ...DSL.ui.layout.b1, pos: 2 } } }, settings: { disableCollision: true } };

  // dnd in rc-tree decides "above or below" from the element rectangle, and jsdom has none: every row is ROW_HEIGHT_PX high at the top
  function stubRowRectangles() {
    // rc-tree measures one indent step by the width of an indent unit; jsdom reports 0 and the drop position would turn into NaN
    restoreProperty(HTMLElement.prototype, "offsetWidth", Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetWidth"));
    Object.defineProperty(HTMLElement.prototype, "offsetWidth", { configurable: true, get: () => INDENT_WIDTH_PX });
    restoreProperty(Element.prototype, "getBoundingClientRect", Object.getOwnPropertyDescriptor(Element.prototype, "getBoundingClientRect"));
    Element.prototype.getBoundingClientRect = () =>
      ({ top: 0, left: 0, x: 0, y: 0, width: 200, height: ROW_HEIGHT_PX, bottom: ROW_HEIGHT_PX, right: 200, toJSON: () => ({}) } as DOMRect);
  }
  const rowOf = (name: string) => screen.getByText(name).closest(".ant-tree-treenode") as HTMLElement;
  const positions = (app: MountedAppRoot) =>
    Object.fromEntries(Object.entries((app.root().toJsonValue() as any).ui.layout).map(([key, item]: [string, any]) => [key, item.pos]));

  /** jsdom has no DragEvent, so `fireEvent` would drop `clientX` and `clientY`: the coordinates are put on the event by hand. */
  function dragEventAt(type: "dragStart" | "dragEnter" | "dragOver" | "drop", element: HTMLElement, clientY: number) {
    const event = createEvent[type](element);
    Object.defineProperty(event, "clientY", { value: clientY });
    Object.defineProperty(event, "clientX", { value: 0 });
    fireEvent(element, event);
  }

  function dragOver(from: string, onto: string, clientY: number) {
    dragEventAt("dragStart", rowOf(from), UPPER_HALF_Y);
    dragEventAt("dragEnter", rowOf(onto), clientY);
    dragEventAt("dragOver", rowOf(onto), clientY);
  }

  function drag(from: string, onto: string, clientY: number) {
    dragOver(from, onto, clientY);
    dragEventAt("drop", rowOf(onto), clientY);
  }

  /** What rc-tree shows while a layer is dragged over a row: the drop line is drawn above or below it. */
  const dropLineSide = () => {
    const line = document.querySelector<HTMLElement>(".ant-tree-drop-indicator");
    return line ? (line.style.top ? "above" : line.style.bottom ? "below" : "inside") : "none";
  };

  it("the gesture of the drag tests draws the drop line above the row for its upper half and below it for its lower half", async () => {
    stubRowRectangles();
    await mountPanel(DRAG_DSL);
    dragOver("button1", "text1", UPPER_HALF_Y);
    expect(dropLineSide()).toBe("above");
    dragOver("button1", "text2", LOWER_HALF_Y);
    expect(dropLineSide()).toBe("below");
  }, COLD_TEST_TIMEOUT_MS);

  it("offers no dragging while the layers are switched off", async () => {
    await mountPanel();
    expect(rowOf("text1")).toHaveAttribute("draggable", "false");
  }, COLD_TEST_TIMEOUT_MS);

  it("offers dragging when the layers are switched on", async () => {
    await mountPanel(DRAG_DSL);
    expect(rowOf("text1")).toHaveAttribute("draggable", "true");
  }, COLD_TEST_TIMEOUT_MS);

  it("dropping a layer on the upper half of another one places it before that one and renumbers the layers", async () => {
    stubRowRectangles();
    const { app } = await mountPanel(DRAG_DSL);
    drag("button1", "text1", UPPER_HALF_Y);
    act(() => app.flush());
    console.log(LOG_TAG, "order after the drop", titles(), positions(app));
    expect(titles()).toEqual(["button1", "text1", "text2"]);
    expect(positions(app)).toEqual({ b1: 0, t1: 1, t2: 2 });
  }, COLD_TEST_TIMEOUT_MS);

  it("the new order is the order of a panel opened afterwards", async () => {
    stubRowRectangles();
    const { app, view } = await mountPanel(DRAG_DSL);
    drag("button1", "text1", UPPER_HALF_Y);
    act(() => app.flush());
    view.unmount();
    app.render({ views: (root) => <LeftLayersContent uiComp={root.children.ui} /> });
    expect(titles()).toEqual(["button1", "text1", "text2"]);
  }, COLD_TEST_TIMEOUT_MS);

  it("dragging a layer in a module renumbers the layout of the module container", async () => {
    stubRowRectangles();
    resetEditorLayoutStore();
    mountGlobalInstances();
    const moduleDsl = {
      ui: {
        compType: "module",
        comp: {
          container: {
            items: { t1: { compType: "text", comp: { text: "a" }, name: "text1" }, t2: { compType: "text", comp: { text: "b" }, name: "text2" } },
            layout: { t1: { i: "t1", x: 0, y: 0, w: 6, h: 5, pos: 0 }, t2: { i: "t2", x: 0, y: 5, w: 6, h: 5, pos: 1 } },
          },
        },
      },
      hooks: [],
      settings: { disableCollision: true },
    };
    const app = await mountAppRoot(moduleDsl as any, { isModule: true });
    app.render({ views: (root) => <LeftLayersContent uiComp={root.children.ui} /> });
    drag("text2", "text1", UPPER_HALF_Y);
    act(() => app.flush());
    const layout = (app.root().toJsonValue() as any).ui.comp.container.layout;
    expect(titles()).toEqual(["text2", "text1"]);
    expect({ t1: layout.t1.pos, t2: layout.t2.pos }).toEqual({ t1: 1, t2: 0 });
  }, COLD_TEST_TIMEOUT_MS);

  // COV-DEF-329: the drop handler uses the position of the target row and ignores the drop position of the tree. A layer
  // dropped below a row, or between two rows (which the tree reports as "after the row above"), lands before the row the tree
  // names, and a layer cannot be moved to the end (plans/coverage-defects.md)
  describe("COV-DEF-329", () => {
    // the layers start with positions that are no 0, 1, 2: they are renumbered only when the drop reaches the handler
    const SPREAD_DSL = {
      ...DRAG_DSL,
      ui: { ...DRAG_DSL.ui, layout: { t1: { ...DRAG_DSL.ui.layout.t1, pos: 10 }, t2: { ...DRAG_DSL.ui.layout.t2, pos: 20 }, b1: { ...DRAG_DSL.ui.layout.b1, pos: 30 } } },
    };

    it.each([
      ["lower half of the next one", "text1", "text2", LOWER_HALF_Y],
      ["upper half of the row below another one", "button1", "text2", UPPER_HALF_Y],
    ])("COV-DEF-329 precondition: the gesture on the %s ends with a drop that reaches the handler", async (_label, from, onto, y) => {
      stubRowRectangles();
      const { app } = await mountPanel(SPREAD_DSL);
      expect(Object.values(positions(app)).sort()).toEqual([10, 20, 30]);
      drag(from, onto, y);
      act(() => app.flush());
      // whatever the order is, nothing is lost or doubled, and the layers were renumbered
      expect(titles().sort()).toEqual(["button1", "text1", "text2"]);
      expect(Object.values(positions(app)).sort()).toEqual([0, 1, 2]);
    }, COLD_TEST_TIMEOUT_MS);

    describe("a layer dropped on the lower half of the next one", () => {
      beforeEach(async () => {
        stubRowRectangles();
        const { app } = await mountPanel(DRAG_DSL);
        drag("text1", "text2", LOWER_HALF_Y);
        act(() => app.flush());
      }, COLD_TEST_TIMEOUT_MS);

      it.failing("COV-DEF-329: a layer dropped on the lower half of the next one is placed after it", () => {
        expect(titles()).toEqual(["text2", "text1", "button1"]);
      });
    });

    describe("a layer dropped on the upper half of the row below another one", () => {
      beforeEach(async () => {
        stubRowRectangles();
        const { app } = await mountPanel(DRAG_DSL);
        drag("button1", "text2", UPPER_HALF_Y);
        act(() => app.flush());
      }, COLD_TEST_TIMEOUT_MS);

      it.failing("COV-DEF-329: a layer dropped between two others is placed between them", () => {
        expect(titles()).toEqual(["text1", "button1", "text2"]);
      });
    });
  });
});

describe("LeftLayersContent defects", () => {
  // COV-DEF-327: the panel memoises its tree without `checkedKeys` and `selectedActionKey`, so a check, a second check
  // and an action chosen after the value was typed do not show until something else changes (plans/coverage-defects.md)
  describe("COV-DEF-327", () => {
    it("COV-DEF-327 precondition: a check reaches the editor selection, and an action chosen BEFORE the value enables the button", async () => {
      const { app } = await mountPanel();
      fireEvent.click(checkboxOf("text1"));
      expect(Array.from(app.editorState().selectedCompNames)).toEqual(["text1"]);
      fireEvent.mouseEnter(actionButton());
      fireEvent.click(actionButton());
      fireEvent.click(await screen.findByText("Hide Component"));
      fireEvent.change(valueInput(), { target: { value: "true" } });
      await waitFor(() => expect(screen.getByRole("button", { name: "Apply Action" })).toBeEnabled());
    });

    describe("checkbox state", () => {
      let app: MountedAppRoot;
      beforeEach(async () => {
        ({ app } = await mountPanel());
        fireEvent.click(checkboxOf("text1"));
        fireEvent.click(checkboxOf("button1"));
      });

      it.failing("COV-DEF-327: both components checked in the panel show as checked", () => {
        expect(isShownChecked("text1")).toBe(true);
        expect(isShownChecked("button1")).toBe(true);
      });

      it.failing("COV-DEF-327: checking a second component keeps the first one selected", () => {
        expect(Array.from(app.editorState().selectedCompNames).sort()).toEqual(["button1", "text1"]);
      });
    });

    describe("bulk action over two checked components", () => {
      let app: MountedAppRoot;
      beforeEach(async () => {
        ({ app } = await mountPanel());
        fireEvent.click(checkboxOf("text1"));
        fireEvent.click(checkboxOf("text2"));
        fireEvent.mouseEnter(actionButton());
        fireEvent.click(actionButton());
        fireEvent.click(await screen.findByText("Hide Component"));
        fireEvent.change(valueInput(), { target: { value: "true" } });
        await waitFor(() => expect(screen.getByRole("button", { name: "Apply Action" })).toBeEnabled());
        fireEvent.click(screen.getByRole("button", { name: "Apply Action" }));
        act(() => app.flush());
      });

      it.failing("COV-DEF-327: the action reaches both checked components", () => {
        const hidden = (key: string) => itemOf(app, key).children.comp.children.hidden.getView();
        expect(hidden("t1")).toBe(true);
        expect(hidden("t2")).toBe(true);
      });
    });

    describe("action chosen after the value", () => {
      beforeEach(async () => {
        await mountPanel();
        fireEvent.change(valueInput(), { target: { value: "true" } });
        fireEvent.mouseEnter(actionButton());
        fireEvent.click(actionButton());
        fireEvent.click(await screen.findByText("Hide Component"));
      });

      it.failing("COV-DEF-327: choosing an action enables Apply Action at once", () => {
        expect(screen.getByRole("button", { name: "Apply Action" })).toBeEnabled();
      });
    });
  });

  // The colour fallback of the handler (`color || '#ffffff'`) is never reached from the screen: the real colour picker
  // (components/ThemeSettingsSelector) does not report an empty colour (COV-DEAD, see the report), so there is no clear event.
  it("a picked colour reaches the style of the checked component", async () => {
    const { app } = await mountPanel();
    fireEvent.click(checkboxOf("text1"));
    fireEvent.change(valueInput(), { target: { value: "x" } });
    fireEvent.click(screen.getByText("pick background"));
    act(() => app.flush());
    expect(styleOf(app, "t1").background).toBe("#123456");
  });
});

describe("LeftLayersContent dragging layers between levels", () => {
  const ROW_HEIGHT_PX = 26;
  const UPPER_HALF_Y = 5;
  const TWO_INNER_DSL = {
    ui: {
      items: {
        c1: {
          compType: "container",
          name: "container1",
          comp: {
            container: {
              items: {
                i1: { compType: "text", comp: { text: "one" }, name: "innerOne" },
                i2: { compType: "text", comp: { text: "two" }, name: "innerTwo" },
              },
              layout: { i1: { i: "i1", x: 0, y: 0, w: 6, h: 5 }, i2: { i: "i2", x: 6, y: 0, w: 6, h: 5 } },
            },
          },
        },
        b1: { compType: "button", comp: { text: "go" }, name: "button1" },
      },
      layout: {
        c1: { i: "c1", x: 0, y: 0, w: 12, h: 10, pos: 0 },
        b1: { i: "b1", x: 0, y: 10, w: 6, h: 5, pos: 1 },
      },
    },
    hooks: [],
    settings: { disableCollision: true },
  };
  const rowOf = (name: string) => screen.getByText(name).closest(".ant-tree-treenode") as HTMLElement;
  const topLevelPositions = (app: MountedAppRoot) =>
    Object.fromEntries(Object.entries((app.root().toJsonValue() as any).ui.layout).map(([key, item]: [string, any]) => [key, item.pos]));

  async function mountOpenContainer() {
    restoreProperty(Element.prototype, "getBoundingClientRect", Object.getOwnPropertyDescriptor(Element.prototype, "getBoundingClientRect"));
    Element.prototype.getBoundingClientRect = () =>
      ({ top: 0, left: 0, x: 0, y: 0, width: 200, height: ROW_HEIGHT_PX, bottom: ROW_HEIGHT_PX, right: 200, toJSON: () => ({}) } as DOMRect);
    const { app } = await mountPanel(TWO_INNER_DSL);
    fireEvent.click((rowOf("container1")).querySelector(".ant-tree-switcher") as HTMLElement);
    await waitFor(() => expect(titles()).toContain("innerTwo"));
    return app;
  }

  function drag(from: string, onto: string) {
    fireEvent.dragStart(rowOf(from), { clientY: UPPER_HALF_Y });
    fireEvent.dragEnter(rowOf(onto), { clientY: UPPER_HALF_Y });
    fireEvent.dragOver(rowOf(onto), { clientY: UPPER_HALF_Y });
    fireEvent.drop(rowOf(onto), { clientY: UPPER_HALF_Y });
  }

  it("a layer dropped onto a layer of another level changes nothing", async () => {
    const app = await mountOpenContainer();
    const before = JSON.stringify(app.root().toJsonValue());
    drag("innerTwo", "button1");
    act(() => app.flush());
    expect(JSON.stringify(app.root().toJsonValue())).toBe(before);
    expect(topLevelPositions(app)).toEqual({ c1: 0, b1: 1 });
  }, COLD_TEST_TIMEOUT_MS);
});

describe("LeftLayersContent components inside a container", () => {
  const NESTED_DSL = {
    ui: {
      items: {
        c1: {
          compType: "container",
          name: "container1",
          comp: {
            container: {
              items: { i1: { compType: "text", comp: { text: "inner" }, name: "innerText" } },
              layout: { i1: { i: "i1", x: 0, y: 0, w: 6, h: 5 } },
            },
          },
        },
        b1: { compType: "button", comp: { text: "go" }, name: "button1" },
      },
      layout: {
        c1: { i: "c1", x: 0, y: 0, w: 12, h: 10, pos: 0 },
        b1: { i: "b1", x: 0, y: 10, w: 6, h: 5, pos: 1 },
      },
    },
    hooks: [],
    settings: { disableCollision: true },
  };
  const switcherOf = (name: string) =>
    (screen.getByText(name).closest(".ant-tree-treenode") as HTMLElement).querySelector(".ant-tree-switcher") as HTMLElement;

  it("lists a component of a container below the container and offers no check box for it", async () => {
    await mountPanel(NESTED_DSL);
    expect(titles()).toEqual(["container1", "button1"]);
    fireEvent.click(switcherOf("container1"));
    await waitFor(() => expect(titles()).toContain("innerText"));
    const inner = screen.getByText("innerText").closest(".ant-tree-treenode") as HTMLElement;
    expect(inner.querySelector(".ant-tree-checkbox")).toHaveClass("ant-tree-checkbox-disabled");
    expect(checkboxOf("container1").closest(".ant-tree-checkbox")).not.toHaveClass("ant-tree-checkbox-disabled");
  }, COLD_TEST_TIMEOUT_MS);

  it("a layer dragged over a container opens it", async () => {
    await mountPanel(NESTED_DSL);
    fireEvent.dragStart(screen.getByText("button1").closest(".ant-tree-treenode") as HTMLElement);
    fireEvent.dragEnter(screen.getByText("container1").closest(".ant-tree-treenode") as HTMLElement);
    await waitFor(() => expect(titles()).toContain("innerText"), { timeout: 3000 });
  }, COLD_TEST_TIMEOUT_MS);
});

describe("LeftLayersContent disabling components", () => {
  const applyButton = () => screen.getByRole("button", { name: "Apply Action" });
  let app: MountedAppRoot;

  beforeEach(async () => {
    ({ app } = await mountPanel());
    fireEvent.click(checkboxOf("button1"));
    fireEvent.mouseEnter(actionButton());
    fireEvent.click(actionButton());
    fireEvent.click(await screen.findByText("Disable Component"));
    fireEvent.change(valueInput(), { target: { value: "true" } });
    await waitFor(() => expect(applyButton()).toBeEnabled());
    fireEvent.click(applyButton());
    act(() => app.flush());
  }, COLD_TEST_TIMEOUT_MS);

  it("leaves the other components and the visibility of the button alone", () => {
    expect(itemOf(app, "t1").children.comp.children.disabled?.getView()).toBeFalsy();
    expect(itemOf(app, "b1").children.comp.children.hidden.getView()).toBe(false);
  });

  // COV-DEF-337: the "Disable Component" action has the key `disable`, a component's property is `disabled`, so nothing is changed (plans/coverage-defects.md)
  it.failing("COV-DEF-337: the checked component ends up disabled", () => {
    expect(itemOf(app, "b1").children.comp.children.disabled.getView()).toBe(true);
  });
});
