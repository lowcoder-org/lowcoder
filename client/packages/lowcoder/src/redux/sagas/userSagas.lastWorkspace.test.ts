import { runSaga } from "redux-saga";
import UserApi from "api/userApi";
import { ReduxActionTypes } from "constants/reduxActionConstants";
import { defaultUser } from "constants/userConstants";
import { LAST_WORKSPACE_STORAGE_KEY } from "util/localStorageUtil";
import { getUserSaga } from "./userSagas";

/** Which workspace a loaded user leaves remembered in the browser (#1189). */

jest.mock("lowcoder-design/src/components/GlobalInstances", () => ({
  messageInstance: { error: jest.fn(), destroy: jest.fn() },
}));

const STATUS_OK = 200;
const WORKSPACE = "orgA";
const EARLIER_WORKSPACE = "orgB";

const signedIn = (currentOrgId: string) => ({ id: "u1", isAnonymous: false, currentOrgId, orgAndRoles: [] });
const anonymous = { ...defaultUser, orgRoleMap: undefined };

beforeEach(() => localStorage.clear());

test.each([
  ["a signed-in user replaces the remembered workspace by its own", signedIn(WORKSPACE), EARLIER_WORKSPACE, WORKSPACE],
  ["a signed-in user is remembered in a fresh browser", signedIn(WORKSPACE), null, WORKSPACE],
  ["a signed-in user without a workspace saves nothing", signedIn(""), null, null],
  ["a signed-in user without a workspace keeps the remembered one", signedIn(""), EARLIER_WORKSPACE, EARLIER_WORKSPACE],
  ["an anonymous answer saves nothing", anonymous, null, null],
  ["an anonymous answer keeps the remembered workspace", anonymous, EARLIER_WORKSPACE, EARLIER_WORKSPACE],
])("%s", async (_description, user, before, after) => {
  if (before) {
    localStorage.setItem(LAST_WORKSPACE_STORAGE_KEY, before);
  }
  jest.spyOn(UserApi, "getUser").mockResolvedValue({ status: STATUS_OK, data: { success: true, data: user } } as any);
  const dispatched: any[] = [];

  await runSaga({ dispatch: (action: any) => dispatched.push(action), getState: () => ({}) }, getUserSaga).toPromise();

  const stored = localStorage.getItem(LAST_WORKSPACE_STORAGE_KEY);
  console.log(
    "[lastWorkspace] getUser answered", JSON.stringify(user), "with", JSON.stringify(before), "remembered: remembers",
    JSON.stringify(stored), "dispatched", JSON.stringify(dispatched.map((action) => action.type))
  );
  expect(dispatched.map((action) => action.type)).toEqual([ReduxActionTypes.FETCH_USER_DETAILS_SUCCESS]);
  expect(stored).toBe(after);
});
