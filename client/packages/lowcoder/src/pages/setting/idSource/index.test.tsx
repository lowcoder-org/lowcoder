import { screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { trans } from "i18n";
import { OAUTH_PROVIDER_DETAIL, OAUTH_PROVIDER_SETTING } from "constants/routesURL";
import { stubApi } from "test/httpBoundary.test.helpers";
import { makeUser, renderSettingPage, SETTING_TIMEOUT_MS, userSlice } from "test/settingAdmin/settingAdmin.test.helpers";
import { IdSourceHome } from "./index";

const CONFIGS_URL = "/auth/configs";
const GITHUB = { id: "cfg-github", authType: "GITHUB", enable: true, enableRegister: true, ifLocal: false, clientId: "abc" };

function renderHome(entry: { pathname: string; state?: unknown }) {
  return renderSettingPage(
    <MemoryRouter initialEntries={[entry]}>
      <IdSourceHome />
    </MemoryRouter>,
    { preloadedState: userSlice(makeUser("admin")) }
  );
}

describe("IdSourceHome routes", () => {
  it(
    "shows the provider list at the list path",
    async () => {
      stubApi({ get: { [CONFIGS_URL]: { success: true, data: [GITHUB] } } });

      renderHome({ pathname: OAUTH_PROVIDER_SETTING });

      expect(await screen.findByText("GitHub")).toBeInTheDocument();
      expect(screen.getByText(trans("idSource.loginType"))).toBeInTheDocument();
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "shows the provider detail at the detail path, from the config in the navigation state",
    () => {
      const api = stubApi({});

      renderHome({ pathname: OAUTH_PROVIDER_DETAIL, state: { config: GITHUB, totalEnabledConfigs: 2 } });

      expect(screen.getByPlaceholderText(trans("idSource.formPlaceholder", { label: "Client ID" }))).toHaveValue("abc");
      expect(screen.queryByText(trans("idSource.loginType"))).toBeNull();
      expect(api.calls()).toEqual([]);
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "renders nothing at a path that only starts like a provider route",
    () => {
      const api = stubApi({});

      const { container } = renderHome({ pathname: `${OAUTH_PROVIDER_SETTING}/other` });

      expect(container.querySelector("table, form")).toBeNull();
      expect(api.calls()).toEqual([]);
    },
    SETTING_TIMEOUT_MS
  );
});
