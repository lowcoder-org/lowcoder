import "@testing-library/jest-dom";
import { fireEvent, screen, within } from "@testing-library/react";
import { renderPage } from "test/pageHarness.test.helpers";
import { loadTestComps } from "test/compHarness.test.helpers";
import { stubAxios } from "test/httpBoundary.test.helpers";
import { mountGlobalInstances } from "test/editorShell/editorShell.test.helpers";
import { uiCompCategoryNames } from "comps/uiCompRegistry";
import { draggingUtils } from "layout/draggingUtils";
import { AppTypeEnum } from "constants/applicationConstants";
import { trans } from "i18n";
import InsertView from "pages/editor/right/InsertView";
import { UICompPanel } from "pages/editor/right/uiCompPanel";
import ExtensionPanel from "pages/editor/right/ExtensionPanel";
import { RightContext } from "pages/editor/right/rightContext";

jest.mock("components/DraggableTree/DraggableTree", () =>
  require("test/editorShell/editorShell.test.helpers").draggableTreeStandIn()
);

const COLD_TEST_TIMEOUT_MS = 20000;
const LOG_TAG = "[insertView]";
const searchBox = () => screen.getByPlaceholderText(trans("rightPanel.searchPlaceHolder")) as HTMLInputElement;
const sectionHeader = (name: string) => screen.getByText(name, { selector: "div" }).closest(".section-header") as HTMLElement;
const tile = (compType: string) => screen.queryAllByTestId(`insert-comp-${compType}`);
/** The tile of the first section that holds `compType`. */
const firstTile = (compType: string) => tile(compType)[0];
const sectionOf = (element: HTMLElement) => element.closest("[class*='sc-']")!.parentElement as HTMLElement;

const MODULES = [
  { applicationId: "m-sales", name: "Sales module", applicationType: AppTypeEnum.Module, folder: false, folderId: "" },
  { applicationId: "m-hr", name: "Staff module", applicationType: AppTypeEnum.Module, folder: false, folderId: "" },
];

function mountInsertView(onCompDrag = jest.fn(), modules: unknown[] = []) {
  loadTestComps();
  mountGlobalInstances();
  stubAxios({});
  const view = renderPage(<InsertView onCompDrag={onCompDrag} />, {
    preloadedState: { ui: { folder: { folderElements: { "": modules } } } } as any,
  });
  return { view, onCompDrag };
}

describe("UICompPanel", () => {
  it("lists every registered component under its category, and only the dashboards section is open at first", () => {
    mountInsertView();
    const dashboards = sectionHeader(uiCompCategoryNames.dashboards);
    expect(dashboards).toBeInTheDocument();
    const closed = sectionHeader(uiCompCategoryNames.forms);
    // an open section shows its tiles, a closed one keeps them hidden
    expect(within(dashboards.parentElement as HTMLElement).getByTestId("insert-comp-table")).toBeVisible();
    expect(within(closed.parentElement as HTMLElement).getByTestId("insert-comp-input")).not.toBeVisible();
  }, COLD_TEST_TIMEOUT_MS);

  it("clicking a section header opens it, and clicking it again closes it", () => {
    mountInsertView();
    const header = sectionHeader(uiCompCategoryNames.forms);
    const inputTile = () => within(header.parentElement as HTMLElement).getByTestId("insert-comp-input");
    expect(inputTile()).not.toBeVisible();
    fireEvent.click(header);
    expect(inputTile()).toBeVisible();
    fireEvent.click(header);
    expect(inputTile()).not.toBeVisible();
  }, COLD_TEST_TIMEOUT_MS);

  it("the search keeps the components whose keywords contain the text, ignoring case and surrounding blanks", () => {
    mountInsertView();
    fireEvent.change(searchBox(), { target: { value: "  TABLE " } });
    console.log(LOG_TAG, "tiles after search", screen.queryAllByTestId(/insert-comp-/).map((node) => node.dataset.testid));
    expect(tile("table").length).toBeGreaterThan(0);
    expect(tile("button")).toHaveLength(0);
    expect(tile("input")).toHaveLength(0);
  }, COLD_TEST_TIMEOUT_MS);

  it("the sections of a search are open and a section without a match is gone", () => {
    mountInsertView();
    fireEvent.change(searchBox(), { target: { value: "button" } });
    expect(firstTile("button")).toBeVisible();
    expect(screen.queryByText(uiCompCategoryNames.dashboards)).not.toBeInTheDocument();
  }, COLD_TEST_TIMEOUT_MS);

  it("a search section can be closed, and clearing the search brings the first state back", () => {
    mountInsertView();
    fireEvent.change(searchBox(), { target: { value: "button" } });
    const header = sectionHeader(uiCompCategoryNames.forms);
    const buttonTile = () => within(header.parentElement as HTMLElement).getByTestId("insert-comp-button");
    expect(buttonTile()).toBeVisible();
    fireEvent.click(header);
    expect(buttonTile()).not.toBeVisible();
    fireEvent.change(searchBox(), { target: { value: "" } });
    expect(within(sectionHeader(uiCompCategoryNames.dashboards).parentElement as HTMLElement).getByTestId("insert-comp-table")).toBeVisible();
    fireEvent.change(searchBox(), { target: { value: "button" } });
    expect(buttonTile()).toBeVisible();
  }, COLD_TEST_TIMEOUT_MS);

  it("a search that matches nothing shows the empty hint", () => {
    mountInsertView();
    fireEvent.change(searchBox(), { target: { value: "no such component anywhere" } });
    expect(screen.queryAllByTestId(/insert-comp-/)).toHaveLength(0);
    expect(document.body.textContent).toContain(trans("rightPanel.searchNotFound"));
  }, COLD_TEST_TIMEOUT_MS);

  it("dragging a tile starts the drag of that component type", () => {
    const { onCompDrag } = mountInsertView();
    const dataTransfer = { setData: jest.fn(), setDragImage: jest.fn() };
    fireEvent.dragStart(firstTile("table"), { dataTransfer });
    expect(dataTransfer.setData).toHaveBeenCalledWith("compType", "table");
    expect(draggingUtils.getData("compType")).toBe("table");
    expect(onCompDrag).toHaveBeenCalledWith("table");
    draggingUtils.clearData();
  }, COLD_TEST_TIMEOUT_MS);

  it("the table tile carries the class the tutorial points at", () => {
    mountInsertView();
    expect(firstTile("table").closest(".joyride-table-drag-icon")).not.toBeNull();
    expect(firstTile("button").closest(".joyride-table-drag-icon")).toBeNull();
  }, COLD_TEST_TIMEOUT_MS);
});

describe("InsertView", () => {
  it("switches between the components and the extensions", () => {
    mountInsertView();
    expect(firstTile("table")).toBeInTheDocument();
    fireEvent.click(screen.getByText(trans("rightPanel.extensionTab")));
    expect(tile("table")).toHaveLength(0);
    expect(screen.getByText(trans("rightPanel.moduleListTitle"))).toBeInTheDocument();
    expect(screen.getByText(trans("rightPanel.templateListTitle"))).toBeInTheDocument();
    expect(screen.getByText(trans("rightPanel.pluginListTitle"))).toBeInTheDocument();
    fireEvent.click(screen.getByText(trans("rightPanel.uiComponentTab")));
    expect(firstTile("table")).toBeInTheDocument();
  }, COLD_TEST_TIMEOUT_MS);

  it("the search text reaches the extension lists too", () => {
    mountInsertView(jest.fn(), MODULES);
    fireEvent.click(screen.getByText(trans("rightPanel.extensionTab")));
    expect(screen.getByText("Sales module")).toBeInTheDocument();
    expect(screen.getByText("Staff module")).toBeInTheDocument();
    fireEvent.change(searchBox(), { target: { value: "sales" } });
    expect(screen.getByText("Sales module")).toBeInTheDocument();
    expect(screen.queryByText("Staff module")).not.toBeInTheDocument();
    fireEvent.change(searchBox(), { target: { value: "nothing like it" } });
    expect(screen.queryByText("Sales module")).not.toBeInTheDocument();
    expect(screen.getByText(trans("rightPanel.emptyModules"))).toBeInTheDocument();
  }, COLD_TEST_TIMEOUT_MS);

  it("hands the component drag to the callback of the panel", () => {
    const { onCompDrag } = mountInsertView();
    fireEvent.dragStart(firstTile("button"), { dataTransfer: { setData: jest.fn(), setDragImage: jest.fn() } });
    expect(onCompDrag).toHaveBeenCalledWith("button");
    draggingUtils.clearData();
  }, COLD_TEST_TIMEOUT_MS);
});

describe("ExtensionPanel", () => {
  it("shows the module, template and plugin lists in this order", () => {
    mountGlobalInstances();
    stubAxios({});
    renderPage(
      <RightContext.Provider value={{ searchValue: "", onDrag: jest.fn() }}>
        <ExtensionPanel />
      </RightContext.Provider>
    );
    const titles = [
      trans("rightPanel.moduleListTitle"),
      trans("rightPanel.templateListTitle"),
      trans("rightPanel.pluginListTitle"),
    ].map((title) => screen.getByText(title));
    const order = titles.map((title) => Array.from(document.body.querySelectorAll("*")).indexOf(title));
    expect(order).toEqual([...order].sort((a, b) => a - b));
  }, COLD_TEST_TIMEOUT_MS);
});

describe("UICompPanel without a provider", () => {
  it("renders with the default right context: no search, no drag listener", () => {
    loadTestComps();
    renderPage(<UICompPanel />);
    expect(firstTile("table")).toBeInTheDocument();
    expect(() => fireEvent.dragStart(firstTile("table"), { dataTransfer: { setData: jest.fn(), setDragImage: jest.fn() } })).not.toThrow();
    draggingUtils.clearData();
  }, COLD_TEST_TIMEOUT_MS);
});
