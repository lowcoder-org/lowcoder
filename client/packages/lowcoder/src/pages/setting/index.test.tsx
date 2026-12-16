import { screen } from "@testing-library/react";
import { Setting } from "./index";
import { makeUser, renderSettingPage, SETTING_TIMEOUT_MS, spyHistoryPush, userSlice } from "test/settingAdmin/settingAdmin.test.helpers";
import { BASE_URL, SETTING_URL } from "constants/routesURL";

// The setting home is a large page of its own (settingHome.test.tsx); here it is a marker, so only the guard and routes are tested.
jest.mock("./settingHome", () => ({
  __esModule: true,
  default: ({ match }: { match: { params: { setting?: string } } }) => (
    <div data-testid="setting-home">{match.params.setting ?? "no-setting"}</div>
  ),
}));

describe("Setting route guard", () => {
  it(
    "shows the setting home to an administrator without redirecting",
    () => {
      const push = spyHistoryPush();
      renderSettingPage(<Setting />, { preloadedState: userSlice(makeUser("admin")), route: SETTING_URL });

      expect(screen.getByTestId("setting-home")).toHaveTextContent("no-setting");
      expect(push).not.toHaveBeenCalled();
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "passes the setting segment of the url on to the setting home",
    () => {
      renderSettingPage(<Setting />, { preloadedState: userSlice(makeUser("admin")), route: `${SETTING_URL}/theme` });

      expect(screen.getByTestId("setting-home")).toHaveTextContent("theme");
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "sends a plain member back to the home page",
    () => {
      const push = spyHistoryPush();

      renderSettingPage(<Setting />, { preloadedState: userSlice(makeUser("member", { orgDev: false })), route: SETTING_URL });

      expect(push).toHaveBeenCalledWith(BASE_URL);
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "lets a developer (not an admin) stay",
    () => {
      const push = spyHistoryPush();

      renderSettingPage(<Setting />, { preloadedState: userSlice(makeUser("member", { orgDev: true })), route: SETTING_URL });

      expect(push).not.toHaveBeenCalled();
    },
    SETTING_TIMEOUT_MS
  );
});
