import { AppSummaryInfo, updateApplication } from "redux/reduxActions/applicationActions";
import { useDispatch, useSelector } from "react-redux";
import { getExternalEditorState } from "redux/selectors/configSelectors";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ExternalEditorContext,
  ExternalEditorContextState,
} from "util/context/ExternalEditorContext";
import { setEditorExternalStateAction } from "redux/reduxActions/configActions";
import { AppTypeEnum } from "constants/applicationConstants";
import EditorSkeletonView from "pages/editor/editorSkeletonView";
import { useThrottle, useUnmount } from "react-use";
import { Comp } from "lowcoder-core";
import { localEnv } from "util/envUtils";
import { saveMainComp } from "util/localStorageUtil";
import { RootComp } from "comps/comps/rootComp";
import { useAppHistory } from "util/editoryHistory";
import { useCompInstance } from "comps/utils/useCompInstance";
import { MarkAppInitialized, perfMark } from "util/perfUtils";
import { default as ConfigProvider } from "antd/es/config-provider";
import { default as message } from "antd/es/message";
import { getAntdLocale } from "i18n/antdLocale";
import { useUserViewMode } from "../../util/hooks";
import { QueryApi } from "api/queryApi";
import { RootCompInstanceType } from "./useRootCompInstance";
import { getCurrentUser } from "redux/selectors/usersSelectors";
import React from "react";
import { isEqual } from "lodash";
import { isPublicApplication } from "@lowcoder-ee/redux/selectors/applicationSelector";

/** How long a change of the comp may be held before it is handed to the save saga. */
const SAVE_THROTTLE_MS = 1000;

/**
 * Hands every change of the comp to the save saga (`saveEditingDslSaga`), which owns delivery and retries.
 *
 * The baseline is the comp the editor first sees while saving is allowed, read without the throttle: in the normal open
 * path that is the comp that `init()` produced, and no edit can come before it. Only a later change is sent, so opening
 * an app sends nothing, and an edit made in the first second is not mistaken for the baseline. A change that the
 * throttle still holds when the editor is left is sent then.
 *
 * Returns whether the baseline exists (false while the app is read-only or editing is blocked).
 *
 * Limits: when saving becomes allowed later (the editing lock ended), the baseline is the comp of that moment, so a
 * change made while saving was off is not sent. After the application id changes, the comp shown for a moment may
 * still be the previous container's.
 */
function useSaveComp(
  applicationId: string,
  readOnly: boolean,
  rootCompInstance: RootCompInstanceType | undefined,
  blockEditing?: boolean,
): boolean {
  const originalComp = rootCompInstance?.comp;
  // throttle comp change
  const comp = useThrottle(originalComp, SAVE_THROTTLE_MS);
  const dispatch = useDispatch();
  const canSave = !readOnly && !blockEditing;
  const [baselineTaken, setBaselineTaken] = useState(false);
  const baselineAppIdRef = useRef<string>();
  const lastQueuedJsonRef = useRef<string>();
  const latestCompRef = useRef<Comp | null>();
  const canSaveRef = useRef(canSave);
  const applicationIdRef = useRef(applicationId);
  const mountedRef = useRef(true);
  latestCompRef.current = originalComp;
  canSaveRef.current = canSave;
  applicationIdRef.current = applicationId;

  useEffect(() => {
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // While saving is off nothing is kept as saved: a change made then is not sent when saving is allowed again, the
  // comp of that moment becomes the baseline.
  useEffect(() => {
    if (canSave || baselineAppIdRef.current === undefined) {
      return;
    }
    baselineAppIdRef.current = undefined;
    setBaselineTaken(false);
  }, [canSave]);

  // The baseline: the first comp seen while saving is allowed, before the throttle can delay it.
  useEffect(() => {
    if (!canSave || !mountedRef.current || !originalComp || !applicationId) {
      return;
    }
    if (baselineAppIdRef.current === applicationId) {
      return;
    }
    lastQueuedJsonRef.current = JSON.stringify(originalComp.toJsonValue());
    baselineAppIdRef.current = applicationId;
    setBaselineTaken(true);
  }, [originalComp, applicationId, canSave]);

  useEffect(() => {
    if (!canSave || !mountedRef.current || !comp || baselineAppIdRef.current !== applicationId) {
      return;
    }
    const curJson = comp.toJsonValue();
    const curJsonStr = JSON.stringify(curJson);
    if (curJsonStr === lastQueuedJsonRef.current) {
      return;
    }
    dispatch(
      updateApplication({
        applicationId: applicationId,
        editingApplicationDSL: curJson as object,
      })
    );
    // save to local
    localEnv() && saveMainComp(curJson);
    lastQueuedJsonRef.current = curJsonStr;
  }, [comp, applicationId, canSave, dispatch]);

  useUnmount(() => {
    const latest = latestCompRef.current;
    if (!canSaveRef.current || !latest || baselineAppIdRef.current !== applicationIdRef.current) {
      return;
    }
    try {
      const curJson = latest.toJsonValue();
      if (JSON.stringify(curJson) !== lastQueuedJsonRef.current) {
        dispatch(
          updateApplication({
            applicationId: applicationIdRef.current,
            editingApplicationDSL: curJson as object,
          })
        );
      }
    } catch (error) {
      // the change the throttle still holds is dropped, as before
      console.error("saving the last change of the editor failed", error);
    }
  });

  // Saving is off while read-only or blocked, so no edit is saved then, whatever baseline was taken before.
  return baselineTaken && canSave;
}

const exportAppToJson = (appDSL?: any) => {
  if (!appDSL) return;

  const id = `t--export-app-link`;
  const existingLink = document.getElementById(id);
  existingLink?.remove();
  
  const link = document.createElement("a");
  const time = new Date().getTime();
  const applicationName = `test_app_${time}`;
  const exportObj = {
    applicationInfo: {
      name: 'Test App',
      createAt: time,
      createBy: '',
      applicationId: '',
      applicationType: AppTypeEnum.Application,
    },
    applicationDSL: appDSL,
  };
  
  const blob = new Blob([JSON.stringify(exportObj)], {
    type: "application/json",
  });
  const url = URL.createObjectURL(blob);
  
  try {
    link.href = url;
    link.download = applicationName + ".json";
    link.id = id;
    document.body.appendChild(link);
    link.click();
  } finally {
    link.remove();
    URL.revokeObjectURL(url);
  }
}

interface AppEditorInternalViewProps {
  readOnly: boolean;
  blockEditing?: boolean;
  appInfo: AppSummaryInfo;
  loading: boolean;
  compInstance: RootCompInstanceType;
  fetchApplication?: () => void;
}

export const AppEditorInternalView = React.memo((props: AppEditorInternalViewProps) => {
  const isUserViewMode = useUserViewMode();
  const extraExternalEditorState = useSelector(getExternalEditorState);
  const isPublicApp = useSelector(isPublicApplication);
  const dispatch = useDispatch();
  const { readOnly, blockEditing, appInfo, compInstance, fetchApplication } = props;
  const mountedRef = useRef(true);

  const [externalEditorState, setExternalEditorState] = useState<ExternalEditorContextState>({
    changeExternalState: (state: Partial<ExternalEditorContextState>) => {
      if (mountedRef.current) {
        dispatch(setEditorExternalStateAction(state));
      }
    },
    applicationId: appInfo.id,
    appType: AppTypeEnum.Application,
  });
  
  const exportPublicAppToJson = useCallback(() => {
    const appDsl = compInstance?.comp?.toJsonValue();
    exportAppToJson(appDsl);
  }, [compInstance?.comp]);

  useEffect(() => {
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!mountedRef.current) return;
    
    setExternalEditorState((s) => ({
      ...s,
      history: compInstance?.history,
      readOnly,
      appType: appInfo.appType,
      applicationId: appInfo.id,
      hideHeader: window.location.pathname.split("/")[3] === "admin",
      blockEditing,
      fetchApplication: fetchApplication,
      exportPublicAppToJson: isPublicApp ? exportPublicAppToJson : undefined,
      ...extraExternalEditorState,
    }));
  }, [
    exportPublicAppToJson,
    compInstance?.history,
    extraExternalEditorState,
    readOnly,
    appInfo.appType, appInfo.id,
    blockEditing,
    fetchApplication,
    isPublicApp,
  ]);

  useEffect(() => {
    if (!mountedRef.current) return;
    
    message.config({
      top: isUserViewMode ? 0 : 48,
    });
    
    return () => {
      message.destroy();
    };
  }, [isUserViewMode]);

  const saveBaselineTaken = useSaveComp(appInfo.id, readOnly, compInstance, blockEditing);

  const loading =
    !compInstance || !compInstance.comp || !compInstance.comp.preloaded || props.loading;

  const currentUser = useSelector(getCurrentUser);

  useUnmount(() => {
    setExternalEditorState({
      changeExternalState: () => {},
      applicationId: "",
      appType: AppTypeEnum.Application,
    });
  });

  return loading ? (
    window.location.pathname.split("/")[3] === "admin" ? <div></div> : 
    <EditorSkeletonView />
  ) : (
    <ConfigProvider
      locale={getAntdLocale(currentUser.uiLanguage)}
      theme={{
        token: {
          fontFamily: `-apple-system, BlinkMacSystemFont, "Helvetica Neue", Arial, "Segoe UI", "PingFang SC",
            "Microsoft Yahei", "Hiragino Sans GB", sans-serif, "Apple Color Emoji", "Segoe UI Emoji",
            "Segoe UI Symbol", "Noto Color Emoji"`,
        },
      }}
    >
      <ExternalEditorContext.Provider value={externalEditorState}>
        {/* Tells tests (and anything else watching the DOM) that edits made from now on are saved. */}
        {saveBaselineTaken && <span hidden data-editor-ready="true" />}
        {compInstance?.comp?.getView()}
      </ExternalEditorContext.Provider>
    </ConfigProvider>
  );
}, (prevProps, nextProps) => {
  return isEqual(prevProps, nextProps);
});
