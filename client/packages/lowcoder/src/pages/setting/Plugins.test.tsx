import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { ReduxActionTypes } from "constants/reduxActionConstants";
import { trans } from "i18n";
import { PluginSetting } from "./Plugins";
import { makeUser, ORG_ID, renderSettingPage, SETTING_TIMEOUT_MS, userSlice } from "test/settingAdmin/settingAdmin.test.helpers";
import { setupUser } from "test/user.test.helpers";

// COV-DEAD-045: PluginSetting has no importer in the application (routesURL.ts defines PLUGINS_SETTING and nothing uses it).
// It is tested directly so its behaviour stays pinned until it is removed or wired up.
const PLACEHOLDER = "https://www.npmjs.com/package/hello-lowcoder-comps";
const STORED_PLUGINS = ["pkg-one", "pkg-two"];

function renderPlugins(plugins?: string[]) {
  return renderSettingPage(<PluginSetting />, {
    preloadedState: userSlice(makeUser("admin"), { ui: { commonSettings: { settings: plugins ? { npmPlugins: plugins } : {} } } } as any),
  });
}
const saves = (page: ReturnType<typeof renderPlugins>) =>
  page.actionsOfType(ReduxActionTypes.SET_COMMON_SETTING).map((action) => action.payload);

describe("PluginSetting", () => {
  it(
    "reads the settings of the current organization when it opens",
    () => {
      const page = renderPlugins();

      expect(page.actionsOfType(ReduxActionTypes.FETCH_COMMON_SETTING).map((a) => a.payload)).toEqual([{ orgId: ORG_ID }]);
      expect(screen.getByText(trans("pluginSetting.title"))).toBeInTheDocument();
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "shows an empty note and no plugin input when none is stored",
    () => {
      renderPlugins();

      expect(screen.getByText(trans("pluginSetting.npmPluginEmpty"))).toBeInTheDocument();
      expect(screen.queryByPlaceholderText(PLACEHOLDER)).toBeNull();
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "lists the stored plugins, one input each, without the empty note",
    async () => {
      renderPlugins(STORED_PLUGINS);

      await waitFor(() => expect(screen.getAllByPlaceholderText(PLACEHOLDER)).toHaveLength(2));
      expect(screen.getAllByPlaceholderText(PLACEHOLDER).map((input) => (input as HTMLInputElement).value)).toEqual(STORED_PLUGINS);
      expect(screen.queryByText(trans("pluginSetting.npmPluginEmpty"))).toBeNull();
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "saves an added plugin under the npm plugins key and confirms once the save succeeds",
    async () => {
      const user = setupUser();
      const page = renderPlugins();

      await user.click(screen.getByText(trans("pluginSetting.npmPluginAddButton")));
      await user.type(await screen.findByPlaceholderText(PLACEHOLDER), "my-plugin");
      // the input reports its text after a short debounce: press Save until the page has the typed value
      await waitFor(() => {
        fireEvent.click(screen.getByRole("button", { name: trans("advanced.saveBtn") }));
        expect(saves(page).at(-1)?.data).toEqual({ key: "npmPlugins", value: ["my-plugin"] });
      });
      expect(saves(page).every(({ orgId }) => orgId === ORG_ID)).toBe(true);
      expect(page.messages.success).not.toHaveBeenCalled();
      act(() => saves(page).at(-1)!.onSuccess());
      expect(page.messages.success).toHaveBeenCalledWith(trans("advanced.saveSuccess"));
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "saves the stored plugins unchanged when nothing was edited",
    async () => {
      const page = renderPlugins(STORED_PLUGINS);
      await waitFor(() => expect(screen.getAllByPlaceholderText(PLACEHOLDER)).toHaveLength(2));

      fireEvent.click(screen.getByRole("button", { name: trans("advanced.saveBtn") }));

      expect(saves(page).map((p) => p.data)).toEqual([{ key: "npmPlugins", value: STORED_PLUGINS }]);
    },
    SETTING_TIMEOUT_MS
  );
});
