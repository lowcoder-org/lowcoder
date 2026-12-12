import { ApiResponse, GenericApiResponse } from "api/apiResponses";
import ApplicationApi, {
  ApplicationResp,
  AppPermissionResponse,
  HomeDataResponse,
  nextEditingDslSaveMarker,
} from "api/applicationApi";
import { AxiosResponse } from "axios";
import {
  ReduxAction,
  ReduxActionErrorTypes,
  ReduxActionTypes,
  ReduxActionWithCallbacks,
} from "constants/reduxActionConstants";
import log from "loglevel";
import { buffers, Channel } from "redux-saga";
import { actionChannel, all, call, delay, flush, fork, put, race, take, takeLatest } from "redux-saga/effects";
import {
  CreateApplicationPayload,
  DeleteApplicationPayload,
  FetchAppInfoPayload,
  FetchAppPermissionPayload,
  HomeDataPayload,
  PublishApplicationPayload,
  RecycleApplicationPayload,
  RestoreApplicationPayload,
  SetAppEditingStatePayload,
  UpdateApplicationPayload,
  UpdateAppMetaPayload,
  UpdateAppPermissionPayload,
} from "redux/reduxActions/applicationActions";
import { doValidResponse, toLoggableApiError, validateResponse } from "api/apiUtils";
import { APPLICATION_VIEW_URL, BASE_URL } from "constants/routesURL";
import { messageInstance } from "lowcoder-design/src/components/GlobalInstances";

import { ERROR_CODES, SERVER_ERROR_CODES } from "constants/apiConstants";
import history from "util/history";
import { ApplicationMeta, AppTypeEnum } from "constants/applicationConstants";
import { trans } from "i18n";
import { PUBLIC_APP_ID, publicAppResponse } from "@lowcoder-ee/constants/publicApp";

export function* fetchHomeDataSaga(action: ReduxAction<HomeDataPayload>) {
  try {
    const response: AxiosResponse<HomeDataResponse> = yield call(
      ApplicationApi.fetchHomeData,
      action.payload
    );
    const isValidResponse: boolean = validateResponse(response);
    if (isValidResponse) {
      yield put({
        type: ReduxActionTypes.FETCH_HOME_DATA_SUCCESS,
        payload: response.data.data,
      });
    }
  } catch (error) {
    log.debug("fetch home data error: ", error);
    yield put({
      type: ReduxActionErrorTypes.FETCH_HOME_DATA_ERROR,
    });
  }
}

export function* fetchAllApplicationSaga(action: ReduxAction<HomeDataPayload>) {
  try {
    const response: AxiosResponse<GenericApiResponse<ApplicationMeta[]>> = yield call(
      ApplicationApi.fetchAllApplications,
      action.payload
    );
    const isValidResponse: boolean = validateResponse(response);
    if (isValidResponse) {
      yield put({
        type: ReduxActionTypes.FETCH_ALL_APPLICATIONS_SUCCESS,
        payload: response.data.data,
      });
    }
  } catch (error: any) {
    log.debug("fetch all application error: ", error);
    messageInstance.error(error.message);
  }
}

export function* fetchAllModulesSaga(action: ReduxAction<HomeDataPayload>) {
  try {
    const response: AxiosResponse<GenericApiResponse<ApplicationMeta[]>> = yield call(
      ApplicationApi.fetchAllModules,
      action.payload
    );
    const isValidResponse: boolean = validateResponse(response);
    if (isValidResponse) {
      yield put({
        type: ReduxActionTypes.FETCH_ALL_MODULES_SUCCESS,
        payload: response.data.data,
      });
    }
  } catch (error: any) {
    log.debug("fetch all modules error: ", error);
    messageInstance.error(error.message);
  }
}

export function* createApplicationSaga(action: ReduxAction<CreateApplicationPayload>) {
  try {
    const response: AxiosResponse<ApplicationResp> = yield call(
      ApplicationApi.createApplication,
      action.payload
    );
    const isValidResponse: boolean = validateResponse(response);
    if (isValidResponse) {
      yield put({
        type: ReduxActionTypes.CREATE_APPLICATION_SUCCESS,
        payload: { ...response.data.data },
      });
      action.payload.onSuccess(response.data.data);
    }
  } catch (error: any) {
    log.error("fetch all application error: ", error);
    messageInstance.error(error.message);
    yield put({
      type: ReduxActionErrorTypes.CREATE_APPLICATION_ERROR,
    });
  }
}

export function* deleteApplicationSaga(
  action: ReduxActionWithCallbacks<DeleteApplicationPayload, any, any>
) {
  try {
    const response: AxiosResponse<HomeDataResponse> = yield call(
      ApplicationApi.deleteApplication,
      action.payload
    );
    const isValidResponse: boolean = validateResponse(response);
    if (isValidResponse) {
      yield put({
        type: ReduxActionTypes.DELETE_APPLICATION_SUCCESS,
        payload: action.payload,
      });
      action.onSuccessCallback && action.onSuccessCallback(response);
      // clear some app caches
      // yield call(deleteRecentAppEntities, request.applicationId);
    }
  } catch (error) {
    log.debug("delete application error: ", error);
    yield put({
      type: ReduxActionErrorTypes.DELETE_APPLICATION_ERROR,
      payload: error,
    });
    action.onErrorCallback && action.onErrorCallback(error);
  }
}

/** The waits before a change that could not be saved is sent again; the last one repeats until it is saved. */
export const EDITING_DSL_RETRY_DELAYS_MS = [2_000, 4_000, 8_000, 16_000, 30_000];
/** The one message the editor keeps on screen while a change is unsaved or was refused. */
export const EDITING_DSL_SAVE_NOTICE_KEY = "editing-dsl-save-notice";
const HTTP_CLIENT_ERROR_MIN = 400;
const HTTP_SERVER_ERROR_MIN = 500;
/** Client errors that say "later": request timeout (408), too early (425) and too many requests (429). */
const HTTP_TRANSIENT_CLIENT_ERRORS: ReadonlySet<number> = new Set([408, 425, 429]);

export type EditingDslOutcome =
  | { kind: "saved" }
  | { kind: "retry" }
  | { kind: "refused"; message: string }
  | { kind: "signedOut" };

/**
 * What an answer of the server (one that was resolved, see `apiFailureResponseInterceptor`) means for a save. Status 500
 * or more, status 408, 425 and 429, and no answer at all, may pass later and are sent again; any other refusal is not.
 */
export function classifyEditingDslAnswer(response: AxiosResponse<ApiResponse> | undefined): EditingDslOutcome {
  const status = response?.status;
  if (typeof status === "number" && (status >= HTTP_SERVER_ERROR_MIN || HTTP_TRANSIENT_CLIENT_ERRORS.has(status))) {
    return { kind: "retry" };
  }
  if (!response || (!response.data && typeof status !== "number")) {
    return { kind: "retry" };
  }
  if (typeof status === "number" && status >= HTTP_CLIENT_ERROR_MIN) {
    return { kind: "refused", message: response.data?.message || response.statusText || String(status) };
  }
  if (!response.data) {
    return { kind: "refused", message: String(status) };
  }
  return response.data.success
    ? { kind: "saved" }
    : { kind: "refused", message: response.data.message || String(status) };
}

/** What a rejected save means: a sign-out is not sent again, every other rejection (offline, timeout, 502) is. */
export function classifyEditingDslFailure(error: any): EditingDslOutcome {
  return error?.code === ERROR_CODES.REQUEST_NOT_AUTHORISED ? { kind: "signedOut" } : { kind: "retry" };
}

function* sendEditingDsl(payload: UpdateApplicationPayload) {
  try {
    const response: AxiosResponse<ApiResponse> = yield call(ApplicationApi.updateApplication, payload, nextEditingDslSaveMarker());
    return classifyEditingDslAnswer(response);
  } catch (error) {
    log.error("update application error: ", toLoggableApiError(error));
    return classifyEditingDslFailure(error);
  }
}

/**
 * Sends the DSL of the editor to the server, one request at a time. Only the newest unsent DSL of each application is
 * kept: every request carries the whole DSL, so a newer one makes an older one pointless. A save that may pass later
 * (offline, no answer, timeout, status 500 or more, 408, 425 or 429) is sent again after `EDITING_DSL_RETRY_DELAYS_MS` while the tab is
 * open, behind the changes that arrived meanwhile, with a warning on screen. A refused save (any other status 400 to
 * 499, or `success: false`) is not sent again: its message stays on screen, and the next change sends the whole DSL.
 *
 * Every send, a retry included, carries the next number of this page load's saves, so the server refuses (409) a save that
 * reaches it after a newer one of the same page load, and that refusal is not sent again.
 *
 * Limits: nothing is kept across a reload or a closed tab, the public editor's `public_app` is never sent, and a request
 * of another tab or of an earlier page load that commits late is not ordered against this tab's saves.
 */
export function* saveEditingDslSaga() {
  const channel: Channel<ReduxAction<UpdateApplicationPayload>> = yield actionChannel(
    ReduxActionTypes.UPDATE_APPLICATION,
    buffers.expanding()
  );
  const unsent = new Map<string, UpdateApplicationPayload>();
  const failed = new Map<string, UpdateApplicationPayload>();
  let failures = 0;
  let retryAt = 0;

  const add = (action: ReduxAction<UpdateApplicationPayload>) => {
    const payload = action.payload;
    if (payload.applicationId === PUBLIC_APP_ID) {
      return;
    }
    failed.delete(payload.applicationId);
    unsent.set(payload.applicationId, payload);
  };
  // The notice and the backoff end only when no application is left unsaved: a retry sends the failed ones together, so
  // the first success of a batch may leave others waiting in `unsent`.
  const closeNotice = () => {
    if (failed.size === 0 && unsent.size === 0) {
      failures = 0;
      messageInstance.destroy(EDITING_DSL_SAVE_NOTICE_KEY);
    }
  };

  while (true) {
    if (unsent.size === 0 && failed.size === 0) {
      add(yield take(channel));
    }
    const arrived: ReduxAction<UpdateApplicationPayload>[] = yield flush(channel);
    arrived.forEach(add);
    if (unsent.size === 0 && failed.size === 0) {
      continue;
    }

    if (unsent.size === 0) {
      const wait = Math.max(0, retryAt - Date.now());
      const winner: { action?: ReduxAction<UpdateApplicationPayload> } = yield race({
        action: take(channel),
        waited: delay(wait),
      });
      if (winner.action) {
        add(winner.action);
        continue;
      }
      failed.forEach((payload, applicationId) => unsent.set(applicationId, payload));
      failed.clear();
    }

    const [applicationId, payload] = unsent.entries().next().value as [string, UpdateApplicationPayload];
    unsent.delete(applicationId);
    const outcome: EditingDslOutcome = yield call(sendEditingDsl, payload);
    const arrivedDuring: ReduxAction<UpdateApplicationPayload>[] = yield flush(channel);
    arrivedDuring.forEach(add);

    switch (outcome.kind) {
      case "saved":
        closeNotice();
        break;
      case "refused":
        messageInstance.open({
          key: EDITING_DSL_SAVE_NOTICE_KEY,
          duration: 0,
          type: "error",
          content: trans("api.editingDslRefused", { message: outcome.message }),
        });
        break;
      case "retry": {
        const retryDelay = EDITING_DSL_RETRY_DELAYS_MS[Math.min(failures, EDITING_DSL_RETRY_DELAYS_MS.length - 1)];
        failures += 1;
        retryAt = Date.now() + retryDelay;
        if (!unsent.has(applicationId)) {
          failed.set(applicationId, payload);
        }
        messageInstance.open({
          key: EDITING_DSL_SAVE_NOTICE_KEY,
          duration: 0,
          type: "warning",
          content: trans("api.editingDslNotSaved"),
        });
        break;
      }
      case "signedOut":
        break;
    }
  }
}

export function* updateApplicationMetaSaga(action: ReduxAction<UpdateAppMetaPayload>) {
  try {
    const response: AxiosResponse<ApplicationResp> = yield call(
      ApplicationApi.updateApplication,
      action.payload
    );
    const isValidResponse: boolean = validateResponse(response);
    if (isValidResponse && action.payload) {
      yield put({
        type: ReduxActionTypes.UPDATE_APPLICATION_META_SUCCESS,
        payload: action.payload,
      });
    }
  } catch (error) {
    log.error("update application meta error: ", error);
  }
}

export function* publishApplicationSaga(action: ReduxAction<PublishApplicationPayload>) {
  try {
    const response: AxiosResponse<ApplicationResp> = yield call(
      ApplicationApi.publishApplication,
      action.payload
    );
    const isValidResponse: boolean = validateResponse(response);
    if (isValidResponse && action.payload) {
      yield put({
        type: ReduxActionTypes.PUBLISH_APPLICATION_SUCCESS,
        payload: action.payload,
      });
      if (response.data.data && response.data.data.applicationInfoView) {
        const appInfo = response.data.data.applicationInfoView;
        yield put({
          type: ReduxActionTypes.UPDATE_APPLICATION_META_SUCCESS,
          payload: {
            applicationId: appInfo.applicationId,
            name: appInfo.name,
            folderId: appInfo.folderId,
            publishedVersion: appInfo.publishedVersion,
            lastPublishedTime: appInfo.lastPublishedTime,
          },
        });
      }
      
      messageInstance.success(trans("api.publishSuccess"));
      window.open(APPLICATION_VIEW_URL(action.payload.applicationId, "view"));
    }
  } catch (error: any) {
    messageInstance.error(error.message);
    yield put({
      type: ReduxActionErrorTypes.PUBLISH_APPLICATION_ERROR,
      payload: action.payload,
    });
    log.error("publish application error: ", error);
  }
}

export function* fetchApplicationDetailSaga(action: ReduxAction<FetchAppInfoPayload>) {
  try {
    
    let response: AxiosResponse<ApplicationResp>;
    if (action.payload.applicationId === PUBLIC_APP_ID) {
      response = publicAppResponse as AxiosResponse<ApplicationResp>;
    } else {
      response = yield call(
        ApplicationApi.getApplicationDetail,
        action.payload
      );
    }
    const isValidResponse: boolean = doValidResponse(response);
    if (isValidResponse && action.payload) {
      const {
        applicationDSL: dsl,
        applicationInfoView: info,
        moduleDSL: moduleDsl,
        orgCommonSettings,
      } = response.data.data;
      // update editor component
      if (action.payload.onSuccess) {
        action.payload.onSuccess({
          id: info.applicationId,
          appType: info.applicationType || AppTypeEnum.Module,
          dsl,
          moduleDsl,
          orgCommonSettings,
        });
      }
      if (orgCommonSettings) {
        yield put({
          type: ReduxActionTypes.FETCH_COMMON_SETTING_SUCCESS,
          payload: { data: orgCommonSettings, orgId: info.orgId },
        });
      }

      const type =
        action.payload.type === "editing"
          ? ReduxActionTypes.FETCH_APP_EDITING_DETAIL_SUCCESS
          : ReduxActionTypes.FETCH_APP_PUBLISH_DETAIL_SUCCESS;
      yield put({
        type: type,
        payload: response.data.data,
      });
      return;
    } else if (!isValidResponse) {
      if (response.data.code === SERVER_ERROR_CODES.NO_PERMISSION_TO_REQUEST_APP) {
        // history.push(BASE_URL);
        action.payload.onError?.(response.data.message);
      }
      throw Error(response.data.message);
    }
  } catch (error: any) {
    messageInstance.error(error.message);
    yield put({
      type: ReduxActionErrorTypes.FETCH_APPLICATION_DETAIL_ERROR,
    });
  }
}

export function* fetchApplicationPermissions(action: ReduxAction<FetchAppPermissionPayload>) {
  try {
    const response: AxiosResponse<AppPermissionResponse> = yield call(
      ApplicationApi.getApplicationPermissions,
      action.payload.applicationId
    );
    const isValidResponse: boolean = validateResponse(response);
    if (isValidResponse) {
      yield put({
        type: ReduxActionTypes.FETCH_APP_PERMISSIONS_SUCCESS,
        payload: response.data.data,
      });
    }
  } catch (error) {
    log.debug("fetch all application error: ", error);
  }
}

export function* updateApplicationPermission(action: ReduxAction<UpdateAppPermissionPayload>) {
  try {
    const response: AxiosResponse<AppPermissionResponse> = yield call(
      ApplicationApi.updateAppPermission,
      action.payload
    );
    const isValidResponse: boolean = validateResponse(response);
    if (isValidResponse) {
      yield put({
        type: ReduxActionTypes.UPDATE_APP_PERMISSION_SUCCESS,
        payload: action.payload,
      });
    }
  } catch (error: any) {
    messageInstance.error(error.message);
  }
}

export function* deleteApplicationPermission(action: ReduxAction<UpdateAppPermissionPayload>) {
  try {
    const response: AxiosResponse<AppPermissionResponse> = yield call(
      ApplicationApi.deleteAppPermission,
      action.payload
    );
    const isValidResponse: boolean = validateResponse(response);
    if (isValidResponse) {
      yield put({
        type: ReduxActionTypes.DELETE_APP_PERMISSION_SUCCESS,
        payload: action.payload,
      });
    }
  } catch (error) {
    log.debug("fetch all application error: ", error);
  }
}

function* recycleApplicationSaga(
  action: ReduxActionWithCallbacks<RecycleApplicationPayload, any, any>
) {
  try {
    const response: AxiosResponse<GenericApiResponse<Boolean>> = yield call(
      ApplicationApi.recycleApplication,
      action.payload
    );
    const isValidResponse: boolean = validateResponse(response);
    if (isValidResponse) {
      yield put({
        type: ReduxActionTypes.RECYCLE_APPLICATION_SUCCESS,
        payload: action.payload,
      });
      action.onSuccessCallback && action.onSuccessCallback(response);
    }
  } catch (error: any) {
    messageInstance.error(error.message);
    log.debug("recycle application error: ", error);
    action.onErrorCallback && action.onErrorCallback(error);
  }
}

function* restoreApplicationSaga(
  action: ReduxActionWithCallbacks<RestoreApplicationPayload, any, any>
) {
  try {
    const response: AxiosResponse<GenericApiResponse<Boolean>> = yield call(
      ApplicationApi.restoreApplication,
      action.payload
    );
    const isValidResponse: boolean = validateResponse(response);
    if (isValidResponse) {
      yield put({
        type: ReduxActionTypes.RESTORE_APPLICATION_SUCCESS,
        payload: action.payload,
      });
      action.onSuccessCallback && action.onSuccessCallback(response);
    }
  } catch (error: any) {
    messageInstance.error(error.message);
    log.debug("restore application error: ", error);
    action.onErrorCallback && action.onErrorCallback(error);
  }
}

function* fetchApplicationRecycleListSaga() {
  try {
    const response: AxiosResponse<GenericApiResponse<ApplicationMeta[]>> = yield call(
      ApplicationApi.fetchRecycleList
    );
    const isValidResponse: boolean = validateResponse(response);
    if (isValidResponse) {
      yield put({
        type: ReduxActionTypes.FETCH_APPLICATION_RECYCLE_LIST_SUCCESS,
        payload: response.data.data,
      });
    }
  } catch (error: any) {
    messageInstance.error(error.message);
    log.debug("fetch application recycle list error: ", error);
  }
}

function* fetchAllMarketplaceAppsSaga() {
  try {
    const response: AxiosResponse<GenericApiResponse<ApplicationMeta[]>> = yield call(
      ApplicationApi.fetchAllMarketplaceApps
    );
    const isValidResponse: boolean = validateResponse(response);
    if (isValidResponse) {
      yield put({
        type: ReduxActionTypes.FETCH_ALL_MARKETPLACE_APPS_SUCCESS,
        payload: response.data.data,
      });
    }
  } catch (error: any) {
    messageInstance.error(error.message);
    log.debug("fetch marketplace apps error: ", error);
  }
}

function* setAppEditingStateSaga(action: ReduxAction<SetAppEditingStatePayload>) {
  try {
    yield call(
      ApplicationApi.setAppEditingState,
      action.payload
    ); 
  } catch (error) {
    log.debug("set app editing state: ", error);
  }
}

export function* fetchServerSettingsSaga() {
  try {
    const response: AxiosResponse<GenericApiResponse<Record<string,string>>> = yield call(
      ApplicationApi.fetchServerSettings
    );
    if (Boolean(response.data)) {
      yield put({
        type: ReduxActionTypes.FETCH_SERVER_SETTINGS_SUCCESS,
        payload: response.data,
      });
    }
  } catch (error: any) {
    log.debug("fetch server settings error: ", error);
    messageInstance.error(error.message);
  }
}

export default function* applicationSagas() {
  yield all([
    takeLatest(ReduxActionTypes.FETCH_HOME_DATA, fetchHomeDataSaga),
    takeLatest(ReduxActionTypes.CREATE_APPLICATION_INIT, createApplicationSaga),
    takeLatest(ReduxActionTypes.DELETE_APPLICATION_INIT, deleteApplicationSaga),
    fork(saveEditingDslSaga),
    takeLatest(ReduxActionTypes.UPDATE_APPLICATION_META, updateApplicationMetaSaga),
    takeLatest(ReduxActionTypes.PUBLISH_APPLICATION, publishApplicationSaga),
    takeLatest(ReduxActionTypes.FETCH_APP_PERMISSIONS, fetchApplicationPermissions),
    takeLatest(ReduxActionTypes.UPDATE_APP_PERMISSION, updateApplicationPermission),
    takeLatest(ReduxActionTypes.DELETE_APP_PERMISSION, deleteApplicationPermission),
    takeLatest(ReduxActionTypes.FETCH_APPLICATION_DETAIL, fetchApplicationDetailSaga),
    takeLatest(ReduxActionTypes.FETCH_ALL_APPLICATIONS_INIT, fetchAllApplicationSaga),
    takeLatest(ReduxActionTypes.FETCH_ALL_MODULES_INIT, fetchAllModulesSaga),

    takeLatest(ReduxActionTypes.RECYCLE_APPLICATION_INIT, recycleApplicationSaga),
    takeLatest(ReduxActionTypes.RESTORE_APPLICATION_INIT, restoreApplicationSaga),
    takeLatest(
      ReduxActionTypes.FETCH_APPLICATION_RECYCLE_LIST_INIT,
      fetchApplicationRecycleListSaga
    ),
    takeLatest(
      ReduxActionTypes.FETCH_ALL_MARKETPLACE_APPS,
      fetchAllMarketplaceAppsSaga,
    ),
    takeLatest(ReduxActionTypes.SET_APP_EDITING_STATE, setAppEditingStateSaga),
    takeLatest(ReduxActionTypes.FETCH_SERVER_SETTINGS, fetchServerSettingsSaga),
  ]);
}
