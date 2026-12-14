import usersReducer from "./usersReducer";
import { defaultUser } from "constants/userConstants";
import { logoutSuccess } from "redux/reduxActions/userActions";

/**
 * The state a sign-out leaves until the page is replaced (#887): the app shell renders it once more and stores its
 * language, over the value the sign-out has just kept.
 */
test("the signed-out user keeps the language of the page", () => {
  const signedIn = {
    ...usersReducer(undefined, { type: "init" } as any),
    user: { ...defaultUser, id: "u1", isAnonymous: false, uiLanguage: "zh" },
  };

  const signedOut = usersReducer(signedIn, logoutSuccess() as any);

  console.log("[usersReducer.logout] before", signedIn.user.uiLanguage, "after", signedOut.user);
  expect(signedOut.user).toEqual({ ...defaultUser, uiLanguage: "zh" });
});
