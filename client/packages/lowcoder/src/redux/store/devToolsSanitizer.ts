import { Action } from "redux";
import { REDACTED_VALUE } from "constants/apiConstants";
import { ReduxActionTypes } from "constants/reduxActionConstants";

/** Marks "every element of the array at this point" in a redaction path. */
const EACH = Symbol("each");
type RedactionPath = ReadonlyArray<string | typeof EACH | typeof REGISTRY_SECRETS>;
type PayloadRedaction = (payload: unknown) => unknown;

/** The `key` of the organization setting that holds the npm registries (`AdvancedSetting` saves through it). */
const NPM_REGISTRIES = "npmRegistries";

const DATASOURCE_CONFIG = "datasourceConfig";
/** Marks a registry entry's secrets: its `auth.credentials` and the user-info and query of its `url` (a token can sit in either). */
const REGISTRY_SECRETS = Symbol("registrySecrets");
const NPM_CREDENTIALS_PATH: RedactionPath = [EACH, "registry", REGISTRY_SECRETS];
const API_KEY_TOKEN_PATH: RedactionPath = [EACH, "token"];
const CONNECTION_TOKENS_PATH: RedactionPath = ["connections", EACH, "tokens"];
const DATASOURCE_INFO_CONFIG_PATH: RedactionPath = [EACH, "datasource", DATASOURCE_CONFIG];
const ENVIRONMENT_KEY_PATH: RedactionPath = [EACH, "environmentApikey"];
/** `/users/currentUser` answers `userAuth: { jwt, provider }`; `jwt` is the access token of the active OAuth connection. */
const USER_AUTH_JWT_PATH: RedactionPath = ["userAuth", "jwt"];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * The URL with its user-info and its query values replaced by REDACTED_VALUE; the same string when it has neither. Text that
 * is not a URL and still looks like it holds one (`@` or `?`) is replaced as a whole.
 */
function redactUrlSecrets(url: string): string {
  try {
    const parsed = new URL(url);
    if (!parsed.username && !parsed.password && !parsed.search) {
      return url;
    }
    const userInfo = parsed.username || parsed.password ? `${REDACTED_VALUE}@` : "";
    const query = parsed.search ? `?${REDACTED_VALUE}` : "";
    return `${parsed.protocol}//${userInfo}${parsed.host}${parsed.pathname}${query}${parsed.hash}`;
  } catch {
    return /[@?]/.test(url) ? REDACTED_VALUE : url;
  }
}

/** A registry entry with `auth.credentials` and the secrets of `url` redacted; the same object when it has none. */
function redactRegistry(registry: unknown): unknown {
  if (!isRecord(registry)) {
    return registry;
  }
  let next: Record<string, unknown> = registry;
  if (isRecord(registry.auth) && "credentials" in registry.auth) {
    next = { ...next, auth: { ...registry.auth, credentials: REDACTED_VALUE } };
  }
  if (typeof registry.url === "string") {
    const url = redactUrlSecrets(registry.url);
    if (url !== registry.url) {
      next = { ...next, url };
    }
  }
  return next;
}

/**
 * A copy of `value` with the leaf at `path` set to REDACTED_VALUE. Only the objects and arrays on the way to a leaf are
 * copied; anything off the path, and every branch whose path does not exist, is returned by identity (a value that holds
 * no leaf comes back as the same object). The input is never written to.
 */
function redactPath(value: unknown, path: RedactionPath): unknown {
  if (path.length === 0) {
    return REDACTED_VALUE;
  }
  const [head, ...rest] = path;
  if (head === REGISTRY_SECRETS) {
    return redactRegistry(value);
  }
  if (head === EACH) {
    if (!Array.isArray(value)) {
      return value;
    }
    const items = value.map((item) => redactPath(item, rest));
    return items.every((item, index) => item === value[index]) ? value : items;
  }
  if (!isRecord(value) || !(head in value)) {
    return value;
  }
  const child = redactPath(value[head], rest);
  return child === value[head] ? value : { ...value, [head]: child };
}

function redactPaths(value: unknown, paths: ReadonlyArray<RedactionPath>): unknown {
  return paths.reduce(redactPath, value);
}

const redacting =
  (...paths: RedactionPath[]): PayloadRedaction =>
  (payload) =>
    redactPaths(payload, paths);

/** `SET_COMMON_SETTING` carries any organization setting; only the npm registries hold credentials. */
const redactingSettingRequest: PayloadRedaction = (payload) =>
  isRecord(payload) && isRecord(payload.data) && payload.data.key === NPM_REGISTRIES
    ? redactPath(payload, ["data", "value", ...NPM_CREDENTIALS_PATH])
    : payload;

/**
 * The credential-carrying actions and the payload leaves the DevTools copy redacts. The thirteen types are the two
 * datasource `*_INIT` requests, the `SET_COMMON_SETTING` request (redacted only for the key `npmRegistries`) and the ten
 * `*_SUCCESS` answers that put a credential into the payload.
 */
export const DEV_TOOLS_REDACTIONS: Readonly<Record<string, PayloadRedaction>> = {
  [ReduxActionTypes.CREATE_DATASOURCE_INIT]: redacting([DATASOURCE_CONFIG]),
  [ReduxActionTypes.UPDATE_DATASOURCE_INIT]: redacting([DATASOURCE_CONFIG]),
  [ReduxActionTypes.FETCH_DATASOURCE_SUCCESS]: redacting(DATASOURCE_INFO_CONFIG_PATH),
  [ReduxActionTypes.CREATE_DATASOURCE_SUCCESS]: redacting([DATASOURCE_CONFIG]),
  [ReduxActionTypes.UPDATE_DATASOURCE_SUCCESS]: redacting([DATASOURCE_CONFIG]),
  [ReduxActionTypes.FETCH_ENVIRONMENTS_SUCCESS]: redacting(ENVIRONMENT_KEY_PATH),
  [ReduxActionTypes.FETCH_COMMON_SETTING_SUCCESS]: redacting(["data", NPM_REGISTRIES, ...NPM_CREDENTIALS_PATH]),
  [ReduxActionTypes.SET_COMMON_SETTING]: redactingSettingRequest,
  [ReduxActionTypes.SET_COMMON_SETTING_SUCCESS]: redacting([NPM_REGISTRIES, ...NPM_CREDENTIALS_PATH]),
  [ReduxActionTypes.FETCH_HOME_DATA_SUCCESS]: redacting(
    ["user", "apiKeysList", ...API_KEY_TOKEN_PATH],
    ["user", "apiKeys", ...API_KEY_TOKEN_PATH],
    ["user", "passwordResetToken"],
    ["user", ...CONNECTION_TOKENS_PATH],
    ["organization", "commonSettings", NPM_REGISTRIES, ...NPM_CREDENTIALS_PATH]
  ),
  [ReduxActionTypes.FETCH_USER_DETAILS_SUCCESS]: redacting(CONNECTION_TOKENS_PATH),
  [ReduxActionTypes.FETCH_CURRENT_USER_SUCCESS]: redacting(USER_AUTH_JWT_PATH),
  [ReduxActionTypes.FETCH_API_KEYS_SUCCESS]: redacting(API_KEY_TOKEN_PATH),
};

/** The state leaves that hold a credential (one per reducer that keeps it), as paths from the root state. */
const STATE_REDACTION_PATHS: ReadonlyArray<RedactionPath> = [
  ["entities", "datasource", "data", ...DATASOURCE_INFO_CONFIG_PATH],
  ["ui", "enterprise", "environments", ...ENVIRONMENT_KEY_PATH],
  ["ui", "commonSettings", "settings", NPM_REGISTRIES, ...NPM_CREDENTIALS_PATH],
  ["ui", "application", "homeOrg", "commonSettings", NPM_REGISTRIES, ...NPM_CREDENTIALS_PATH],
  ["ui", "users", "user", ...CONNECTION_TOKENS_PATH],
  ["ui", "users", "currentUser", ...USER_AUTH_JWT_PATH],
  ["ui", "users", "apiKeys", ...API_KEY_TOKEN_PATH],
];

/**
 * The Redux DevTools `actionSanitizer`: for the thirteen types of DEV_TOOLS_REDACTIONS it returns a copy whose payload
 * has the credential leaves replaced by REDACTED_VALUE; any other action, and an action without a credential at the
 * path, is returned as is. Siblings, ids and the callbacks of the `*_INIT` actions stay. It never mutates the action,
 * which the sagas and reducers receive.
 * Limits: the return type is the input's type for the callers' convenience, but a redacted copy holds the string
 * REDACTED_VALUE where an object or array was (`datasourceConfig`, `connections[].tokens`); only the DevTools receives it,
 * so do not hand it to code that reads those members. The raw current user (`FETCH_RAW_CURRENT_USER_SUCCESS`) is not covered:
 * no server endpoint answers it; query and app DSL slices, React component/context state and the browser's Network tab are not covered; the
 * sanitizers travel inside `connect(config)`, so what the extension itself receives in production log-only mode is
 * checked by hand (C7), not by tests.
 */
export function sanitizeDevToolsAction<A extends Action>(action: A): A {
  if (!Object.prototype.hasOwnProperty.call(DEV_TOOLS_REDACTIONS, action.type)) {
    return action;
  }
  const { payload } = action as { payload?: unknown };
  const redacted = DEV_TOOLS_REDACTIONS[action.type](payload);
  return redacted === payload ? action : { ...action, payload: redacted };
}

/**
 * The Redux DevTools `stateSanitizer`: a copy of the state with the seven credential leaves of STATE_REDACTION_PATHS set
 * to REDACTED_VALUE; slices without such a leaf are returned by identity. It never mutates the state, which the
 * store and the components read.
 * Limits: as for the action sanitizer, the return type is the input's, while a redacted leaf is the string REDACTED_VALUE.
 */
export function sanitizeDevToolsState<S>(state: S): S {
  return redactPaths(state, STATE_REDACTION_PATHS) as S;
}

export const DEV_TOOLS_OPTIONS = { actionSanitizer: sanitizeDevToolsAction, stateSanitizer: sanitizeDevToolsState };
