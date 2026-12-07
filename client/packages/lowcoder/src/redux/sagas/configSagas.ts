import { all, call, put, takeLatest } from "redux-saga/effects";
import {
  ReduxActionErrorTypes,
  ReduxActionTypes,
  ReduxAction,
} from "constants/reduxActionConstants";
import { AxiosResponse } from "axios";
import { validateResponse } from "api/apiUtils";
import log from "loglevel";
import ConfigApi, { ConfigResponse } from "api/configApi";
import { transToSystemConfig } from "@lowcoder-ee/constants/configConstants";
import { FetchConfigActionPayload } from "redux/reduxActions/configActions";
import { SERVER_ERROR_CODES } from "constants/apiConstants";
import { AUTH_LOGIN_URL } from "constants/routesURL";
import history from "util/history";
import { forgetLastWorkspaceId, getLastWorkspaceId } from "util/localStorageUtil";

export function* fetchConfigSaga(action: ReduxAction<FetchConfigActionPayload>) {
  // validateResponse keeps only the message of a refused answer, so the code is read before it
  let isUnknownWorkspace = false;
  try {
    const response: AxiosResponse<ConfigResponse> = yield call(
      ConfigApi.fetchConfig,
      action.payload.orgId,
    );
    isUnknownWorkspace = response?.data?.code === SERVER_ERROR_CODES.UNABLE_TO_FIND_VALID_ORG;
    const isValidResponse: boolean = validateResponse(response);
    if (isValidResponse) {
      yield put({
        type: ReduxActionTypes.FETCH_SYS_CONFIG_SUCCESS,
        payload: transToSystemConfig(response.data.data),
      });
    }
  } catch (error) {
    log.error("fail to fetch config:", error);
    yield put({
      type: ReduxActionErrorTypes.FETCH_SYS_CONFIG_ERROR,
    });
    // The sign-in page of a workspace shows a spinner until its configuration loads. A remembered workspace that is
    // gone would keep a visitor there after every ended session, so it is forgotten and the general page opened (#1189).
    // Another failure may pass, and an id that is not the remembered one was asked for by the visitor: both stay.
    const { orgId } = action.payload;
    if (isUnknownWorkspace && orgId && orgId === getLastWorkspaceId()) {
      forgetLastWorkspaceId(orgId);
      history.replace(AUTH_LOGIN_URL);
    }
  }
}

export function* fetchDeploymentIdSaga(action: ReduxAction<undefined>) {
  try {
    const response: AxiosResponse<ConfigResponse> = yield call(
      ConfigApi.fetchDeploymentId,
    );
    if (Boolean(response.data)) {
      yield put({
        type: ReduxActionTypes.FETCH_DEPLOYMENT_ID_SUCCESS,
        payload: response.data,
      });
    }
  } catch (error) {
    log.error("fail to fetch deployment_id:", error);
    yield put({
      type: ReduxActionErrorTypes.FETCH_SYS_CONFIG_ERROR,
    });
  }
}

export default function* configSagas() {
  yield all([takeLatest(ReduxActionTypes.FETCH_SYS_CONFIG_INIT, fetchConfigSaga)]);
  yield all([takeLatest(ReduxActionTypes.FETCH_DEPLOYMENT_ID_INIT, fetchDeploymentIdSaga)]);
}
