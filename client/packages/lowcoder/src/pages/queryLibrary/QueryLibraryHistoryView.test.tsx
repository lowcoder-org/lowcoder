import { act, screen, waitFor } from "@testing-library/react";
import { ReduxActionTypes } from "constants/reduxActionConstants";
import { trans } from "i18n";
import { stubMatchMedia } from "test/browser.test.helpers";
import { renderAppPageWithActions } from "test/pagesMisc/pagesMisc.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { QueryLibraryHistoryView } from "./QueryLibraryHistoryView";

// The property view of a query is the code editors and the datasource forms of the queries phase; here a stand-in prints
// the name of the query the history view hands to it.
jest.mock("comps/queries/queryComp/queryPropertyView", () => {
  const actual = jest.requireActual("comps/queries/queryComp/queryPropertyView");
  return {
    ...actual,
    QueryGeneralPropertyView: (props: { comp: any }) => <div data-testid="query-view">{props.comp.children.name.getView()}</div>,
  };
});
jest.mock("pages/editor/bottom/BottomMetaDrawer", () => ({
  ...jest.requireActual("pages/editor/bottom/BottomMetaDrawer"),
  DataSourceStructureTree: () => <div data-testid="structure-tree" />,
}));

const HISTORY_TIMEOUT = 20000;
const QUERY_ID = "lib-1";
const OLD_TIME = Date.UTC(2020, 0, 15, 12, 0, 0);

const dsl = (name: string) => ({
  query: { id: QUERY_ID, name, compType: "restApi", datasourceId: "ds-1", triggerType: "manual", comp: { path: `/${name}` } },
  inputs: [],
});
const record = (id: string, tag: string, commitMessage: string, creatorName: string) => ({
  id,
  libraryQueryId: QUERY_ID,
  tag,
  commitMessage,
  createTime: OLD_TIME,
  creatorName,
  datasourceType: "restApi",
});

const RECORDS = {
  "rec-2": record("rec-2", "v1.1.0", "second commit", "Alice"),
  "rec-1": record("rec-1", "v1.0.0", "first commit", "Bob"),
};

beforeEach(() => {
  stubMatchMedia(false);
});

function renderHistory(options: { records?: Record<string, unknown>; dsls?: Record<string, unknown> } = {}) {
  const compContainer = { setComp: jest.fn() };
  const onClose = jest.fn();
  const rendered = renderAppPageWithActions(
    <QueryLibraryHistoryView libraryQueryId={QUERY_ID} compContainer={compContainer as any} onClose={onClose} />,
    {
      preloadedState: {
        entities: {
          queryLibrary: {
            queryLibraryRecords: options.records ? { [QUERY_ID]: options.records } : {},
            queryLibraryRecordsDSL: options.dsls ? { [QUERY_ID]: options.dsls } : {},
          },
        },
      } as any,
    }
  );
  return { ...rendered, compContainer, onClose };
}

const fetchActions = (rendered: ReturnType<typeof renderHistory>) => rendered.actionsOfType(ReduxActionTypes.FETCH_QUERY_LIBRARY_RECORD_DSL_INIT);

describe("QueryLibraryHistoryView", () => {
  it(
    "shows a spinner and asks for the latest definition while nothing is loaded",
    async () => {
      const rendered = renderHistory();

      expect(rendered.container.querySelector(".ant-spin")).not.toBeNull();
      expect(fetchActions(rendered)).toEqual([
        {
          type: ReduxActionTypes.FETCH_QUERY_LIBRARY_RECORD_DSL_INIT,
          payload: { libraryQueryId: QUERY_ID, libraryQueryRecordId: "latest" },
          onErrorCallback: undefined,
        },
      ]);
    },
    HISTORY_TIMEOUT
  );

  it(
    "shows the latest definition with a single latest entry when the query has no published version",
    async () => {
      renderHistory({ dsls: { latest: dsl("orders") } });

      expect(await screen.findByTestId("query-view")).toHaveTextContent("orders");
      expect(screen.getByText("latest")).toBeInTheDocument();
      expect(screen.getByText(trans("queryLibrary.readOnly"))).toBeInTheDocument();
      expect(screen.getByRole("button", { name: trans("header.recoverAppSnapshotMessage") })).toBeDisabled();
    },
    HISTORY_TIMEOUT
  );

  it(
    "lists the published versions, selects the first listed one and shows its definition and commit message",
    async () => {
      const rendered = renderHistory({ records: RECORDS, dsls: { "rec-2": dsl("orders v1.1") } });

      expect(await screen.findByTestId("query-view")).toHaveTextContent("orders v1.1");
      expect(screen.getByText("v1.1.0")).toBeInTheDocument();
      expect(screen.getByText("v1.0.0")).toBeInTheDocument();
      expect(screen.getByText("Alice")).toBeInTheDocument();
      expect(screen.getByText("Bob")).toBeInTheDocument();
      expect(screen.getByText("second commit")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: trans("header.recoverAppSnapshotMessage") })).toBeEnabled();
      // the definition of the selected version is there already: nothing is requested
      expect(fetchActions(rendered)).toEqual([]);
    },
    HISTORY_TIMEOUT
  );

  it(
    "requests the definition of another version when it is chosen, and shows it when it arrives",
    async () => {
      const user = setupUser();
      const rendered = renderHistory({ records: RECORDS, dsls: { "rec-2": dsl("orders v1.1") } });
      await screen.findByTestId("query-view");

      await user.click(screen.getByText("v1.0.0"));

      expect(fetchActions(rendered).map((action) => action.payload)).toEqual([{ libraryQueryId: QUERY_ID, libraryQueryRecordId: "rec-1" }]);

      act(() => {
        rendered.store.dispatch({
          type: ReduxActionTypes.FETCH_QUERY_LIBRARY_RECORD_DSL_SUCCESS,
          payload: { libraryQueryId: QUERY_ID, libraryQueryRecordId: "rec-1", dsl: dsl("orders v1.0") },
        });
      });

      await waitFor(() => expect(screen.getByTestId("query-view")).toHaveTextContent("orders v1.0"));
      expect(screen.getByText("first commit")).toBeInTheDocument();
    },
    HISTORY_TIMEOUT
  );

  it(
    "asks to confirm and then puts the shown version into the editor and closes",
    async () => {
      const user = setupUser();
      const { compContainer, onClose } = renderHistory({ records: RECORDS, dsls: { "rec-2": dsl("orders v1.1") } });
      await screen.findByTestId("query-view");

      await user.click(screen.getByRole("button", { name: trans("header.recoverAppSnapshotMessage") }));

      expect(await screen.findByText(trans("queryLibrary.recoverAppSnapshotContent", { version: "v1.1.0" }))).toBeInTheDocument();
      expect(compContainer.setComp).not.toHaveBeenCalled();
      await user.click(await screen.findByRole("button", { name: trans("ok") }));

      expect(compContainer.setComp).toHaveBeenCalledTimes(1);
      expect(compContainer.setComp.mock.calls[0][0].children.query.children.name.getView()).toBe("orders v1.1");
      expect(onClose).toHaveBeenCalledTimes(1);
    },
    HISTORY_TIMEOUT
  );

  it(
    "closes without changing the editor when exit is pressed",
    async () => {
      const user = setupUser();
      const { compContainer, onClose } = renderHistory({ records: RECORDS, dsls: { "rec-2": dsl("orders v1.1") } });
      await screen.findByTestId("query-view");

      await user.click(screen.getByRole("button", { name: trans("queryLibrary.exit") }));

      expect(onClose).toHaveBeenCalledTimes(1);
      expect(compContainer.setComp).not.toHaveBeenCalled();
    },
    HISTORY_TIMEOUT
  );
});
