import {
  acceptInvitation,
  apiRaw,
  createFolder,
  createInvitation,
  createOrganization,
  currentUser,
  deleteOrganizationRaw,
  signIn,
  signInRaw,
  switchOrganization,
} from "../../src/api/client";
import {
  API_ERRORS,
  API_OK,
  API_PATHS,
  COOKIE_HEADER,
  orgLoginPath,
  SESSION_COOKIE_NAME,
  SET_COOKIE_HEADER,
  TAGS,
  TEST_PASSWORD,
  UI_PATHS,
} from "../../src/constants";
import type { Page } from "@playwright/test";
import { expect, test, uniqueEmail } from "../../src/fixtures";
import { AppListPage } from "../../src/pages/AppListPage";
import { LoginPage } from "../../src/pages/LoginPage";
import { UserMenu } from "../../src/pages/UserMenu";
import type { Actor } from "../../src/security/actors";
import { expectAnswer } from "../../src/security/assertions";
import { DEFECT_ANNOTATION_TYPE, lifecycleTestDetails } from "../../src/security/quarantine";

/**
 * Sign-in and session of a user (LC-AU09 to LC-AU14, LC-AU25 and LC-AU26): the unknown address, the choice among several
 * workspaces, sign-out in the UI, the cookie's lifetime, the redirects of signed-in and anonymous visitors, the page a
 * sign-in returns to (a saved page of another site, and the page of an ended session), and the sign-in page an ended
 * session leads to (an open page, and one loaded afterwards).
 */

const ALLOWED = { status: 200, code: API_OK } as const;
/** The 3.0.0 default of LOWCODER_COOKIE_MAX_AGE is 24 hours; measured on the image. */
const COOKIE_MAX_AGE_SECONDS = 86_400;
/** `Max-Age` as an exact attribute: followed by the next attribute or the end, so `Max-Age=864000` does not match. */
const COOKIE_MAX_AGE_ATTRIBUTE = new RegExp(`Max-Age=${COOKIE_MAX_AGE_SECONDS}(;|$)`);
const SIGN_IN_ONLY_PAGES = ["/user/auth/login", "/user/auth/register", "/user/auth/forgot-password"] as const;
/** The unknown-address message is an account oracle of the D-13 route (the by-user lookup); the test records it, it does not quarantine. */
const D13_ANNOTATION = { type: DEFECT_ANNOTATION_TYPE, description: "D-13" } as const;
/** A page of another site (the reserved `.example` domain, which names no real host) a sign-in must not follow. */
const OTHER_SITE_DESTINATION = "https://other-site.example/landing";
/** The route of a folder (`FOLDER_URL`, `client/packages/lowcoder/src/constants/routesURL.ts`). */
const FOLDER_PATH_PREFIX = "/folder";
const FOLDER_NAME = "e2e-ended-session-folder";
/** A second workspace, made to be remembered by the browser and then deleted (LC-AU26d). */
const DELETED_WORKSPACE_NAME = "e2e-deleted-workspace";
/** The browser's storage key of the last workspace (`client/packages/lowcoder/src/util/localStorageUtil.ts`). */
const LAST_WORKSPACE_STORAGE_KEY = "lowcoder_last_workspace_id";
const D123_ANNOTATION = { type: DEFECT_ANNOTATION_TYPE, description: "D-123" } as const;

/** The workspace the browser remembers for `page`'s origin, or null. */
function rememberedWorkspace(page: Page): Promise<string | null> {
  return page.evaluate((key) => window.localStorage.getItem(key), LAST_WORKSPACE_STORAGE_KEY);
}

/** A request that leaves the app's own origin by a navigation (the page itself moving to another site). */
function recordNavigationsAwayFrom(page: Page, origin: string): string[] {
  const navigations: string[] = [];
  page.on("request", (request) => {
    if (request.isNavigationRequest() && new URL(request.url()).origin !== origin) {
      navigations.push(request.url());
    }
  });
  return navigations;
}

/**
 * Signs the user in on the app list, makes a folder, ends the session (the cookies go) and opens the folder from the list
 * without a reload: the folder's request is the first the server answers 401. Returns the folder's id.
 */
async function endSessionOnFolderPage(user: Actor): Promise<string> {
  const page = user.session.page;
  const folderId = await createFolder(user.request, FOLDER_NAME);
  const list = new AppListPage(page);
  await list.open();
  await expect(list.title, "before: the user is signed in on the app list").toBeVisible();
  await expect(list.appNamed(FOLDER_NAME), "before: the folder is listed").toBeVisible();
  await page.context().clearCookies();
  await list.appNamed(FOLDER_NAME).click();
  return folderId;
}

test.describe("lifecycle: sign-in and session", () => {
  test(
    "LC-AU09 a sign-in with an unknown address tells the visitor that no user exists (characterisation)",
    { ...lifecycleTestDetails("LC-AU09"), annotation: D13_ANNOTATION },
    async ({ newUserSession }, testInfo) => {
      const session = await newUserSession();
      const login = new LoginPage(session.page);
      await login.open();

      await login.emailInput.fill(uniqueEmail("nobody", testInfo.workerIndex));
      await login.continueButton.click();

      await expect(login.userNotFoundMessage, "the page says no such user exists").toBeVisible();
      await expect(login.emailInput, "the visitor stays on the address step").toBeVisible();
    },
  );

  test("LC-AU10 a user of two workspaces chooses the workspace at sign-in", lifecycleTestDetails("LC-AU10"), async ({ actor, newUserSession }) => {
    const host = await actor("host");
    const member = await actor("twoorgs");
    await acceptInvitation(member.request, await createInvitation(host.request, host.orgId));
    await switchOrganization(member.request, member.orgId);
    const mine = await currentUser(member.request);
    expect(mine.currentOrgId, "before: the user's current workspace is its own").toBe(member.orgId);
    const nameOf = (orgId: string) => mine.orgAndRoles.find((entry) => entry.org.id === orgId)?.org.name;
    const hostName = nameOf(host.orgId);
    const ownName = nameOf(member.orgId);
    expect(hostName, "the user belongs to the host's workspace").toBeDefined();
    expect(ownName, "and to its own").toBeDefined();
    expect(hostName, "the two workspaces have different names").not.toBe(ownName);

    const session = await newUserSession();
    const login = new LoginPage(session.page);
    await login.open();
    await login.emailInput.fill(member.email);
    await login.continueButton.click();
    await expect(login.selectWorkspaceHeading, "the workspace step is shown").toBeVisible();
    await expect(login.workspaceCard(ownName!), "the user's own workspace is listed").toBeVisible();
    await expect(login.workspaceCard(hostName!), "and the host's").toBeVisible();
    await login.chooseWorkspace(hostName!);
    await login.passwordInput.fill(TEST_PASSWORD);
    await login.signInButton.click();

    await expect(session.page, "after the sign-in the user is on the app list").toHaveURL(UI_PATHS.APP_LIST);
    expect((await currentUser(session.page.request)).currentOrgId, "the chosen workspace is the current one").toBe(host.orgId);
  });

  test("LC-AU11 signing out in the UI ends the server session and leaves the other browser signed in", lifecycleTestDetails("LC-AU11", [TAGS.CORE]), async ({ actor, newUserSession }) => {
    const first = await actor("signout");
    const second = await newUserSession();
    await signIn(second.page.request, first.email);
    const cookie = (await first.request.storageState()).cookies.find((entry) => entry.name === SESSION_COOKIE_NAME);
    expect(cookie, "the first browser holds a session cookie").toBeDefined();
    const anonymous = (await newUserSession()).page.request;
    const replay = () =>
      apiRaw(anonymous, "GET", API_PATHS.USER_MY_ORG, { headers: { [COOKIE_HEADER]: `${SESSION_COOKIE_NAME}=${cookie?.value}` } });
    expectAnswer(await replay(), ALLOWED, "before: the cookie of the first browser works when replayed");
    const firstList = new AppListPage(first.session.page);
    await firstList.open();
    await expect(firstList.title, "the first browser shows the app list").toBeVisible();

    await new UserMenu(first.session.page).signOut(first.email);
    await expect(first.session.page, "the UI leaves for the sign-in page").toHaveURL(UI_PATHS.LOGIN);
    await expect(new LoginPage(first.session.page).emailInput, "and asks for the address again").toBeVisible();

    expectAnswer(await replay(), API_ERRORS.UNAUTHENTICATED, "after: the replayed cookie of the signed-out session");
    const secondList = new AppListPage(second.page);
    await secondList.open();
    await expect(secondList.title, "the other browser is still signed in").toBeVisible();
  });

  test("LC-AU12 the session cookie lives 24 hours (characterisation)", lifecycleTestDetails("LC-AU12"), async ({ actor, newUserSession }) => {
    const user = await actor("cookie");
    const visitor = (await newUserSession()).page.request;

    const answer = await signInRaw(visitor, user.email);

    expectAnswer(answer, ALLOWED, "the sign-in works");
    const setCookie = answer.headers[SET_COOKIE_HEADER] ?? "";
    expect(setCookie.includes(`${SESSION_COOKIE_NAME}=`), "the answer sets the session cookie").toBe(true);
    expect(COOKIE_MAX_AGE_ATTRIBUTE.test(setCookie), "with a lifetime of exactly 24 hours").toBe(true);
  });

  test("LC-AU13 a signed-in user is sent away from the sign-in, sign-up and forgot-password pages", lifecycleTestDetails("LC-AU13"), async ({ actor }) => {
    const user = await actor("signedin");
    const page = user.session.page;
    const appList = new AppListPage(page);
    await appList.open();
    await expect(appList.title, "control: the user is signed in").toBeVisible();

    for (const path of SIGN_IN_ONLY_PAGES) {
      await page.goto(path);
      await expect(page, `${path} leads to the app list`).toHaveURL(UI_PATHS.APP_LIST);
      await expect(appList.title, `${path}: the app list is shown`).toBeVisible();
    }
  });

  test("LC-AU14 an anonymous visitor of the app list lands on the sign-in page", lifecycleTestDetails("LC-AU14"), async ({ newUserSession }) => {
    const session = await newUserSession();

    await session.page.goto(UI_PATHS.APP_LIST_PATH);

    await expect(session.page).toHaveURL(UI_PATHS.LOGIN);
    await expect(new LoginPage(session.page).emailInput, "the sign-in form is shown").toBeVisible();
  });

  test(
    "LC-AU25a a sign-in does not follow a saved destination on another site",
    lifecycleTestDetails("LC-AU25a"),
    async ({ actor, newUserSession, baseURL }) => {
      const user = await actor("othersite");
      const page = (await newUserSession()).page;
      const origin = new URL(baseURL!).origin;
      const navigations = recordNavigationsAwayFrom(page, origin);
      const login = new LoginPage(page);
      await login.open();
      await login.rememberDestination(OTHER_SITE_DESTINATION);
      expect(await login.savedDestination(), "before: the page the sign-in returns to is another site's").toBe(OTHER_SITE_DESTINATION);

      await login.signIn(user.email, TEST_PASSWORD);

      await expect.poll(() => new URL(page.url()).pathname, "the visitor lands on the app list of this site").toBe(UI_PATHS.APP_LIST_PATH);
      expect(new URL(page.url()).origin, "the browser is still on this site").toBe(origin);
      await expect(new AppListPage(page).title, "the app list is shown").toBeVisible();
      expect(navigations, "the page did not navigate to another site").toEqual([]);
    },
  );

  test(
    "LC-AU25b a sign-in follows a saved destination on this site (control)",
    lifecycleTestDetails("LC-AU25b"),
    async ({ actor, newUserSession, baseURL }) => {
      const user = await actor("samesite");
      const page = (await newUserSession()).page;
      const destination = `${new URL(baseURL!).origin}${UI_PATHS.TRASH}`;
      const login = new LoginPage(page);
      await login.open();
      await login.rememberDestination(destination);
      expect(await login.savedDestination(), "before: the saved page is the trash of this site").toBe(destination);

      await login.signIn(user.email, TEST_PASSWORD);

      await expect(page, "the visitor returns to the saved page").toHaveURL(destination);
    },
  );

  test(
    "LC-AU26a an ended session on a folder page leads to the sign-in page of its workspace",
    lifecycleTestDetails("LC-AU26a"),
    async ({ actor }) => {
      const user = await actor("endedfolder");
      const page = user.session.page;

      await endSessionOnFolderPage(user);

      await expect(page, "the sign-in page of the folder's workspace").toHaveURL(orgLoginPath(user.orgId));
      await expect(new LoginPage(page).emailInput, "the sign-in form is shown").toBeVisible();
    },
  );

  test(
    "LC-AU26b an ended session on a folder page returns to the folder after the sign-in (control)",
    lifecycleTestDetails("LC-AU26b"),
    async ({ actor, baseURL }) => {
      const user = await actor("returnfolder");
      const page = user.session.page;
      const login = new LoginPage(page);

      const folderId = await endSessionOnFolderPage(user);

      await expect(page, "the session ended: a sign-in page is shown").toHaveURL(/\/(user|org\/[^/]+)\/auth\/login$/);
      const folderUrl = `${new URL(baseURL!).origin}${FOLDER_PATH_PREFIX}/${folderId}`;
      expect(await login.savedDestination(), "before: the page the sign-in returns to is the folder").toBe(folderUrl);
      await login.signInOnAnyPage(user.email, TEST_PASSWORD);

      await expect(page, "after the sign-in the visitor is back on the folder").toHaveURL(folderUrl);
    },
  );

  test(
    "LC-AU26c a page loaded after the session ended leads to the sign-in page of the last workspace",
    { ...lifecycleTestDetails("LC-AU26c"), annotation: D123_ANNOTATION },
    async ({ actor }) => {
      const user = await actor("reloaded");
      const page = user.session.page;
      const login = new LoginPage(page);
      const list = new AppListPage(page);
      await list.open();
      await expect(list.title, "before: the user is signed in on the app list").toBeVisible();
      await page.context().clearCookies();

      await page.reload();

      await expect(page, "the sign-in page of the last workspace").toHaveURL(orgLoginPath(user.orgId));
      await expect(login.emailInput, "the sign-in form is shown").toBeVisible();
      // a later visit is a new page load, which has only what the browser kept through that sign-out
      await page.goto(UI_PATHS.APP_LIST_PATH);
      await expect(page, "a later visit leads to the same page").toHaveURL(orgLoginPath(user.orgId));
      await expect(login.emailInput, "the sign-in form is shown again").toBeVisible();
      expect(await rememberedWorkspace(page), "the browser remembers the workspace").toBe(user.orgId);
    },
  );

  test(
    "LC-AU26d a remembered workspace that was deleted leads to the general sign-in page (control)",
    lifecycleTestDetails("LC-AU26d"),
    async ({ actor }) => {
      const user = await actor("deletedws");
      const page = user.session.page;
      const orgId = await createOrganization(user.request, DELETED_WORKSPACE_NAME);
      await switchOrganization(user.request, orgId);
      const list = new AppListPage(page);
      await list.open();
      await expect(list.title, "before: the user is signed in on the app list of the new workspace").toBeVisible();
      expectAnswer(await deleteOrganizationRaw(user.request, orgId), ALLOWED, "the workspace is deleted");
      // the client has written this itself; set here too, so that no build passes for lack of a remembered workspace
      await page.evaluate(([key, value]) => window.localStorage.setItem(key!, value!), [LAST_WORKSPACE_STORAGE_KEY, orgId]);
      await page.context().clearCookies();

      await page.reload();

      await expect(page, "the general sign-in page").toHaveURL(UI_PATHS.LOGIN);
      await expect(new LoginPage(page).emailInput, "the sign-in form is shown").toBeVisible();
      expect(await rememberedWorkspace(page), "the deleted workspace is forgotten").toBeNull();
    },
  );
});
