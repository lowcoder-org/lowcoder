import { act, screen, waitFor } from "@testing-library/react";
import { ReactNode } from "react";
import { useLocation } from "react-router-dom";
import { ACTIONS, CallBackProps, EVENTS, STATUS } from "react-joyride";
import { ReduxActionTypes } from "constants/reduxActionConstants";
import { QUICK_REST_API_ID } from "constants/datasourceConstants";
import { BottomResTypeEnum } from "types/bottomRes";
import { i18nObjs, trans } from "i18n";
import { reduxStore } from "redux/store/store";
import { stubApi } from "test/httpBoundary.test.helpers";
import { EMPTY_APP_DSL, mountAppRoot, MountedAppRoot } from "test/compHarness.test.helpers";
import { registerRestorer } from "test/teardown.test.helpers";
import EditorTutorials from "./editorTutorials";
import {
  defaultJoyrideFloaterProps,
  defaultJoyrideStyles,
  editorBottomClassName,
  editorContentClassName,
  leftCompListClassName,
  tableDataDivClassName,
  tableDragClassName,
} from "./tutorialsConstant";

// The tour library measures the page and positions floaters, which jsdom cannot do: it is replaced by a component that
// records its props, so the test sees what the editor asks the library to do and can play the library's callback.
const mockJoyride: { props?: any } = {};
jest.mock("react-joyride", () => {
  const actual = jest.requireActual("react-joyride");
  return {
    __esModule: true,
    ...actual,
    default: (props: any) => {
      mockJoyride.props = props;
      return <div data-testid="joyride" data-step={props.stepIndex} data-run={String(props.run)} />;
    },
  };
});
jest.mock("redux/store/store", () => require("test/pageHarness.test.helpers").createSingletonStoreModule());

const TUTORIAL_TIMEOUT = 20000;
const TABLE_NAME = "table1";
const QUERY_NAME = "query1";
const QUERY_EXECUTE_URL = "query/execute";
const SETTLE_TIMEOUT_MS = 4000;

function LocationProbe() {
  const location = useLocation<{ showNewUserGuide?: boolean } | undefined>();
  return <div data-testid="location-state">{JSON.stringify(location.state ?? null)}</div>;
}

let app: MountedAppRoot;
let api: ReturnType<typeof stubApi>;
let dispatchSpy: jest.SpyInstance;

beforeEach(async () => {
  api = stubApi({ post: { [QUERY_EXECUTE_URL]: { success: true, data: { code: 1, data: [] } } } });
  app = await mountAppRoot(EMPTY_APP_DSL);
  dispatchSpy = jest.spyOn(reduxStore, "dispatch");
  registerRestorer(() => dispatchSpy.mockRestore());
});

function renderTutorial(extra?: ReactNode) {
  return app.render({
    views: () => (
      <>
        <LocationProbe />
        {extra}
        <EditorTutorials />
      </>
    ),
  });
}

const callback = (data: Partial<CallBackProps>) => {
  act(() => {
    mockJoyride.props.callback({ status: STATUS.RUNNING, ...data } as CallBackProps);
  });
};
const stepEvent = (index: number, action: string) => callback({ index, action: action as any, type: EVENTS.STEP_AFTER });
const stepIndexNow = () => Number(screen.getByTestId("joyride").getAttribute("data-step"));
// an empty app already holds the hook comps (a toast); the tutorial adds a table
const uiNames = () => app.editorState().uiCompInfoList().filter((info) => info.type === "table").map((info) => info.name);
const queries = () => app.editorState().getQueriesComp().getView().map((query: any) => query.toJsonValue());

describe("EditorTutorials", () => {
  it(
    "starts the tour on its first step with the five anchors of the editor in order",
    () => {
      renderTutorial();

      expect(mockJoyride.props.run).toBe(true);
      expect(stepIndexNow()).toBe(0);
      expect(mockJoyride.props.steps.map((step: any) => step.target)).toEqual([
        `.${tableDragClassName}`,
        `.${editorContentClassName}`,
        `.${editorBottomClassName}`,
        `.${tableDataDivClassName}`,
        `.${leftCompListClassName}`,
      ]);
      expect(mockJoyride.props.steps.map((step: any) => step.title)).toEqual([
        trans("editorTutorials.component"),
        trans("editorTutorials.canvas"),
        trans("editorTutorials.queryData"),
        trans("editorTutorials.compProperties"),
        trans("data"),
      ]);
      expect(mockJoyride.props.styles).toBe(defaultJoyrideStyles);
      expect(mockJoyride.props.floaterProps).toBe(defaultJoyrideFloaterProps);
      expect(mockJoyride.props.continuous).toBe(true);
      expect(mockJoyride.props.showSkipButton).toBe(true);
    },
    TUTORIAL_TIMEOUT
  );

  it.each([[STATUS.FINISHED], [STATUS.SKIPPED]])(
    "ends when the tour is %s: marks the guidance seen, clears the guide flag of the location and resets the tour",
    (status) => {
      renderTutorial();
      stepEvent(1, ACTIONS.NEXT);
      stepEvent(2, ACTIONS.NEXT);
      expect(stepIndexNow()).toBe(3);

      callback({ status, index: 3, action: ACTIONS.CLOSE, type: EVENTS.TOUR_END });

      expect(dispatchSpy).toHaveBeenCalledWith({
        type: ReduxActionTypes.MARK_USER_STATUS,
        payload: { type: "newUserGuidance", value: true },
      });
      expect(JSON.parse(screen.getByTestId("location-state").textContent as string)).toEqual({ showNewUserGuide: false });
      expect(stepIndexNow()).toBe(0);
      expect(screen.getByTestId("joyride").getAttribute("data-run")).toBe("false");
    },
    TUTORIAL_TIMEOUT
  );

  it(
    "ignores events that are not a step change",
    () => {
      renderTutorial();

      callback({ index: 0, action: ACTIONS.NEXT, type: EVENTS.TOUR_START });
      callback({ index: 0, action: ACTIONS.NEXT, type: EVENTS.STEP_BEFORE });

      expect(stepIndexNow()).toBe(0);
      expect(dispatchSpy).not.toHaveBeenCalled();
    },
    TUTORIAL_TIMEOUT
  );

  it(
    "goes on to the next step on a missing target as well",
    () => {
      renderTutorial();
      callback({ index: 3, action: ACTIONS.NEXT, type: EVENTS.TARGET_NOT_FOUND });
      expect(stepIndexNow()).toBe(4);
    },
    TUTORIAL_TIMEOUT
  );

  it(
    "steps back by one on a previous action of a later step",
    () => {
      renderTutorial();
      stepEvent(2, ACTIONS.NEXT);
      expect(stepIndexNow()).toBe(3);

      stepEvent(3, ACTIONS.PREV);

      expect(stepIndexNow()).toBe(2);
    },
    TUTORIAL_TIMEOUT
  );

  describe("the table step", () => {
    it(
      "adds a table named table1 to the canvas when the first step is left",
      async () => {
        renderTutorial();
        expect(uiNames()).toEqual([]);

        stepEvent(0, ACTIONS.NEXT);

        expect(stepIndexNow()).toBe(1);
        await waitFor(() => expect(uiNames()).toEqual([TABLE_NAME]), { timeout: SETTLE_TIMEOUT_MS });
      },
      TUTORIAL_TIMEOUT
    );

    it(
      "does not add a second table when the table is already there",
      async () => {
        renderTutorial();
        stepEvent(0, ACTIONS.NEXT);
        await waitFor(() => expect(uiNames()).toEqual([TABLE_NAME]), { timeout: SETTLE_TIMEOUT_MS });

        stepEvent(1, ACTIONS.NEXT);
        await act(async () => {
          await new Promise((resolve) => setTimeout(resolve, 100));
        });

        expect(uiNames()).toEqual([TABLE_NAME]);
      },
      TUTORIAL_TIMEOUT
    );
  });

  describe("the query step", () => {
    it(
      "selects the table, adds it when it is missing, and adds the query that reads the mock data",
      async () => {
        renderTutorial();

        stepEvent(1, ACTIONS.NEXT);

        expect(stepIndexNow()).toBe(2);
        expect(Array.from(app.store.getState().selectedCompNames)).toEqual([TABLE_NAME]);
        await waitFor(() => expect(uiNames()).toEqual([TABLE_NAME]), { timeout: SETTLE_TIMEOUT_MS });
        await waitFor(() => expect(queries()).toHaveLength(1), { timeout: SETTLE_TIMEOUT_MS });
        expect(queries()[0]).toMatchObject({
          name: QUERY_NAME,
          compType: "restApi",
          datasourceId: QUICK_REST_API_ID,
          comp: { path: i18nObjs.editorTutorials.mockDataUrl, bodyType: "application/json" },
        });
        expect(app.editorState().selectedBottomResName).toBe(QUERY_NAME);
        expect(app.editorState().selectedBottomResType).toBe(BottomResTypeEnum.Query);
      },
      TUTORIAL_TIMEOUT
    );

    it(
      "makes the new query automatic and runs it a second later",
      async () => {
        renderTutorial();
        stepEvent(1, ACTIONS.NEXT);
        await waitFor(() => expect(queries()).toHaveLength(1), { timeout: SETTLE_TIMEOUT_MS });

        await waitFor(() => expect(queries()[0].triggerType).toBe("automatic"), { timeout: SETTLE_TIMEOUT_MS });
        expect(api.callsTo("post", QUERY_EXECUTE_URL)).toHaveLength(0);
        await waitFor(() => expect(api.callsTo("post", QUERY_EXECUTE_URL)).toHaveLength(1), { timeout: SETTLE_TIMEOUT_MS });
      },
      TUTORIAL_TIMEOUT
    );

    it(
      "selects the query that exists instead of adding another one",
      async () => {
        renderTutorial();
        stepEvent(1, ACTIONS.NEXT);
        await waitFor(() => expect(queries()).toHaveLength(1), { timeout: SETTLE_TIMEOUT_MS });
        act(() => {
          app.editorState().setSelectedBottomRes("other", BottomResTypeEnum.Query);
        });

        stepEvent(1, ACTIONS.NEXT);
        await waitFor(() => expect(app.editorState().selectedBottomResName).toBe(QUERY_NAME), { timeout: SETTLE_TIMEOUT_MS });

        expect(queries()).toHaveLength(1);
      },
      TUTORIAL_TIMEOUT
    );

    it(
      "uses the sample datasource for the query when there is one without a name to match",
      async () => {
        // i18nObjs.editorTutorials.sampleDatasourceName is defined by no locale, so the sample is the datasource without a name
        act(() => {
          reduxStore.dispatch({
            type: ReduxActionTypes.FETCH_DATASOURCE_SUCCESS,
            payload: [{ datasource: { id: "ds-sample", type: "mysql" }, edit: false }],
          });
        });
        renderTutorial();

        stepEvent(1, ACTIONS.NEXT);

        await waitFor(() => expect(queries()).toHaveLength(1), { timeout: SETTLE_TIMEOUT_MS });
        expect(queries()[0]).toMatchObject({
          name: QUERY_NAME,
          compType: "mysql",
          datasourceId: "ds-sample",
          comp: { sql: "SELECT * FROM users;", commandType: "INSERT" },
        });
      },
      TUTORIAL_TIMEOUT
    );

    it(
      "clears the selection when going back from the second step",
      async () => {
        renderTutorial();
        stepEvent(1, ACTIONS.NEXT);
        expect(stepIndexNow()).toBe(2);
        stepEvent(1, ACTIONS.PREV);
        expect(Array.from(app.store.getState().selectedCompNames)).toEqual([]);

        await waitFor(() => expect(stepIndexNow()).toBe(0), { timeout: SETTLE_TIMEOUT_MS });
      },
      TUTORIAL_TIMEOUT
    );
  });

  describe("the properties step", () => {
    it(
      "selects the table and opens its data in the left list",
      async () => {
        const clicks: string[] = [];
        renderTutorial(
          <div className={leftCompListClassName}>
            <div className="ant-tree-title" onClick={() => clicks.push("first")} />
            <div className="ant-tree-title" onClick={() => clicks.push("second")} />
          </div>
        );

        stepEvent(2, ACTIONS.NEXT);

        expect(stepIndexNow()).toBe(3);
        expect(Array.from(app.store.getState().selectedCompNames)).toEqual([TABLE_NAME]);
        expect(clicks).toEqual(["first"]);
      },
      TUTORIAL_TIMEOUT
    );

    it(
      "goes on without a left list to click",
      () => {
        renderTutorial();
        stepEvent(2, ACTIONS.NEXT);
        expect(stepIndexNow()).toBe(3);
      },
      TUTORIAL_TIMEOUT
    );
  });
});
