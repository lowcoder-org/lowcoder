import type { TestInfo } from "@playwright/test";
import { apiRaw, setPasswordRaw } from "../../src/api/client";
import { API_ERRORS, API_OK, API_PATHS, CHANGED_PASSWORD, PASSWORD_TOO_WEAK_MESSAGE, TEST_PASSWORD, UI_PATHS } from "../../src/constants";
import { expect, test, uniqueEmail, type UserSession } from "../../src/fixtures";
import { answerToken, answerUser, providerLogin, saveMockProvider } from "../../src/lifecycle/mock-idp";
import { ProfileModal } from "../../src/pages/ProfileModal";
import { UserMenu } from "../../src/pages/UserMenu";
import { expectAnswer } from "../../src/security/assertions";
import { lifecycleTestDetails } from "../../src/security/quarantine";
import type { Actor } from "../../src/security/actors";
import type { EchoTarget } from "../../src/security/echo";

/**
 * The route that sets a FIRST password (`POST /api/users/password`, `UserController.setPassword`): the password travels in the JSON
 * body `{ password }`; the query parameter `password` is deprecated and read only when the body has none. The route refuses an
 * account that has a password already (D-49), so each test makes a provider-only account through the mock provider, which has
 * none, and proves a stored password by the refusal of a second set. The account has no e-mail connection, so its password is never
 * used to sign in here (LC-IP15 shows that step).
 *
 * Limits: the server's access log is not read, so "the URL carries no password" is shown for the page's own request only (LC-PR16e).
 */

const OK = { status: 200, code: API_OK } as const;
const PROVIDER_USER_NAME = "Mock Set Password";
const WHITESPACE_PASSWORD = "   ";
const EMPTY_PASSWORD = "";
const WEAK_PASSWORD = "a";

interface ProviderFixtures {
  actor: (tag: string) => Promise<Actor>;
  newUserSession: () => Promise<UserSession>;
  echo: EchoTarget;
  baseURL: string | undefined;
}

/** A signed-in browser session of a user made by a provider sign-in: an account with no password. */
async function providerOnlySession(fixtures: ProviderFixtures, testInfo: TestInfo, tag: string): Promise<UserSession> {
  const admin = await fixtures.actor("idpadmin");
  const address = uniqueEmail(tag, testInfo.workerIndex);
  await answerToken(fixtures.echo);
  await answerUser(fixtures.echo, { sub: `sub-${address}`, email: address, name: PROVIDER_USER_NAME });
  const provider = await saveMockProvider(admin.request, fixtures.echo, { enableRegister: true });
  const session = await fixtures.newUserSession();
  expectAnswer(await providerLogin(session.page.request, { provider, orgId: admin.orgId, baseURL: fixtures.baseURL! }), OK, "setup: the provider sign-in makes a user without a password");
  return session;
}

/**
 * Whether the account holds exactly the `submitted` password. A refusal of a second set shows only that SOME password exists, so
 * the stored one is proved by a successful change that names `submitted` as the old password (`PUT /api/users/password`, which
 * needs no e-mail connection); the second set is then refused too, as the account has a password. The change leaves `CHANGED_PASSWORD`.
 */
async function expectHasPassword(session: UserSession, submitted: string, why: string): Promise<void> {
  expectAnswer(
    await apiRaw(session.page.request, "PUT", API_PATHS.USER_PASSWORD, { data: { oldPassword: submitted, newPassword: CHANGED_PASSWORD } }),
    OK,
    `${why}: changing the password with the submitted one as the old password succeeds, so it is the stored one`,
  );
  expectAnswer(await setPasswordRaw(session.page.request, { body: TEST_PASSWORD }), API_ERRORS.INVALID_PASSWORD, `${why}: a second set is refused, the account has a password`);
}

test.describe("lifecycle: setting a first password", () => {
  test("LC-PR16a the new password in the request body is set", lifecycleTestDetails("LC-PR16a"), async ({ actor, newUserSession, echo, baseURL }, testInfo) => {
    const session = await providerOnlySession({ actor, newUserSession, echo, baseURL }, testInfo, "setpwbody");

    const answer = await setPasswordRaw(session.page.request, { body: TEST_PASSWORD });

    expectAnswer(answer, OK, "the set with the password in the body");
    await expectHasPassword(session, TEST_PASSWORD, "after");
  });

  test("LC-PR16b the deprecated query parameter still sets the password, and the body wins when both are sent", lifecycleTestDetails("LC-PR16b"), async ({ actor, newUserSession, echo, baseURL }, testInfo) => {
    const queryOnly = await providerOnlySession({ actor, newUserSession, echo, baseURL }, testInfo, "setpwquery");
    const both = await providerOnlySession({ actor, newUserSession, echo, baseURL }, testInfo, "setpwboth");

    const answer = await setPasswordRaw(queryOnly.page.request, { query: TEST_PASSWORD });
    const bodyWins = await setPasswordRaw(both.page.request, { body: WEAK_PASSWORD, query: TEST_PASSWORD });

    expectAnswer(answer, OK, "the set with the password in the query parameter");
    await expectHasPassword(queryOnly, TEST_PASSWORD, "after the query set");
    expectAnswer(bodyWins, API_ERRORS.INVALID_PASSWORD, "with both, the weak body is the one judged (the good query parameter is not used)");
    expect(bodyWins.body.includes(PASSWORD_TOO_WEAK_MESSAGE), "the refusal names the rule").toBe(true);
    expectAnswer(await setPasswordRaw(both.page.request, { body: TEST_PASSWORD }), OK, "control: the same account sets a password that meets the rule, so the refusal stored nothing");
  });

  test("LC-PR16c a blank password in the body is refused, and no password at all is refused", lifecycleTestDetails("LC-PR16c"), async ({ actor, newUserSession, echo, baseURL }, testInfo) => {
    const session = await providerOnlySession({ actor, newUserSession, echo, baseURL }, testInfo, "setpwblank");
    const request = session.page.request;

    const whitespace = await setPasswordRaw(request, { body: WHITESPACE_PASSWORD });
    const emptyWithQuery = await setPasswordRaw(request, { body: EMPTY_PASSWORD, query: TEST_PASSWORD });
    const nothing = await setPasswordRaw(request, {});

    expectAnswer(whitespace, API_ERRORS.INVALID_PARAMETER, "a body password of whitespace");
    expectAnswer(emptyWithQuery, API_ERRORS.INVALID_PARAMETER, "an empty body password, even with a good query parameter (the body is not skipped)");
    expectAnswer(nothing, API_ERRORS.INVALID_PARAMETER, "neither a body nor a query parameter");
    expectAnswer(await setPasswordRaw(request, { body: TEST_PASSWORD }), OK, "control: a valid body sets the password, so the refusals stored nothing");
  });

  test("LC-PR16d a body password the rule refuses is refused with the rule's text", lifecycleTestDetails("LC-PR16d"), async ({ actor, newUserSession, echo, baseURL }, testInfo) => {
    const session = await providerOnlySession({ actor, newUserSession, echo, baseURL }, testInfo, "setpwweak");

    const weak = await setPasswordRaw(session.page.request, { body: WEAK_PASSWORD });

    expectAnswer(weak, API_ERRORS.INVALID_PASSWORD, "a one-character password in the body");
    expect(weak.body, "the refusal names the rule").toContain(PASSWORD_TOO_WEAK_MESSAGE);
    expectAnswer(await setPasswordRaw(session.page.request, { body: TEST_PASSWORD }), OK, "control: a valid body then sets the password, so the refusal stored nothing");
  });

  test("LC-PR16e the profile's Set Password sends the password in the body and nothing in the URL", lifecycleTestDetails("LC-PR16e"), async ({ actor, newUserSession, echo, baseURL }, testInfo) => {
    // client/packages/lowcoder/src/pages/setting/profile/passwordCard.tsx and api/userApi.ts (`UserApi.setPassword`)
    const session = await providerOnlySession({ actor, newUserSession, echo, baseURL }, testInfo, "setpwui");
    const page = session.page;
    await page.goto(UI_PATHS.APP_LIST_PATH);
    await new UserMenu(page).openProfile(PROVIDER_USER_NAME);
    const modal = new ProfileModal(page);
    await modal.setPasswordButton.click();
    await modal.fillFirstPassword(TEST_PASSWORD);
    const sent = page.waitForRequest((request) => request.method() === "POST" && new URL(request.url()).pathname === API_PATHS.USER_PASSWORD);

    await modal.submitButton.click();
    const request = await sent;

    expect(new URL(request.url()).search === "", "the URL carries no query at all").toBe(true);
    // Booleans: a failure names the check and never prints the query string or the password-bearing body.
    expect(JSON.stringify(request.postDataJSON()) === JSON.stringify({ password: TEST_PASSWORD }), "the body is exactly { password } with the typed password").toBe(true);
    expect((await request.response())?.status(), "the server accepts it").toBe(OK.status);
    await expectHasPassword(session, TEST_PASSWORD, "after the form's submit");
  });
});
