import type { Locator, Page } from "@playwright/test";

/** The notice of the "Modify Password" card for a wrong old password: the server's `OLD_PASSWORD_INCORRECT` message. */
const WRONG_OLD_PASSWORD_TEXT = "The current password is not correct.";

/** The "My Profile" modal of the avatar menu (`profileComponets.tsx`, `passwordCard.tsx`): name, e-mail and password cards. */
export class ProfileModal {
  constructor(private readonly page: Page) {}

  get title(): Locator {
    return this.page.getByText("My Profile", { exact: true });
  }

  /** The name field of the modal (same placeholder as on the profile page; saved on blur or Enter). */
  get nameInput(): Locator {
    return this.page.getByPlaceholder("Please Enter Your Name");
  }

  get modifyPasswordButton(): Locator {
    return this.page.getByText("Modify Password", { exact: true });
  }

  /** The three password fields of "Modify Password": old, new, confirmation (in this order). */
  get passwordFields(): Locator {
    return this.page.locator('input[type="password"]:visible');
  }

  get submitButton(): Locator {
    return this.page.getByRole("button", { name: "Submit" });
  }

  get wrongOldPasswordMessage(): Locator {
    return this.page.getByText(WRONG_OLD_PASSWORD_TEXT);
  }

  async fillPasswordChange(oldPassword: string, newPassword: string, confirmation: string = newPassword): Promise<void> {
    await this.passwordFields.nth(0).fill(oldPassword);
    await this.passwordFields.nth(1).fill(newPassword);
    await this.passwordFields.nth(2).fill(confirmation);
  }

  /** The "Set Password" action of the password card of an account that has none (a provider-only account). */
  get setPasswordButton(): Locator {
    return this.page.getByText("Set Password", { exact: true }).first();
  }

  /** The two fields of "Set Password": the new password and its confirmation (in this order). */
  async fillFirstPassword(password: string, confirmation: string = password): Promise<void> {
    await this.passwordFields.nth(0).fill(password);
    await this.passwordFields.nth(1).fill(confirmation);
  }
}
