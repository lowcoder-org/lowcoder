import { screen, waitFor } from "@testing-library/react";
import { trans } from "i18n";
import { rejection, stubApi } from "test/httpBoundary.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { renderSettingPage, SETTING_TIMEOUT_MS } from "test/settingAdmin/settingAdmin.test.helpers";
import { AuthType } from "../idSourceConstants";
import { Manual } from "./manual";

const SYNC_URL = "/sync/manual";
const OK_RESPONSE = { success: true, code: 1, message: "", data: true };
const REFUSED_RESPONSE = { success: false, code: 5, message: "sync not configured", data: false };

describe("Manual sync", () => {
  it(
    "offers the sync button under the address book title",
    () => {
      renderSettingPage(<Manual type={AuthType.Google} />);

      expect(screen.getByText(trans("idSource.manual"))).toBeInTheDocument();
      expect(screen.getByRole("button", { name: new RegExp(trans("idSource.syncManual")) })).toBeEnabled();
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "syncs the address book of the provider type and confirms it",
    async () => {
      const api = stubApi({ post: { [SYNC_URL]: OK_RESPONSE } });
      const user = setupUser();
      const { messages } = renderSettingPage(<Manual type={AuthType.Google} />);

      await user.click(screen.getByRole("button", { name: new RegExp(trans("idSource.syncManual")) }));

      await waitFor(() => expect(messages.success).toHaveBeenCalledWith(trans("idSource.syncManualSuccess")));
      expect(api.callsTo("post", SYNC_URL)).toHaveLength(1);
      expect(api.callsTo("post", SYNC_URL)[0].params).toEqual({ authSource: AuthType.Google });
    },
    SETTING_TIMEOUT_MS
  );

  it.each([
    ["refused", REFUSED_RESPONSE, REFUSED_RESPONSE.message],
    ["failed", rejection(new Error("gateway timeout")), "gateway timeout"],
  ])(
    "shows the error and no success when the sync is %s, and the button is usable again",
    async (_name, answer, expectedMessage) => {
      stubApi({ post: { [SYNC_URL]: answer } });
      const user = setupUser();
      const { messages } = renderSettingPage(<Manual type={AuthType.Github} />);

      await user.click(screen.getByRole("button", { name: new RegExp(trans("idSource.syncManual")) }));

      await waitFor(() => expect(messages.error).toHaveBeenCalledWith(expectedMessage));
      expect(messages.success).not.toHaveBeenCalled();
      await waitFor(() => expect(screen.getByRole("button", { name: new RegExp(trans("idSource.syncManual")) })).not.toHaveClass("ant-btn-loading"));
    },
    SETTING_TIMEOUT_MS
  );
});
