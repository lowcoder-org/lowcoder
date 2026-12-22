import { ReduxActionErrorTypes, ReduxActionTypes } from "constants/reduxActionConstants";
import { setEditorExternalStateAction } from "redux/reduxActions/configActions";
import configReducer, { ConfigState } from "./configReducer";

const initial = () => configReducer(undefined, { type: "@@init" } as any) as ConfigState;
const reduce = (state: ConfigState, type: string, payload?: unknown) => configReducer(state, { type, payload } as any) as ConfigState;
const systemConfig = { workspaceMode: "ENTERPRISE" } as any;

test("starts idle with no system config and no deployment id, and an unknown action returns the same state", () => {
  const state = initial();

  expect(state).toEqual({ fetchingConfig: false, editorExternalState: {}, deploymentId: "" });
  expect(reduce(state, ReduxActionTypes.FETCH_USER_INIT)).toBe(state);
});

test("a fetch marks the flag; its success stores the config and clears it; its error only clears it", () => {
  const fetching = reduce(initial(), ReduxActionTypes.FETCH_SYS_CONFIG_INIT);
  expect(fetching.fetchingConfig).toBe(true);

  const done = reduce(fetching, ReduxActionTypes.FETCH_SYS_CONFIG_SUCCESS, systemConfig);
  expect(done).toMatchObject({ fetchingConfig: false, systemConfig });

  const failed = reduce({ ...done, fetchingConfig: true }, ReduxActionErrorTypes.FETCH_SYS_CONFIG_ERROR);
  expect(failed).toMatchObject({ fetchingConfig: false, systemConfig });
});

test("the external editor state is replaced, not merged", () => {
  const first = configReducer(initial(), setEditorExternalStateAction({ applicationId: "a", theme: "dark" } as any)) as ConfigState;
  const second = configReducer(first, setEditorExternalStateAction({ applicationId: "b" } as any)) as ConfigState;

  expect(first.editorExternalState).toEqual({ applicationId: "a", theme: "dark" });
  expect(second.editorExternalState).toEqual({ applicationId: "b" });
});

test("the deployment id is stored as it comes", () => {
  expect(reduce(initial(), ReduxActionTypes.FETCH_DEPLOYMENT_ID_SUCCESS, "deployment-7").deploymentId).toBe("deployment-7");
});
