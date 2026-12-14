import { ApiResponse } from "api/apiResponses";
import { API_STATUS_CODES, ERROR_CODES, SERVER_ERROR_CODES } from "constants/apiConstants";
import {
  createMessage,
  ERROR_0,
  ERROR_401,
  ERROR_500,
  SERVER_API_TIMEOUT_ERROR,
} from "constants/messages";
import { AUTH_BIND_URL, OAUTH_REDIRECT } from "constants/routesURL";
import log from "loglevel";
import history from "util/history";
import { getLastWorkspaceId } from "util/localStorageUtil";
import axios, { AxiosError, AxiosRequestConfig, AxiosResponse, InternalAxiosRequestConfig } from "axios";
import { trans } from "i18n";
import StoreRegistry from "redux/store/storeRegistry";
import { logoutAction } from "redux/reduxActions/userActions";
import { getUser } from "redux/selectors/usersSelectors";
import { messageInstance } from "lowcoder-design/src/components/GlobalInstances";

const executeActionRegex = /query\/execute/;
const timeoutErrorRegex = /timeout of (\d+)ms exceeded/;
export const axiosConnectionAbortedCode = "ECONNABORTED";
/**
 * How long a page remembers the workspace named by its first 401. The sign-out that the 401 starts resets the signed-in
 * user in the store and then replaces the page; the 401 answers of requests that were already in flight arrive in between
 * and must lead to the same sign-in page.
 */
export const ENDED_SESSION_MEMORY_MS = 5000;

let endedSessionOrganizationId: string | undefined;

function rememberEndedSessionOrganization(organizationId: string | undefined) {
  endedSessionOrganizationId = organizationId;
  if (organizationId) {
    setTimeout(() => {
      if (endedSessionOrganizationId === organizationId) {
        endedSessionOrganizationId = undefined;
      }
    }, ENDED_SESSION_MEMORY_MS);
  }
}

type AxiosRequestConfigWithTimer = InternalAxiosRequestConfig & { timer: number };

export type AxiosResponseWithTimer = AxiosResponse<ApiResponse> & {
  config: AxiosRequestConfigWithTimer;
};

function isAxiosResponseWithTimer(
  response: AxiosResponse<ApiResponse>
): response is AxiosResponseWithTimer {
  return response?.config && "timer" in response.config;
}

export type AxiosErrorWithTimer = AxiosError<ApiResponse> & {
  config: AxiosRequestConfigWithTimer;
};

function isAxiosErrorWithTimer(error: any): error is AxiosErrorWithTimer {
  return Boolean(axios.isAxiosError(error) && error?.config && "timer" in error.config);
}

const makeExecuteActionResponse = (response: any) => {
  if (isAxiosResponseWithTimer(response)) {
    return {
      ...response,
      data: {
        ...(response?.data ?? {}),
        runTime: Number((performance.now() - response?.config.timer).toFixed()),
      },
    };
  }
  return response;
};

const notAuthRequiredPath = (requestUrl: string | undefined) => {
  const pathName = window.location.pathname;
  return (
    /^\/404/.test(pathName) ||
    /^\/user\/auth\/\w+/.test(pathName) ||
    /^\/invite\/\w+/.test(pathName) ||
    (requestUrl && /^\/auth\/logout\w*/.test(requestUrl))
  );
};

const notNeedBindPath = () => {
  const pathName = window.location.pathname;
  return pathName === AUTH_BIND_URL || pathName === OAUTH_REDIRECT;
};

export const apiRequestInterceptor = (config: InternalAxiosRequestConfig): AxiosRequestConfigWithTimer => ({
  ...config,
  timer: performance.now(),
});

export const apiSuccessResponseInterceptor = (response: AxiosResponse): AxiosResponse => {
  if (response?.config?.url?.match(executeActionRegex)) {
    return makeExecuteActionResponse(response);
  }
  return response;
};

export const apiFailureResponseInterceptor = (error: any) => {
  if (!window.navigator.onLine) {
    return Promise.reject({
      ...error,
      message: createMessage(ERROR_0),
    });
  }

  if (!error) {
    return Promise.reject(error);
  }

  if (axios.isCancel(error)) {
    return Promise.reject(error);
  }

  if (
    error.code === axiosConnectionAbortedCode &&
    error.message &&
    error.message.match(timeoutErrorRegex)
  ) {
    return Promise.reject({
      ...error,
      message: createMessage(SERVER_API_TIMEOUT_ERROR),
      code: ERROR_CODES.REQUEST_TIMEOUT,
    });
  }

  if (isAxiosErrorWithTimer(error)) {
    if (error.response) {
      if (error.response.status === API_STATUS_CODES.SERVER_ERROR) {
        return Promise.reject({
          ...error,
          code: ERROR_CODES.SERVER_ERROR,
          message: createMessage(ERROR_500),
        });
      }

      // Need authorization
      if (!notAuthRequiredPath(error.config?.url)) {
        if (error.response.status === API_STATUS_CODES.REQUEST_NOT_AUTHORISED) {
          // The workspace to sign in to is the first of: the key stored by a workspace sign-in, the x-org-id header of the
          // failed request, the signed-in user of the open page, the workspace that the first 401 of this page named (the
          // sign-out it starts resets the user while other requests are still failing), and the last workspace this
          // browser remembers (a page loaded after the session ended). With none the general sign-in page is used.
          let organizationId;
          if (error.response.headers['x-org-id']) {
            organizationId = error.response.headers['x-org-id'];
          }
          if (localStorage.getItem('lowcoder_login_orgId')) {
            organizationId = localStorage.getItem('lowcoder_login_orgId');
            localStorage.removeItem('lowcoder_login_orgId');
          }
          if (!organizationId) {
            const state = StoreRegistry.getStore()?.getState();
            const user = state && getUser(state);
            if (user && !user.isAnonymous && user.currentOrgId) {
              organizationId = user.currentOrgId;
            }
          }
          if (!organizationId) {
            organizationId = endedSessionOrganizationId;
          }
          if (!organizationId) {
            organizationId = getLastWorkspaceId();
          }
          rememberEndedSessionOrganization(organizationId);
          // Redirect to login and set a redirect url.
          StoreRegistry.getStore().dispatch(
            logoutAction({
              notAuthorised: true,
              organizationId,
            })
          );
          return Promise.reject({
            code: ERROR_CODES.REQUEST_NOT_AUTHORISED,
            message: trans("apiMessage.authenticationFail"),
            show: false,
          });
        }
      }
      if (error.response?.data?.code === SERVER_ERROR_CODES.NEED_BIND && !notNeedBindPath()) {
        history.push(AUTH_BIND_URL);
        return Promise.reject({
          code: ERROR_CODES.SERVER_ERROR,
          message: trans("apiMessage.verifyAccount"),
          show: false,
        });
      }
      if (
        error.response?.data?.code === SERVER_ERROR_CODES.CURRENT_EDITION_NOT_SUPPORT_THIS_FEATURE
      ) {
        const errMsg = error.response.data?.message ?? trans("apiMessage.functionNotSupported");
        messageInstance.destroy();
        messageInstance.error(errMsg);
        return Promise.reject({ message: errMsg });
      }

      if (error.config && error.config?.url?.match(executeActionRegex)) {
        return makeExecuteActionResponse(error.response);
      }

      return Promise.resolve(error.response);
    } else if (error.request) {
      // the request object holds the body and the headers: only the allow-listed facts are logged
      log.error(toLoggableApiError(error));
    } else {
      log.error("Error", error.message);
    }
  }
  // the config holds the body and the headers: only the allow-listed facts are logged
  log.debug(toLoggableApiError(error));
  return Promise.resolve(error);
};

/**
 * transforn server errors to client error codes
 */
const getErrorMessage = (code: number) => {
  switch (code) {
    case 401:
      return createMessage(ERROR_401);
    case 500:
      return createMessage(ERROR_500);
    case 0:
      return createMessage(ERROR_0);
  }
};

/**
 * validates if response does have any errors
 * throw an error if no valid response is recieved
 */
export function validateResponse(response: AxiosResponse<ApiResponse>): true | never {
  if (doValidResponse(response)) {
    return true;
  } else {
    throw Error(response.data.message);
  }
}

/** The only facts about a failed request that may be logged: never the request body, headers or response data. */
export interface LoggableApiError {
  message: string;
  code?: string | number;
  status?: number;
  method?: string;
  path?: string;
}

/** The schemes whose pathname is a path; for any other scheme (`mailto:`, `javascript:`, ...) the "pathname" is opaque text that may hold user-info. */
const PATH_URL_PROTOCOLS: readonly string[] = ["http:", "https:"];

/** What the URL parser removes or ignores before it reads the text: tabs and newlines anywhere, control characters and spaces at the start. */
const IGNORED_BY_URL_PARSER = /[\t\n\r]|^[\u0000-\u0020]+/g;

/**
 * Routes that carry a credential in a path segment (the invitation id is the credential of `/invitation/{id}/invite`): the
 * segment is replaced by a placeholder in the logged path. Limit: only the listed routes are covered; an id that is not a
 * credential stays in the path.
 */
const CREDENTIAL_PATH_SEGMENTS: ReadonlyArray<RegExp> = [/(^|\/)(invitation\/)[^/]+/];
const PATH_SEGMENT_PLACEHOLDER = ":id";

function withoutCredentialSegments(path: string): string {
  return CREDENTIAL_PATH_SEGMENTS.reduce(
    (result, pattern) => result.replace(pattern, (_whole, lead, route) => `${lead}${route}${PATH_SEGMENT_PLACEHOLDER}`),
    path
  );
}

/**
 * The path of a request URL, without scheme, user-info, host, query string and fragment. The result is always the pathname of
 * the parsed URL, never raw text: a pattern on the raw text misses what the parser accepts (leading whitespace, tabs and
 * newlines, `\` for `/`), and the user-info would be logged with it. A relative URL keeps its form (`datasources/test`
 * stays without a leading slash); an input that cannot be parsed, or whose scheme is not http(s), gives no path.
 */
function pathOfRequestUrl(url: string): string | undefined {
  try {
    const isAbsolute = canParseWithoutBase(url);
    const parsed = new URL(url, window.location.origin);
    if (!PATH_URL_PROTOCOLS.includes(parsed.protocol)) {
      return undefined;
    }
    const isRooted = /^[\\/]/.test(url.replace(IGNORED_BY_URL_PARSER, ""));
    return withoutCredentialSegments(isAbsolute || isRooted ? parsed.pathname : parsed.pathname.slice(1));
  } catch {
    return undefined;
  }
}

function canParseWithoutBase(url: string): boolean {
  try {
    return Boolean(new URL(url));
  } catch {
    return false;
  }
}

/**
 * Reduces a failure to `message`, `code`, `response.status`, `config.method` and the path of `config.url` (no scheme, user-info, host, query or fragment).
 * An object without a string `message` gives the ERROR_0 text. Limit: `message` passes through verbatim, so a server message that quotes a secret is still logged.
 */
export function toLoggableApiError(error: unknown): LoggableApiError {
  if (typeof error !== "object" || error === null) {
    return { message: String(error) };
  }
  const { message, code, response, config } = error as Partial<AxiosError>;
  // an object without a string message is never stringified: it may be an array or a body that holds a secret
  const loggable: LoggableApiError = {
    message: typeof message === "string" ? message : createMessage(ERROR_0),
  };
  if (typeof code === "string" || typeof code === "number") {
    loggable.code = code;
  }
  if (typeof response?.status === "number") {
    loggable.status = response.status;
  }
  if (typeof config?.method === "string") {
    loggable.method = config.method;
  }
  if (typeof config?.url === "string") {
    const path = pathOfRequestUrl(config.url);
    if (path !== undefined) {
      loggable.path = path;
    }
  }
  return loggable;
}

/**
 * The text of a failure that is safe to show: the failure itself when it is a non-empty string, else its `message` when
 * that is a non-empty string, else `fallback`.
 * Limit: the text is shown verbatim, so a server message that quotes a secret is still shown.
 */
export function getSafeErrorMessage(error: unknown, fallback: string = createMessage(ERROR_0)): string {
  if (typeof error === "string" && error !== "") {
    return error;
  }
  const message = (error as { message?: unknown } | null | undefined)?.message;
  return typeof message === "string" && message !== "" ? message : fallback;
}

export function doValidResponse(response: AxiosResponse<ApiResponse>) {
  if (!response) {
    throw Error(getErrorMessage(0));
  }
  if (!response.data && !response.status) {
    throw Error(getErrorMessage(0));
  }
  if (!response.data && response.status) {
    throw Error(getErrorMessage(response.status));
  }
  return response.data.success;
}

function toHex(num: number | bigint, length: number): string {
  return num.toString(16).padStart(length, '0');
}

export function calculateFlowCode() {
  // flow generation
  const part1: number = 2527698043;
  const part2: number = 15000 - 832;
  const part3: number = 20000 - 472;
  const part4: number = (46000 + 257);
  const part5: bigint = 185593952632172n;
  return `${toHex(part1, 8)}-${toHex(part2, 4)}-${toHex(part3, 4)}-${toHex(part4, 4)}-${toHex(part5, 12)}`;
}