import { screen, waitFor } from "@testing-library/react";
import { trans } from "i18n";
import { OAUTH_PROVIDER_SETTING } from "constants/routesURL";
import { rejection, stubApi } from "test/httpBoundary.test.helpers";
import { setupUser } from "test/user.test.helpers";
import {
  destroyStaticModalsAfterTest,
  renderSettingPage,
  SETTING_TIMEOUT_MS,
  spyHistoryPush,
} from "test/settingAdmin/settingAdmin.test.helpers";
import { DeleteConfig } from "./deleteConfig";

const CONFIG_ID = "cfg-1";
const DELETE_URL = `/auth/config/${CONFIG_ID}`;
const OK_RESPONSE = { success: true, code: 1, message: "", data: true };
const REFUSED_RESPONSE = { success: false, code: 5, message: "still in use", data: false };
const SUCCESS_DELAY_SECONDS = 0.8;

beforeEach(() => {
  destroyStaticModalsAfterTest();
});

function renderDelete(props: Partial<Parameters<typeof DeleteConfig>[0]> = {}) {
  return renderSettingPage(<DeleteConfig id={CONFIG_ID} allowDelete allowDisable {...props} />);
}

/** Clicks `button` and then the OK button of the confirmation it opens. */
async function confirmThrough(user: ReturnType<typeof setupUser>, button: string) {
  await user.click(screen.getByRole("button", { name: button }));
  expect(await screen.findByText(trans("idSource.disableTip"))).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: trans("ok") }));
}

describe("DeleteConfig", () => {
  it(
    "shows the danger zone with only the actions its props allow",
    () => {
      renderDelete({ allowDelete: false, allowDisable: false });

      expect(screen.getByText(trans("idSource.dangerLabel"))).toBeInTheDocument();
      expect(screen.getByText(trans("idSource.dangerTip"))).toBeInTheDocument();
      expect(screen.queryByRole("button")).toBeNull();
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "asks before disabling, names the action, and does nothing when the user cancels",
    async () => {
      const api = stubApi({});
      const user = setupUser();
      renderDelete();

      await user.click(screen.getByRole("button", { name: trans("idSource.disable") }));
      expect(await screen.findByText(trans("idSource.disableContent", { action: trans("idSource.disable") }))).toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: trans("cancel") }));

      await waitFor(() => expect(screen.queryByText(trans("idSource.disableTip"))).toBeNull());
      expect(api.calls()).toEqual([]);
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "disables the provider after the confirmation, reports it and returns to the list",
    async () => {
      const api = stubApi({ delete: { [DELETE_URL]: OK_RESPONSE } });
      const push = spyHistoryPush();
      const user = setupUser();
      const { messages } = renderDelete();

      await confirmThrough(user, trans("idSource.disable"));

      await waitFor(() => expect(messages.success).toHaveBeenCalledTimes(1));
      expect(api.callsTo("delete", DELETE_URL)).toHaveLength(1);
      // only `?delete=true` removes the configuration; disabling sends it undefined
      expect(api.callsTo("delete", DELETE_URL)[0].params).toEqual({ delete: undefined });
      const [message, duration, onClose] = messages.success.mock.calls[0] as unknown as [string, number, () => void];
      expect(message).toBe(trans("idSource.disableSuccess"));
      expect(duration).toBe(SUCCESS_DELAY_SECONDS);
      onClose();
      expect(push).toHaveBeenCalledWith(OAUTH_PROVIDER_SETTING);
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "deletes the provider after the confirmation naming the delete action",
    async () => {
      const api = stubApi({ delete: { [DELETE_URL]: OK_RESPONSE } });
      const push = spyHistoryPush();
      const user = setupUser();
      const { messages } = renderDelete();

      await user.click(screen.getByRole("button", { name: trans("delete") }));
      expect(await screen.findByText(trans("idSource.disableContent", { action: trans("delete") }))).toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: trans("ok") }));

      await waitFor(() => expect(messages.success).toHaveBeenCalledTimes(1));
      expect(api.callsTo("delete", DELETE_URL)[0].params).toEqual({ delete: true });
      const [message, , onClose] = messages.success.mock.calls[0] as unknown as [string, number, () => void];
      expect(message).toBe(trans("home.deleteSuccessMsg"));
      onClose();
      expect(push).toHaveBeenCalledWith(OAUTH_PROVIDER_SETTING);
    },
    SETTING_TIMEOUT_MS
  );

  it.each([
    ["refused", REFUSED_RESPONSE, REFUSED_RESPONSE.message],
    ["failed", rejection(new Error("network down")), "network down"],
  ])(
    "shows the error and stays on the page when the delete is %s",
    async (_name, answer, expectedMessage) => {
      stubApi({ delete: { [DELETE_URL]: answer } });
      const push = spyHistoryPush();
      const user = setupUser();
      const { messages } = renderDelete();

      await confirmThrough(user, trans("delete"));

      await waitFor(() => expect(messages.error).toHaveBeenCalledWith(expectedMessage));
      expect(messages.success).not.toHaveBeenCalled();
      expect(push).not.toHaveBeenCalled();
      await waitFor(() => expect(screen.getByRole("button", { name: trans("delete") })).not.toHaveClass("ant-btn-loading"));
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "warns that the last enabled provider cannot be disabled or deleted, and disables both buttons",
    () => {
      renderDelete({ isLastEnabledConfig: true });

      expect(screen.getByText(trans("idSource.lastEnabledConfig"))).toBeInTheDocument();
      expect(screen.getByRole("button", { name: trans("idSource.disable") })).toBeDisabled();
      expect(screen.getByRole("button", { name: trans("delete") })).toBeDisabled();
    },
    SETTING_TIMEOUT_MS
  );
});
