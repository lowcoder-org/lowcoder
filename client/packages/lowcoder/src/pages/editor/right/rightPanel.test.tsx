import "@testing-library/jest-dom";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { mountAppRoot, MountedAppRoot } from "test/compHarness.test.helpers";
import { mountGlobalInstances, TWO_TEXTS_DSL } from "test/editorShell/editorShell.test.helpers";
import { stubAxios } from "test/httpBoundary.test.helpers";
import { trans } from "i18n";
import { trans as transDesign } from "i18n/design";
import RightPanel from "pages/editor/right/RightPanel";
import PropertyView from "pages/editor/right/PropertyView";

jest.mock("components/DraggableTree/DraggableTree", () =>
  require("test/editorShell/editorShell.test.helpers").draggableTreeStandIn()
);

const COLD_TEST_TIMEOUT_MS = 20000;
const LOG_TAG = "[rightPanel]";
const MODULE_DSL = {
  ui: {
    compType: "module",
    comp: {
      container: {
        items: { t1: { compType: "text", comp: { text: "a" }, name: "text1" } },
        layout: { t1: { i: "t1", x: 0, y: 0, w: 6, h: 5 } },
      },
    },
  },
  hooks: [],
};
const NAV_DSL = { ui: { compType: "nav", comp: {} }, hooks: [] };

async function mountRight(options: { dsl?: unknown; showPropertyPane?: boolean; isModule?: boolean } = {}) {
  mountGlobalInstances();
  stubAxios({});
  const app = await mountAppRoot((options.dsl ?? TWO_TEXTS_DSL) as any, { isModule: options.isModule });
  const onTabChange = jest.fn();
  const onCompDrag = jest.fn();
  const view = app.render({
    views: (root) => (
      <RightPanel uiComp={root.children.ui} onCompDrag={onCompDrag} onTabChange={onTabChange} showPropertyPane={!!options.showPropertyPane} />
    ),
  });
  return { app, view, onTabChange, onCompDrag };
}

const tabTitle = (key: string) => screen.getByText(trans(key));

describe("RightPanel", () => {
  it("opens on the insert tab and lists the components to insert", async () => {
    await mountRight();
    expect(tabTitle("rightPanel.createTab")).toBeInTheDocument();
    expect(screen.getByPlaceholderText(trans("rightPanel.searchPlaceHolder"))).toBeInTheDocument();
  }, COLD_TEST_TIMEOUT_MS);

  it("opens on the property tab when the editor asks for the property pane", async () => {
    await mountRight({ showPropertyPane: true });
    expect(screen.getByText(trans("rightPanel.noSelectedComps"))).toBeInTheDocument();
    expect(screen.queryByPlaceholderText(trans("rightPanel.searchPlaceHolder"))).not.toBeInTheDocument();
  }, COLD_TEST_TIMEOUT_MS);

  it("clicking a tab reports it, and the shown tab follows the editor's choice", async () => {
    const { onTabChange, view, app } = await mountRight();
    fireEvent.click(tabTitle("rightPanel.propertyTab"));
    expect(onTabChange).toHaveBeenCalledWith("property");
    // the editor decides which tab is active: nothing changed there, so the insert tab is still shown
    expect(screen.getByPlaceholderText(trans("rightPanel.searchPlaceHolder"))).toBeInTheDocument();
    view.rerender(
      app.wrap(<RightPanel uiComp={app.root().children.ui} onCompDrag={jest.fn()} onTabChange={onTabChange} showPropertyPane />)
    );
    await waitFor(() => expect(screen.getByText(trans("rightPanel.noSelectedComps"))).toBeInTheDocument());
    fireEvent.click(tabTitle("rightPanel.createTab"));
    expect(onTabChange).toHaveBeenLastCalledWith("insert");
  }, COLD_TEST_TIMEOUT_MS);

  it("an aggregation app (navigation layout) has no insert tab and shows its properties", async () => {
    await mountRight({ dsl: NAV_DSL });
    expect(screen.queryByText(trans("rightPanel.createTab"))).not.toBeInTheDocument();
    expect(screen.getByText(trans("rightPanel.propertyTab"))).toBeInTheDocument();
    expect(screen.queryByPlaceholderText(trans("rightPanel.searchPlaceHolder"))).not.toBeInTheDocument();
  }, COLD_TEST_TIMEOUT_MS);

  it("forwards the drag of an inserted component", async () => {
    const { onCompDrag } = await mountRight();
    const tile = screen.getAllByTestId("insert-comp-table")[0];
    fireEvent.dragStart(tile, { dataTransfer: { setData: jest.fn(), setDragImage: jest.fn() } });
    expect(onCompDrag).toHaveBeenCalledWith("table");
  }, COLD_TEST_TIMEOUT_MS);
});

describe("PropertyView", () => {
  async function mountProperty(dsl: unknown = TWO_TEXTS_DSL, isModule = false) {
    mountGlobalInstances();
    const app = await mountAppRoot(dsl as any, { isModule });
    const view = app.render({ views: (root) => <PropertyView uiComp={root.children.ui} /> });
    return { app, view };
  }
  const select = (app: MountedAppRoot, ...names: string[]) => act(() => app.editorState().setSelectedCompNames(new Set(names)));

  it("asks to select a component when nothing is selected", async () => {
    await mountProperty();
    expect(screen.getByText(trans("rightPanel.noSelectedComps"))).toBeInTheDocument();
  }, COLD_TEST_TIMEOUT_MS);

  it("shows the property sections of the one selected component", async () => {
    const { app } = await mountProperty();
    select(app, "text1");
    console.log(LOG_TAG, "text in the document", document.body.textContent?.slice(0, 120));
    expect(screen.queryByText(trans("rightPanel.noSelectedComps"))).not.toBeInTheDocument();
    expect(await screen.findByText(transDesign("prop.basic"))).toBeInTheDocument();
  }, COLD_TEST_TIMEOUT_MS);

  it("with several selected components lists them, and a click on one selects only that one", async () => {
    const { app } = await mountProperty();
    select(app, "text1", "text2");
    expect(await screen.findByText(transDesign("comp.selectedCompsTitle", { selectCompNum: 2 }))).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "text2" }));
    expect(Array.from(app.editorState().selectedCompNames)).toEqual(["text2"]);
  }, COLD_TEST_TIMEOUT_MS);

  it("the batch delete removes every selected component after the confirmation", async () => {
    const { app } = await mountProperty();
    select(app, "text1", "text2");
    fireEvent.click(await screen.findByRole("button", { name: transDesign("comp.batchDelete") }));
    fireEvent.click(await screen.findByRole("button", { name: trans("delete") }));
    await waitFor(() => expect(Object.keys(app.editorState().getUIComp().getTopCompItems())).toEqual([]));
  }, COLD_TEST_TIMEOUT_MS);

  it("a module with nothing selected shows the module's own properties", async () => {
    await mountProperty(MODULE_DSL, true);
    expect(screen.queryByText(trans("rightPanel.noSelectedComps"))).not.toBeInTheDocument();
  }, COLD_TEST_TIMEOUT_MS);

  it("without a ui comp the empty hint is shown", async () => {
    mountGlobalInstances();
    const app = await mountAppRoot(TWO_TEXTS_DSL as any);
    app.render({ views: () => <PropertyView /> });
    expect(screen.getByText(trans("rightPanel.noSelectedComps"))).toBeInTheDocument();
  }, COLD_TEST_TIMEOUT_MS);
});
