import { CurrentUser, defaultCurrentUser, isAnonymousCurrentUser } from "./userConstants";

/** How the answer of `/users/currentUser` tells an anonymous visitor (#887). */
describe("isAnonymousCurrentUser", () => {
  test.each<[string, CurrentUser, boolean]>([
    ["the anonymous default", defaultCurrentUser, true],
    ["a signed-in user", { ...defaultCurrentUser, id: "u1", name: "someone" }, false],
  ])("answers for %s", (_description, user, anonymous) => {
    const answer = isAnonymousCurrentUser(user);
    console.log("[userConstants] id", JSON.stringify(user.id), "anonymous", answer);
    expect(answer).toBe(anonymous);
  });
});
