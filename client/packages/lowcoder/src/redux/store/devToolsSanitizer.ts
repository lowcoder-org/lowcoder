import { Action } from "redux";
import { REDACTED_VALUE } from "constants/apiConstants";
import { ReduxActionTypes } from "constants/reduxActionConstants";

/** The actions whose payload is a datasource request, so `datasourceConfig` holds the form's secrets. */
export const SECRET_DATASOURCE_ACTION_TYPES: ReadonlySet<string> = new Set<string>([
  ReduxActionTypes.CREATE_DATASOURCE_INIT,
  ReduxActionTypes.UPDATE_DATASOURCE_INIT,
]);

type DatasourceRequestAction = Action & { payload: { datasourceConfig: unknown } };

function isDatasourceRequestAction(action: Action): action is DatasourceRequestAction {
  const { payload } = action as { payload?: unknown };
  return typeof payload === "object" && payload !== null && "datasourceConfig" in payload;
}

/**
 * The Redux DevTools `actionSanitizer`: returns a copy of the two datasource `*_INIT` actions with `datasourceConfig`
 * replaced by REDACTED_VALUE; any other action is returned as is. It never mutates the action, which the saga sends.
 * Limits: covers these two types only; the state is not sanitized (no reducer stores them); whether the browser
 * extension applies it in production log-only mode is checked by hand, not by tests.
 */
export function sanitizeDevToolsAction<A extends Action>(action: A): A {
  if (SECRET_DATASOURCE_ACTION_TYPES.has(action.type) && isDatasourceRequestAction(action)) {
    return { ...action, payload: { ...action.payload, datasourceConfig: REDACTED_VALUE } };
  }
  return action;
}

export const DEV_TOOLS_OPTIONS = { actionSanitizer: sanitizeDevToolsAction };
