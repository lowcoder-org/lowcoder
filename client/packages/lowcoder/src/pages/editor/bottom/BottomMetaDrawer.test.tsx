import "@testing-library/jest-dom";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { createTestStore, renderPage } from "test/pageHarness.test.helpers";
import { registerRestorer } from "test/teardown.test.helpers";
import { mountGlobalInstances } from "test/editorShell/editorShell.test.helpers";
import { ReduxActionTypes } from "constants/reduxActionConstants";
import { trans } from "i18n";
import BottomMetaDrawer, { DataSourceStructureTree } from "pages/editor/bottom/BottomMetaDrawer";

jest.mock("copy-to-clipboard", () => jest.fn());
const copy = require("copy-to-clipboard") as jest.Mock;

const LOG_TAG = "[BottomMetaDrawer]";
const COLD_TEST_TIMEOUT_MS = 20000;
const DATASOURCE_ID = "ds-1";
const STRUCTURED_TYPE = "mysql";
const PLAIN_TYPE = "restApi";
const STRUCTURE = [
  { name: "users", columns: [{ name: "id", type: "int" }, { name: "email", type: "text" }] },
  { name: "orders", columns: [{ name: "total", type: "decimal" }] },
];

function mount(ui: JSX.Element, options: { structure?: unknown; hasStructureInfo?: boolean } = {}) {
  const { store } = createTestStore({
    preloadedState: {
      entities: {
        datasource: { structure: options.structure === undefined ? { [DATASOURCE_ID]: STRUCTURE } : options.structure },
        plugins: {
          data: [
            { id: STRUCTURED_TYPE, name: "MySQL", hasStructureInfo: options.hasStructureInfo ?? true },
            { id: PLAIN_TYPE, name: "REST", hasStructureInfo: false },
          ],
        },
      },
    } as any,
  });
  const dispatch = jest.spyOn(store, "dispatch");
  registerRestorer(() => dispatch.mockRestore());
  renderPage(ui, { store });
  return { store, dispatch };
}
const fetches = (dispatch: jest.SpyInstance) =>
  dispatch.mock.calls.map(([action]) => action).filter((action: any) => action?.type === ReduxActionTypes.FETCH_DATASOURCE_STRUCTURE_INIT);
const searchBox = () => screen.getByPlaceholderText(trans("bottomPanel.metaSearchPlaceholder")) as HTMLInputElement;
const treeTitles = () => Array.from(document.querySelectorAll(".ant-tree-title")).map((node) => node.textContent);

describe("DataSourceStructureTree", () => {
  it("lists the tables and, for the first one, its columns with their types", () => {
    mount(<DataSourceStructureTree dataSourceId={DATASOURCE_ID} datasourceType={STRUCTURED_TYPE} />);
    console.log(LOG_TAG, "tree", treeTitles());
    expect(screen.getByText("users")).toBeInTheDocument();
    expect(screen.getByText("orders")).toBeInTheDocument();
    expect(screen.getByText("email")).toBeInTheDocument();
    expect(screen.getByText("text")).toBeInTheDocument();
    // the second table is collapsed
    expect(screen.queryByText("decimal")).not.toBeInTheDocument();
    expect(screen.getByText(trans("bottomPanel.allData"))).toBeInTheDocument();
  }, COLD_TEST_TIMEOUT_MS);

  it("fetches the structure when the type of the datasource has one", () => {
    const { dispatch } = mount(<DataSourceStructureTree dataSourceId={DATASOURCE_ID} datasourceType={STRUCTURED_TYPE} />);
    expect(fetches(dispatch)).toHaveLength(1);
    expect(fetches(dispatch)[0].payload).toEqual({ datasourceId: DATASOURCE_ID });
  }, COLD_TEST_TIMEOUT_MS);

  it("does not fetch for a type without structure information", () => {
    const { dispatch } = mount(<DataSourceStructureTree dataSourceId={DATASOURCE_ID} datasourceType={PLAIN_TYPE} />);
    expect(fetches(dispatch)).toHaveLength(0);
  }, COLD_TEST_TIMEOUT_MS);

  it("says there is no metadata when none was loaded", () => {
    mount(<DataSourceStructureTree dataSourceId="other" datasourceType={STRUCTURED_TYPE} />);
    expect(screen.getByText(trans("bottomPanel.noMetadata"))).toBeInTheDocument();
    expect(screen.queryByPlaceholderText(trans("bottomPanel.metaSearchPlaceholder"))).not.toBeInTheDocument();
  }, COLD_TEST_TIMEOUT_MS);

  it("the search keeps the tables whose name matches and the tables with a matching column, in lower case", () => {
    mount(<DataSourceStructureTree dataSourceId={DATASOURCE_ID} datasourceType={STRUCTURED_TYPE} />);
    fireEvent.change(searchBox(), { target: { value: "ORD" } });
    expect(treeTitles().filter((title) => ["users", "orders"].includes(title ?? ""))).toEqual(["orders"]);
    fireEvent.change(searchBox(), { target: { value: "email" } });
    expect(screen.getByText("users")).toBeInTheDocument();
    expect(screen.getByText("email")).toBeInTheDocument();
    expect(screen.queryByText("id")).not.toBeInTheDocument();
    expect(screen.queryByText("orders")).not.toBeInTheDocument();
  }, COLD_TEST_TIMEOUT_MS);

  it("clearing the search brings the whole list back", () => {
    mount(<DataSourceStructureTree dataSourceId={DATASOURCE_ID} datasourceType={STRUCTURED_TYPE} />);
    fireEvent.change(searchBox(), { target: { value: "zzz" } });
    expect(screen.queryByText("users")).not.toBeInTheDocument();
    fireEvent.change(searchBox(), { target: { value: "" } });
    expect(screen.getByText("users")).toBeInTheDocument();
    expect(screen.getByText("orders")).toBeInTheDocument();
  }, COLD_TEST_TIMEOUT_MS);

  it("hovering a table shows a button that copies its name", () => {
    mountGlobalInstances();
    mount(<DataSourceStructureTree dataSourceId={DATASOURCE_ID} datasourceType={STRUCTURED_TYPE} />);
    const row = screen.getByText("orders").parentElement as HTMLElement;
    expect(row.querySelector("svg")).toBeNull();
    fireEvent.mouseEnter(row);
    expect(row.querySelector("svg")).not.toBeNull();
    fireEvent.click(row.querySelector("svg") as unknown as HTMLElement);
    expect(copy).toHaveBeenCalledWith("orders");
    fireEvent.mouseLeave(row);
    expect(row.querySelector("svg")).toBeNull();
  }, COLD_TEST_TIMEOUT_MS);

  it("a table without columns is listed and expands to nothing", () => {
    mount(<DataSourceStructureTree dataSourceId={DATASOURCE_ID} datasourceType={STRUCTURED_TYPE} />, {
      structure: { [DATASOURCE_ID]: [{ name: "lonely", columns: [] }] },
    });
    expect(screen.getByText("lonely")).toBeInTheDocument();
    expect(treeTitles()).toEqual(["lonely"]);
  }, COLD_TEST_TIMEOUT_MS);
});

describe("BottomMetaDrawer", () => {
  const drawerOpen = () => !!document.querySelector(".ant-drawer-open");
  const titleButtons = () => screen.getAllByText(trans("bottomPanel.metaData"));

  it("shows nothing without loaded metadata", () => {
    mount(<BottomMetaDrawer dataSourceId="other" queryType={STRUCTURED_TYPE} />);
    expect(screen.queryByText(trans("bottomPanel.metaData"))).not.toBeInTheDocument();
  }, COLD_TEST_TIMEOUT_MS);

  it("starts folded, opens and folds again on a click on the title, and shows the structure when open", async () => {
    mount(<BottomMetaDrawer dataSourceId={DATASOURCE_ID} queryType={STRUCTURED_TYPE} />);
    expect(drawerOpen()).toBe(false);
    fireEvent.click(titleButtons()[0]);
    await waitFor(() => expect(drawerOpen()).toBe(true));
    expect(await screen.findByText("users")).toBeInTheDocument();
    fireEvent.click(titleButtons()[0]);
    await waitFor(() => expect(drawerOpen()).toBe(false));
  }, COLD_TEST_TIMEOUT_MS);

  it("fetches the structure for a query type that has one, and only then", () => {
    const first = mount(<BottomMetaDrawer dataSourceId={DATASOURCE_ID} queryType={STRUCTURED_TYPE} />);
    expect(fetches(first.dispatch)).toHaveLength(1);
  }, COLD_TEST_TIMEOUT_MS);

  it("does not fetch for a query type without structure information", () => {
    const second = mount(<BottomMetaDrawer dataSourceId={DATASOURCE_ID} queryType={PLAIN_TYPE} />);
    expect(fetches(second.dispatch)).toHaveLength(0);
  }, COLD_TEST_TIMEOUT_MS);
});
