import log from "loglevel";
import {
  forgetLastWorkspaceId,
  getLastWorkspaceId,
  LAST_WORKSPACE_STORAGE_KEY,
  saveLastWorkspaceId,
} from "./localStorageUtil";

/** The remembered workspace of the last signed-in page (#1189). */

const WORKSPACE = "orgA";
const OTHER_WORKSPACE = "orgB";

const print = (description: string, value: unknown) => console.log("[lastWorkspace]", description, JSON.stringify(value));

const refusal = () => new DOMException("refused", "SecurityError");

beforeEach(() => localStorage.clear());
afterEach(() => jest.restoreAllMocks());

test("a saved workspace is returned and stored under its key", () => {
  saveLastWorkspaceId(WORKSPACE);

  const result = { get: getLastWorkspaceId(), stored: localStorage.getItem(LAST_WORKSPACE_STORAGE_KEY) };
  print("save " + WORKSPACE, result);
  expect(result).toEqual({ get: WORKSPACE, stored: WORKSPACE });
});

test("an empty id is not saved and keeps the workspace remembered before", () => {
  saveLastWorkspaceId("");
  const onEmptyStore = localStorage.getItem(LAST_WORKSPACE_STORAGE_KEY);
  saveLastWorkspaceId(WORKSPACE);
  saveLastWorkspaceId("");

  const result = { onEmptyStore, afterAnotherEmpty: getLastWorkspaceId() };
  print('save ""', result);
  expect(result).toEqual({ onEmptyStore: null, afterAnotherEmpty: WORKSPACE });
});

test.each([
  ["nothing", null],
  ["an empty value", ""],
])("with %s stored there is no workspace", (_description, stored) => {
  if (stored !== null) {
    localStorage.setItem(LAST_WORKSPACE_STORAGE_KEY, stored);
  }

  const result = getLastWorkspaceId();

  print(`get with ${JSON.stringify(stored)} stored`, { isUndefined: result === undefined });
  expect(result).toBeUndefined();
});

test.each([
  ["another id", OTHER_WORKSPACE, WORKSPACE],
  ["an empty id", "", WORKSPACE],
  ["the stored id", WORKSPACE, undefined],
  ["no id", undefined, undefined],
])("forgetting with %s", (_description, orgId, remembered) => {
  saveLastWorkspaceId(WORKSPACE);

  forgetLastWorkspaceId(orgId);

  const result = getLastWorkspaceId();
  print(`forget(${JSON.stringify(orgId)}) with ${WORKSPACE} stored`, { remembered: result ?? null });
  expect(result).toBe(remembered);
});

test.each([
  ["saving", "setItem", () => saveLastWorkspaceId(WORKSPACE)],
  ["reading", "getItem", () => getLastWorkspaceId()],
  ["forgetting", "removeItem", () => forgetLastWorkspaceId()],
] as const)("a browser that refuses %s the storage only gets a warning", (_description, method, access) => {
  const warn = jest.spyOn(log, "warn").mockImplementation(() => undefined);
  const refusing = jest.spyOn(Storage.prototype, method).mockImplementation(() => {
    throw refusal();
  });

  let result: unknown;
  let thrown: unknown;
  try {
    result = access();
  } catch (caught) {
    thrown = caught;
  }

  print(`${method} throws a SecurityError`, {
    result: result ?? null,
    thrown: thrown ?? null,
    warnings: warn.mock.calls.length,
  });
  expect(thrown).toBeUndefined();
  expect(refusing).toHaveBeenCalled();
  expect(result).toBeUndefined();
  expect(warn).toHaveBeenCalledTimes(1);
});

test("an error that is not a refusal of the browser is not swallowed", () => {
  const error = new TypeError("not a storage refusal");
  jest.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw error;
  });

  let thrown: unknown;
  try {
    saveLastWorkspaceId(WORKSPACE);
  } catch (caught) {
    thrown = caught;
  }

  print("setItem throws a TypeError", { thrown: String(thrown) });
  expect(thrown).toBe(error);
});
