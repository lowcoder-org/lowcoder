import { screen } from "@testing-library/react";
import { useContext, useState } from "react";
import { setupUser } from "test/user.test.helpers";
import { mountComp } from "test/compHarness.test.helpers";
import { QueryLibraryComp } from "comps/comps/queryLibrary/queryLibraryComp";
import { QueryLibraryContext } from "util/context/QueryLibraryContext";
import { timestampToHumanReadable } from "util/dateTimeUtils";
import { renderPage } from "test/pageHarness.test.helpers";
import { QueryLibraryEditorView } from "./queryLibraryEditorView";

const VIEW_TIMEOUT = 20000;
const QUERY_ID = "q-1";
const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;
const OLD_CREATE_TIME = Date.UTC(2020, 0, 15, 12, 0, 0);
const queryValue = (name: string) => ({
  query: { id: QUERY_ID, name, compType: "restApi", datasourceId: "ds-1", triggerType: "manual", comp: { path: "/orders" } },
  inputs: [],
});

function NameInContext() {
  const state = useContext(QueryLibraryContext);
  return <div data-testid="context-name">{state.queryLibraryComp.children.query.children.name.getView()}</div>;
}

type QueryLibraryCompInstance = InstanceType<typeof QueryLibraryComp>;

function Host(props: { initial: QueryLibraryCompInstance; next?: QueryLibraryCompInstance; subTitle?: string }) {
  const [comp, setComp] = useState(props.initial);
  return (
    <>
      <button onClick={() => props.next && setComp(props.next)}>swap comp</button>
      <QueryLibraryEditorView
        comp={comp}
        title={<h2>The title</h2>}
        subTitle={props.subTitle ? <span>{props.subTitle}</span> : undefined}
        headerRight={<button>header action</button>}
        bodyLeft={<div>left body</div>}
        bodyRight={<NameInContext />}
      />
    </>
  );
}

function renderView(initial: QueryLibraryCompInstance, createTime?: number, subTitle?: string, next?: QueryLibraryCompInstance) {
  const preloadedState = createTime ? { entities: { queryLibrary: { queryLibraryInfo: { [QUERY_ID]: { id: QUERY_ID, createTime } } } } } : {};
  return renderPage(<Host initial={initial} next={next} subTitle={subTitle} />, { preloadedState: preloadedState as any });
}

describe("QueryLibraryEditorView", () => {
  it(
    "shows the title, the header actions and both bodies",
    async () => {
      const mounted = await mountComp(QueryLibraryComp, queryValue("orders"));

      renderView(mounted.comp(), OLD_CREATE_TIME, "version note");

      expect(await screen.findByText("The title")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "header action" })).toBeInTheDocument();
      expect(screen.getByText("left body")).toBeInTheDocument();
      expect(screen.getByTestId("context-name")).toHaveTextContent("orders");
      expect(screen.getByText("version note")).toBeInTheDocument();
    },
    VIEW_TIMEOUT
  );

  it(
    "shows the creation time of the query older than 30 days as a date",
    async () => {
      const mounted = await mountComp(QueryLibraryComp, queryValue("orders"));

      renderView(mounted.comp(), OLD_CREATE_TIME);

      expect(await screen.findByText(timestampToHumanReadable(OLD_CREATE_TIME, THIRTY_DAYS_MS))).toBeInTheDocument();
      expect(timestampToHumanReadable(OLD_CREATE_TIME, THIRTY_DAYS_MS)).toMatch(/^2020-01-15 \d\d:\d\d$/);
    },
    VIEW_TIMEOUT
  );

  it(
    "shows no time for a query the library does not know",
    async () => {
      const mounted = await mountComp(QueryLibraryComp, queryValue("orders"));

      renderView(mounted.comp());

      await screen.findByText("The title");
      expect(screen.queryByText(/^\d{4}-\d\d-\d\d/)).toBeNull();
    },
    VIEW_TIMEOUT
  );

  it(
    "gives the content the state of the comp and follows a new comp",
    async () => {
      const user = setupUser();
      const first = await mountComp(QueryLibraryComp, queryValue("orders"));
      const second = await mountComp(QueryLibraryComp, queryValue("renamed"));
      renderView(first.comp(), OLD_CREATE_TIME, undefined, second.comp());
      expect(await screen.findByTestId("context-name")).toHaveTextContent("orders");

      await user.click(screen.getByRole("button", { name: "swap comp" }));

      expect(screen.getByTestId("context-name")).toHaveTextContent("renamed");
    },
    VIEW_TIMEOUT
  );
});
