import type { Locator, Page } from "@playwright/test";

const LOGIN_PATH = "/user/auth/login";
/** The heading of the step that lists a user's workspaces when there is more than one (`formLoginSteps.tsx:301-331`). */
const SELECT_WORKSPACE_TEXT = "Select your workspace";
/** Shown after "Continue" with an address no user has (`formLoginSteps.tsx:182-224`; `en.ts` `:4731-4732`). */
const USER_NOT_FOUND_TEXT = "User not found. Please make sure you entered the correct email.";

/**
 * The `sessionStorage` key under which the client keeps the page a visitor was sent away from, for the sign-in to return to
 * (`AuthSearchParamStorageKey`, `client/packages/lowcoder/src/pages/userAuth/authUtils.ts`).
 */
export const SAVED_DESTINATION_STORAGE_KEY = "_temp_auth_search_params_";

/**
 * The value the client stores under `SAVED_DESTINATION_STORAGE_KEY` for `destination`: a JSON document whose `redirectUrl` is the
 * URI-encoded address and whose `loginType` is null (`saveAuthSearchParams`, `redux/sagas/userSagas.ts`).
 */
export function savedDestinationValue(destination: string): string {
  return JSON.stringify({ redirectUrl: encodeURIComponent(destination), loginType: null });
}

/** The sign-in form at /user/auth/login. */
export class LoginPage {
  constructor(private readonly page: Page) {}

  /**
   * Stores `destination` as the page the sign-in returns to, as the client does when it sends a visitor away from a page. The
   * form reads it when it renders, so call this on the open sign-in page before the visitor signs in.
   */
  async rememberDestination(destination: string): Promise<void> {
    const entry: [string, string] = [SAVED_DESTINATION_STORAGE_KEY, savedDestinationValue(destination)];
    await this.page.evaluate(([key, value]) => window.sessionStorage.setItem(key, value), entry);
  }

  /** The destination the client holds now (decoded), or null when none is stored. */
  async savedDestination(): Promise<string | null> {
    const stored = await this.page.evaluate((key) => window.sessionStorage.getItem(key), SAVED_DESTINATION_STORAGE_KEY);
    if (stored === null) {
      return null;
    }
    const { redirectUrl } = JSON.parse(stored) as { redirectUrl?: string | null };
    return redirectUrl ? decodeURIComponent(redirectUrl) : null;
  }

  get emailInput(): Locator {
    return this.page.getByPlaceholder("Please enter your email");
  }

  get passwordInput(): Locator {
    return this.page.locator('input[type="password"]').first();
  }

  get signInButton(): Locator {
    return this.page.getByRole("button", { name: "Sign In" });
  }

  /** The notice the app shows after a failed sign-in. */
  get invalidCredentialsMessage(): Locator {
    return this.page.getByText("Invalid email or password.");
  }

  get userNotFoundMessage(): Locator {
    return this.page.getByText(USER_NOT_FOUND_TEXT);
  }

  /** The link of the password step that leads to the forgot page (`formLoginSteps.tsx:355-362`). */
  get forgotPasswordLink(): Locator {
    return this.page.getByText("Forgot Password?", { exact: true });
  }

  get selectWorkspaceHeading(): Locator {
    return this.page.getByText(SELECT_WORKSPACE_TEXT);
  }

  /** The card of a workspace in the "Select your workspace" step (no test id: the card is a block holding the name). */
  workspaceCard(name: string): Locator {
    return this.page.getByText(name, { exact: true });
  }

  async chooseWorkspace(name: string): Promise<void> {
    await this.workspaceCard(name).click();
  }

  async open(): Promise<void> {
    await this.page.goto(LOGIN_PATH);
  }

  get continueButton(): Locator {
    return this.page.getByRole("button", { name: "Continue" });
  }

  /** The form asks for the e-mail first and for the password on a second step. */
  async signIn(email: string, password: string): Promise<void> {
    await this.emailInput.fill(email);
    await this.continueButton.click();
    await this.passwordInput.fill(password);
    await this.signInButton.click();
  }

  /**
   * The sign-in page of a workspace (`/org/<id>/auth/login`) shows e-mail and password together, without the
   * "Continue" step of the general page (measured on the 3.0.0 client).
   */
  async signInOnWorkspacePage(email: string, password: string): Promise<void> {
    await this.emailInput.fill(email);
    await this.passwordInput.fill(password);
    await this.signInButton.click();
  }

  /**
   * Signs in on whichever of the two sign-in pages is open: the general page asks for the password after "Continue", the
   * workspace page shows it with the address (`signInOnWorkspacePage`). For a test that is about where the visitor returns, not
   * about which page led to the sign-in.
   */
  async signInOnAnyPage(email: string, password: string): Promise<void> {
    await this.emailInput.fill(email);
    if (!(await this.passwordInput.isVisible())) {
      await this.continueButton.click();
    }
    await this.passwordInput.fill(password);
    await this.signInButton.click();
  }
}
