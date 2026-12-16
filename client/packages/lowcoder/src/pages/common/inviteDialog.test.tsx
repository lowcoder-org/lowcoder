import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { genInviteLink } from "util/urlUtils";
import { trans } from "i18n";
import { stubExecCommandCopy, stubMatchMedia } from "test/browser.test.helpers";
import { rejection, stubApi } from "test/httpBoundary.test.helpers";
import { ORG_ID, renderAppPage, signedInUser, userState, USER_NAME } from "test/pagesMisc/pagesMisc.test.helpers";
import { registerRestorer } from "test/teardown.test.helpers";
import { setupUser } from "test/user.test.helpers";
import InviteDialog from "./inviteDialog";

const DIALOG_TIMEOUT = 20000;
const GET_INVITE_URL = "/invitation";
const SEND_URL = "/invitation/email/invite";
const INVITE_CODE = "code-123";
const INVITED_ORG_ID = "org-invited";
const INVITED_ORG_NAME = "Invited Org";
const INVITE = {
  inviteCode: INVITE_CODE,
  createUserName: USER_NAME,
  invitedOrganizationName: INVITED_ORG_NAME,
  invitedOrganizationId: INVITED_ORG_ID,
};
const ENTER_KEY_CODE = 13;
const TRIGGER_TEXT = "Invite people";
const VALID_EMAIL = "new.member@example.com";
const INVALID_EMAIL = "not-an-email";

beforeEach(() => {
  stubMatchMedia(false);
});

function renderDialog(user = signedInUser()) {
  return renderAppPage(<InviteDialog trigger={<span>{TRIGGER_TEXT}</span>} />, {
    preloadedState: userState(user),
  });
}

async function openDialog(user: ReturnType<typeof setupUser>) {
  await user.click(screen.getByText(TRIGGER_TEXT));
  return screen.findByRole("dialog", undefined, { timeout: 5000 });
}

async function addEmails(user: ReturnType<typeof setupUser>, dialog: HTMLElement, emails: string[]) {
  const input = within(dialog).getByRole("combobox");
  for (const email of emails) {
    await user.type(input, email);
    // fireEvent: rc-select reads the legacy `which` of the keydown to commit a tag, and user-event's Enter does not set it
    fireEvent.keyDown(input, { key: "Enter", keyCode: ENTER_KEY_CODE, which: ENTER_KEY_CODE });
  }
}

describe("InviteDialog", () => {
  it(
    "asks for the invitation of the current organization when the trigger is clicked and shows its link",
    async () => {
      const user = setupUser();
      const api = stubApi({ post: { [GET_INVITE_URL]: INVITE_RESPONSE() } });
      renderDialog();

      expect(api.calls()).toEqual([]);
      const dialog = await openDialog(user);

      await waitFor(() => expect(within(dialog).getByDisplayValue(genInviteLink(INVITE_CODE))).toBeInTheDocument());
      const requests = api.callsTo("post", GET_INVITE_URL);
      expect(requests).toHaveLength(1);
      expect(requests[0].params).toEqual({ orgId: ORG_ID });
      expect(within(dialog).getByText(trans("memberSettings.inviteUserHelp"))).toBeInTheDocument();
    },
    DIALOG_TIMEOUT
  );

  it(
    "shows the error message when the invitation cannot be loaded",
    async () => {
      const user = setupUser();
      stubApi({ post: { [GET_INVITE_URL]: rejection(new Error("Gateway broken")) } });
      renderDialog();

      await openDialog(user);

      expect(await screen.findByText("Gateway broken")).toBeInTheDocument();
    },
    DIALOG_TIMEOUT
  );

  it(
    "copies the invitation text and reports it",
    async () => {
      const user = setupUser();
      const copy = stubExecCommandCopy();
      stubApi({ post: { [GET_INVITE_URL]: INVITE_RESPONSE() } });
      renderDialog();
      const dialog = await openDialog(user);
      await within(dialog).findByDisplayValue(genInviteLink(INVITE_CODE));

      await user.click(within(dialog).getByRole("button", { name: trans("memberSettings.inviteCopyLink") }));

      expect(copy.copied()).toEqual([
        trans("memberSettings.inviteText", {
          userName: USER_NAME,
          organization: INVITED_ORG_NAME,
          inviteLink: genInviteLink(INVITE_CODE),
        }),
      ]);
      expect(await screen.findByText(trans("copySuccess"))).toBeInTheDocument();
    },
    DIALOG_TIMEOUT
  );

  it(
    "reports a copy error when the browser refuses to copy",
    async () => {
      const user = setupUser();
      stubApi({ post: { [GET_INVITE_URL]: INVITE_RESPONSE() } });
      renderDialog();
      const dialog = await openDialog(user);
      await within(dialog).findByDisplayValue(genInviteLink(INVITE_CODE));

      // jsdom has no execCommand: the copy library cannot copy and falls back to a prompt, which jsdom does not implement either
      const prompt = jest.spyOn(window, "prompt").mockImplementation(() => null);
      registerRestorer(() => prompt.mockRestore());
      await user.click(within(dialog).getByRole("button", { name: trans("memberSettings.inviteCopyLink") }));

      expect(await screen.findByText(trans("copyError"))).toBeInTheDocument();
    },
    DIALOG_TIMEOUT
  );

  it(
    "keeps the send button disabled until an email is entered",
    async () => {
      const user = setupUser();
      stubApi({ post: { [GET_INVITE_URL]: INVITE_RESPONSE() } });
      renderDialog();
      const dialog = await openDialog(user);
      const send = await within(dialog).findByRole("button", { name: trans("memberSettings.inviteByEmailButton") });
      expect(send).toBeDisabled();

      await addEmails(user, dialog, [VALID_EMAIL]);

      await waitFor(() => expect(send).toBeEnabled());
    },
    DIALOG_TIMEOUT
  );

  it(
    "sends only the valid emails to the invited organization, reports the success and closes the dialog",
    async () => {
      const user = setupUser();
      const api = stubApi({ post: { [GET_INVITE_URL]: INVITE_RESPONSE(), [SEND_URL]: { success: true } } });
      renderDialog();
      const dialog = await openDialog(user);
      await within(dialog).findByDisplayValue(genInviteLink(INVITE_CODE));
      await addEmails(user, dialog, [VALID_EMAIL, INVALID_EMAIL]);

      await user.click(within(dialog).getByRole("button", { name: trans("memberSettings.inviteByEmailButton") }));

      expect(await screen.findByText(trans("memberSettings.inviteByEmailSuccess"))).toBeInTheDocument();
      const sent = api.callsTo("post", SEND_URL);
      expect(sent).toHaveLength(1);
      expect(sent[0].body).toEqual({ emails: [VALID_EMAIL], orgId: INVITED_ORG_ID });
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    },
    DIALOG_TIMEOUT
  );

  it(
    "refuses to send when no entered email is valid",
    async () => {
      const user = setupUser();
      const api = stubApi({ post: { [GET_INVITE_URL]: INVITE_RESPONSE() } });
      renderDialog();
      const dialog = await openDialog(user);
      await within(dialog).findByDisplayValue(genInviteLink(INVITE_CODE));
      await addEmails(user, dialog, [INVALID_EMAIL]);

      await user.click(within(dialog).getByRole("button", { name: trans("memberSettings.inviteByEmailButton") }));

      expect(await screen.findByText(trans("memberSettings.noValidEmails"))).toBeInTheDocument();
      expect(api.callsTo("post", SEND_URL)).toEqual([]);
    },
    DIALOG_TIMEOUT
  );

  it(
    "shows the message of the server when sending fails and keeps the dialog open",
    async () => {
      const user = setupUser();
      stubApi({ post: { [GET_INVITE_URL]: INVITE_RESPONSE(), [SEND_URL]: { success: false, message: "Mail server is down" } } });
      renderDialog();
      const dialog = await openDialog(user);
      await within(dialog).findByDisplayValue(genInviteLink(INVITE_CODE));
      await addEmails(user, dialog, [VALID_EMAIL]);

      await user.click(within(dialog).getByRole("button", { name: trans("memberSettings.inviteByEmailButton") }));

      expect(await screen.findByText("Mail server is down")).toBeInTheDocument();
      expect(screen.getByRole("dialog")).toBeInTheDocument();
    },
    DIALOG_TIMEOUT
  );

  it(
    "shows no dialog and reports a missing organization when the user has none",
    async () => {
      const user = setupUser();
      const api = stubApi({});
      renderDialog(signedInUser({ currentOrgId: "" }));

      await user.click(screen.getByText(TRIGGER_TEXT));

      expect(await screen.findByText(trans("memberSettings.organizationNotExist"))).toBeInTheDocument();
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(api.calls()).toEqual([]);
    },
    DIALOG_TIMEOUT
  );

  describe("a refused send without a message from the server", () => {
    let user: ReturnType<typeof setupUser>;
    let dialog: HTMLElement;
    let api: ReturnType<typeof stubApi>;

    beforeEach(async () => {
      stubMatchMedia(false);
      user = setupUser();
      api = stubApi({ post: { [GET_INVITE_URL]: INVITE_RESPONSE(), [SEND_URL]: { success: false } } });
      renderDialog();
      dialog = await openDialog(user);
      await within(dialog).findByDisplayValue(genInviteLink(INVITE_CODE));
      await addEmails(user, dialog, [VALID_EMAIL]);
    }, DIALOG_TIMEOUT);

    it(
      "(precondition) sends the request once and keeps the dialog open",
      async () => {
        await user.click(within(dialog).getByRole("button", { name: trans("memberSettings.inviteByEmailButton") }));

        await waitFor(() => expect(api.callsTo("post", SEND_URL)).toHaveLength(1));
        expect(screen.getByRole("dialog")).toBeInTheDocument();
      },
      DIALOG_TIMEOUT
    );

    // COV-DEF-376: a failed invitation send without a server message toasts an empty text instead of the translated error (plans/coverage-defects.md)
    it.failing(
      "COV-DEF-376 tells the user that sending the invitations went wrong",
      async () => {
        await user.click(within(dialog).getByRole("button", { name: trans("memberSettings.inviteByEmailButton") }));

        expect(await screen.findByText(trans("memberSettings.inviteByEmailError"))).toBeInTheDocument();
      },
      DIALOG_TIMEOUT
    );
  });
});

function INVITE_RESPONSE() {
  return { success: true, data: INVITE };
}
